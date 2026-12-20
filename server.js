const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
const MAX_PROMPTS = Math.min(10, Math.max(1, parseInt(process.env.MAX_PROMPTS_PER_REPORT || '10', 10)));
const DAILY_CAP = Math.max(1, parseInt(process.env.DAILY_REPORT_CAP || '30', 10));
const CACHE_TTL = Math.max(1, parseInt(process.env.CACHE_TTL_HOURS || '24', 10)) * 3600 * 1000;
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
/* Serverless (Vercel) filesystem is read-only except /tmp, so default there.
   /tmp survives only while the function instance stays warm — paying
   customers aayein to asal database lagana hoga. */
let DATA_DIR = process.env.DATA_DIR || (IS_SERVERLESS ? '/tmp/scorecard-data' : path.join(__dirname, 'data'));
const SITE_URL = (process.env.SITE_URL || '').replace(/\/$/, '');

/* ---------- persistent store (JSON file, atomic writes) ---------- */
let DB_WRITABLE = true;
try { fs.mkdirSync(DATA_DIR, { recursive: true }); }
catch (e) {
  try { DATA_DIR = '/tmp/scorecard-data'; fs.mkdirSync(DATA_DIR, { recursive: true }); }
  catch (e2) { DB_WRITABLE = false; console.error('data dir not writable, running in-memory only', e2.message); }
}
const DB_FILE = path.join(DATA_DIR, 'db.json');
let db = { reports: {}, contacts: [], leads: [], events: [], cap: { day: '', count: 0 }, stats: null };
try { if (DB_WRITABLE && fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) { console.error('db load failed, starting fresh', e.message); }
function save() {
  /* Synchronous on purpose: a serverless function may freeze right after the
     response, so a debounced write could never run. File is small. */
  if (!DB_WRITABLE) return;
  try {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  } catch (e) { console.error('db save failed', e.message); }
}
const cache = new Map();
Object.values(db.reports).forEach(r => { if (r.cacheKey) cache.set(r.cacheKey, { at: +new Date(r.date), report: r }); });

/* ---------- views counting (aggregate only, privacy-safe) ----------
   Sirf kul numbers save hote hain: koi IP, user-agent, cookie ya pehchan
   store nahi hoti. Din Pakistan time (Asia/Karachi) se gina jata hai taake
   roz ki report Usama ke din se match kare.
   Serverless hadd: Vercel par ye numbers /tmp mein rehte hain — cold start
   ya redeploy par counter reset ho sakta hai. Is liye ye "is instance ke
   asal numbers" hain, hamesha ke kul nahi. Pakkay numbers ke liye Vercel
   Web Analytics (Hobby free) dashboard se enable karo, README dekho. */
const STAT_FIELDS = ['homeViews', 'pageViews', 'reportViews', 'checkerRuns', 'checkerCached', 'reportsCreated'];
function emptyStats() {
  const totals = {}; STAT_FIELDS.forEach(f => totals[f] = 0);
  return { since: new Date().toISOString(), totals, days: {} };
}
if (!db.stats || typeof db.stats !== 'object') db.stats = emptyStats();
db.stats.totals = { ...emptyStats().totals, ...(db.stats.totals || {}) };
db.stats.days = db.stats.days || {};
const pktDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
function bump(field) {
  const day = pktDay();
  if (!db.stats.days[day]) { db.stats.days[day] = {}; STAT_FIELDS.forEach(f => db.stats.days[day][f] = 0); }
  db.stats.days[day][field]++; db.stats.totals[field]++;
  const keys = Object.keys(db.stats.days).sort();
  while (keys.length > 90) delete db.stats.days[keys.shift()];
  save();
}
const BOT_UA = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegram|discord|slackbot|headless|lighthouse|pingdom|uptimerobot|curl|wget|python-requests/i;
function countPageView(req, res, next) {
  if (req.method === 'GET' && !BOT_UA.test(req.get('user-agent') || '')) {
    if (req.path === '/' || req.path === '/index.html') { bump('homeViews'); bump('pageViews'); }
    else if (/^\/(terms|privacy|refund|contact)\.html$/.test(req.path)) bump('pageViews');
  }
  next();
}
function statsSummary() {
  const today = pktDay();
  const days = Object.keys(db.stats.days).sort().slice(-14)
    .map(d => ({ date: d, ...db.stats.days[d] }));
  return {
    since: db.stats.since, timezone: 'Asia/Karachi',
    storage: DB_WRITABLE ? (IS_SERVERLESS ? 'tmp' : 'disk') : 'memory',
    note: IS_SERVERLESS
      ? 'Counts live in /tmp on Vercel and can reset on cold start/redeploy. Enable free Vercel Web Analytics for durable numbers.'
      : 'Counts persist in data/db.json.',
    totals: db.stats.totals,
    today: { date: today, ...(db.stats.days[today] || Object.fromEntries(STAT_FIELDS.map(f => [f, 0]))) },
    last14Days: days
  };
}
app.use(countPageView);

/* ---------- security headers ---------- */
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' https://cdn.paddle.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://*.paddle.com https://www.google-analytics.com; frame-src https://*.paddle.com; base-uri 'self'; form-action 'self'"
  });
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '64kb' }));

/* ---------- rate limiting (per IP, in-memory) ---------- */
const buckets = new Map();
function rateLimit(max, windowMs) {
  return (req, res, next) => {
    const key = req.ip + ':' + req.path;
    const now = Date.now();
    const b = buckets.get(key) || { count: 0, reset: now + windowMs };
    if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
    b.count++; buckets.set(key, b);
    res.set('X-RateLimit-Limit', String(max));
    res.set('X-RateLimit-Remaining', String(Math.max(0, max - b.count)));
    if (b.count > max) return res.status(429).json({ error: 'Too many requests. Please wait a little and try again.' });
    next();
  };
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k); }, 600000).unref();

const clean = (v, max = 120) => String(v || '').trim().slice(0, max);
const escKey = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const validEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

function buildPrompts(category, city) {
  return [
    `best ${category} in ${city}`,
    `top rated ${category} near ${city}`,
    `who is the most trusted ${category} in ${city}?`,
    `recommend a ${category} in ${city} for a home emergency`,
    `which ${category} in ${city} has the best reviews?`,
    `affordable and reliable ${category} in ${city}`,
    `best ${category} company serving ${city}`,
    `who should I call for ${category} work in ${city}?`,
    `highest rated local ${category} in ${city}`,
    `${category} in ${city} with fast response times`
  ].slice(0, MAX_PROMPTS);
}

function fixList(found, total, reviewGap) {
  const fixes = [];
  if (found === 0) fixes.push('Make the business name, category and service city unmistakable on the homepage title and Google Business Profile.');
  if (found < total / 2) fixes.push('Add one clear service page per core job (for example emergency repair, installation, maintenance) naming the city served.');
  if (reviewGap === null) fixes.push('Add verified review counts for this business and its top competitors to measure the review gap.');
  else if (reviewGap > 0) fixes.push('Close the review gap: ask every completed-job customer for an honest Google review. Never buy or invent reviews.');
  fixes.push('Keep hours, phone, service area and categories identical everywhere the business is listed.');
  fixes.push('Publish short, factual answers to the questions customers ask before calling (price factors, response time, guarantees).');
  return fixes;
}


/* ---------- durable report links (no database needed) ----------
   Vercel /tmp reset ho jata hai, is liye report ka asal data link ke andar
   compressed encode hota hai (?d=...). Link khud hi record hai — server
   restart/redeploy ke baad bhi khulta hai, koi card/account nahi chahiye.
   REPORT_SECRET env set ho to link HMAC-signed hota hai (score badla nahi
   ja sakta); set na ho to link phir bhi chalta hai, bas sign nahi hota. */
function encodeReport(r) {
  const slim = {
    v: 1, id: r.id, mode: r.mode, engine: r.engine || '', score: r.score,
    business: r.business, city: r.city, category: r.category,
    agencyName: r.agencyName, agencyColor: r.agencyColor,
    prompts: r.prompts, mentions: r.mentions,
    named: r.answers ? r.answers.map(a => a.named ? 1 : 0) : null,
    ownReviews: r.ownReviews, competitorReviews: r.competitorReviews,
    reviewGap: r.reviewGap, fixes: r.fixes, note: r.note,
    date: r.date, disclaimer: r.disclaimer
  };
  const data = zlib.deflateSync(Buffer.from(JSON.stringify(slim), 'utf8'), { level: 9 }).toString('base64url');
  const secret = process.env.REPORT_SECRET || '';
  if (!secret) return data;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url').slice(0, 22);
  return data + '.' + sig;
}
function decodeReport(token) {
  try {
    if (!token || token.length > 8000) return null;
    const [data, sig] = String(token).split('.');
    const secret = process.env.REPORT_SECRET || '';
    if (secret) {
      const expect = crypto.createHmac('sha256', secret).update(data).digest('base64url').slice(0, 22);
      if (!sig || sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    }
    const r = JSON.parse(zlib.inflateSync(Buffer.from(data, 'base64url')).toString('utf8'));
    if (!r || r.v !== 1 || !r.business || !Array.isArray(r.prompts)) return null;
    r.answers = Array.isArray(r.named)
      ? r.prompts.map((prompt, i) => ({ prompt, answer: '', named: Boolean(r.named[i]) }))
      : null;
    r.sharePath = `/report/${r.id}?d=${token}`;
    return r;
  } catch { return null; }
}
function sharePathFor(r) { return `/report/${r.id}?d=${encodeReport(r)}`; }

/* 17 Dec 2026 ko agencies ko bheji gayi 10 reports: un ke links /tmp reset
   se 404 ho gaye thay. Asal score/mentions outreach log se yahan seed hain
   taake wahi purane links redeploy ke baad phir khul jayein. Per-prompt
   detail sirf 0/10 walon ki pakki hai (sab No); 4/10 wali mein per-prompt
   nishan asal run se mehfooz nahi raha, is liye wahan jhoot nahi likha. */
const SEED_REPORTS = [
  ['07f3a9de79b7','Thomas Town Digital','J&E Electric','Rock Hill, SC','electrician',0,0],
  ['6da022aeff1f','Footbridge Media','Four Seasons Plumbing','Asheville, NC','plumber',40,4],
  ['7ee50ed60f35','beMarketing',"Frank's AC",'Saint Cloud, FL','HVAC',0,0],
  ['225a63894444','Lemonade Stand','Excel Plumbing & Heating','Mountain Iron, MN','plumbing and heating',0,0],
  ['4c65c2b1bc4c','Clicks Geek','A.J. Dembrosky Co.','Perkasie, PA','plumbing and heating',0,0],
  ['57b277eb21f4','Unavoidable Marketing','Mr Reactive','Leeds','boiler and heating',0,0],
  ['43c3364c41a0','One Base Media','BDS Drainage','London','drainage',0,0],
  ['bb88a4aed132','Trade Pixels','Simply PVC','Huddersfield','windows and doors',0,0],
  ['91844a650984','SoNick Marketing','E Williams Landscapes','Southampton','landscaping',0,0],
  ['dd9709145b92','Imadoer','C A Waters Heating & Cooling','Rickmansworth','plumbing and heating',0,0]
];
for (const [id, agencyName, business, city, category, score, mentions] of SEED_REPORTS) {
  if (db.reports[id]) continue;
  const prompts = buildPrompts(category, city);
  db.reports[id] = {
    id, mode: 'gemini', engine: 'gemini-3.5-flash-lite', score, mentions,
    business, city, category, agencyName, agencyColor: '#c2410c', prompts,
    answers: mentions === 0 ? prompts.map(prompt => ({ prompt, answer: '', named: false })) : null,
    competitors: [], ownReviews: null, competitorReviews: null, reviewGap: null,
    fixes: fixList(mentions, prompts.length, null),
    note: mentions === 0
      ? 'This business was not named in any of the 10 sample answers on the original run.'
      : 'Named in 4 of 10 sample answers on the original run. Per-prompt detail from that run was not retained, so no per-prompt verdict is shown rather than inventing one.',
    date: '2026-12-17T07:00:00.000Z',
    disclaimer: 'Sample-based estimate only. AI answers vary by time, place and wording, and an API answer is not a copy of what every consumer sees in an AI app. No ranking is promised.',
    seeded: true
  };
  db.reports[id].sharePath = sharePathFor(db.reports[id]);
}
function findReport(id, token) {
  /* Signed link badla gaya ho to db mein hone par bhi nahi khulna chahiye. */
  if (token && process.env.REPORT_SECRET && !decodeReport(token)) return null;
  return db.reports[id] || decodeReport(token);
}

/* ---------- Gemini with retry + timeout ---------- */
async function askGemini(prompt, attempt = 0) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 500 } })
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise(r => setTimeout(r, 800 * (attempt + 1) ** 2));
      return askGemini(prompt, attempt + 1);
    }
    if (!res.ok) throw new Error(`Gemini request failed (${res.status}). Check the key, model name and free-tier limit.`);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n') || '';
  } catch (err) {
    if (attempt < 2 && err.name === 'AbortError') return askGemini(prompt, attempt + 1);
    throw err.name === 'AbortError' ? new Error('AI check timed out. Please try again.') : err;
  } finally { clearTimeout(timer); }
}

/* ---------- SEO: robots + sitemap ---------- */
app.get('/robots.txt', (req, res) => {
  const base = SITE_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nSitemap: ${base}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const base = SITE_URL || `${req.protocol}://${req.get('host')}`;
  const pages = ['/', '/terms.html', '/privacy.html', '/refund.html', '/contact.html'];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p => `  <url><loc>${base}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
});

/* ---------- API ---------- */
app.get('/api/health', (req, res) => res.json({
  ok: true, mode: process.env.GEMINI_API_KEY ? 'gemini' : 'demo',
  paddleConfigured: Boolean(process.env.PADDLE_CLIENT_TOKEN && process.env.PADDLE_PRICE_PILOT),
  storage: DB_WRITABLE ? (IS_SERVERLESS ? 'tmp' : 'disk') : 'memory',
  reports: Object.keys(db.reports).length, uptime: Math.round(process.uptime()), views: statsSummary()
}));
app.get('/api/config', (req, res) => res.json({
  paddleClientToken: process.env.PADDLE_CLIENT_TOKEN || '',
  paddleEnv: process.env.PADDLE_ENV || 'sandbox',
  prices: { pilot: process.env.PADDLE_PRICE_PILOT || '' },
  analyticsId: process.env.ANALYTICS_ID || ''
}));
app.get('/api/report/:id', (req, res) => {
  const report = findReport(req.params.id, req.query.d);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  res.json(report);
});

app.post('/api/contact', rateLimit(10, 3600000), (req, res) => {
  const name = clean(req.body.name, 80), email = clean(req.body.email, 160);
  const topic = clean(req.body.topic, 60) || 'General question';
  const message = clean(req.body.message, 4000);
  if (!name || !validEmail(email) || !message) return res.status(400).json({ error: 'Name, a valid email and a message are required.' });
  db.contacts.push({ id: crypto.randomBytes(4).toString('hex'), name, email, topic, message, at: new Date().toISOString(), read: false });
  if (db.contacts.length > 1000) db.contacts = db.contacts.slice(-1000);
  save();
  res.json({ ok: true });
});

/* email capture tied to a report (lead) */
app.post('/api/lead', rateLimit(20, 3600000), (req, res) => {
  const email = clean(req.body.email, 160);
  const reportId = clean(req.body.reportId, 40);
  if (!validEmail(email)) return res.status(400).json({ error: 'A valid email is required.' });
  db.leads.push({ id: crypto.randomBytes(4).toString('hex'), email, reportId: db.reports[reportId] ? reportId : '', at: new Date().toISOString() });
  if (db.leads.length > 5000) db.leads = db.leads.slice(-5000);
  save();
  res.json({ ok: true, message: 'Saved. Keep the report link — email delivery is switched on by the owner.' });
});

/* lightweight analytics event sink (no personal data) */
app.post('/api/event', rateLimit(120, 3600000), (req, res) => {
  const name = clean(req.body.name, 60);
  if (name) { db.events.push({ name, at: new Date().toISOString() }); if (db.events.length > 5000) db.events = db.events.slice(-5000); save(); }
  res.json({ ok: true });
});

app.post('/api/scorecard', rateLimit(30, 3600000), async (req, res) => {
  const business = clean(req.body.business);
  const city = clean(req.body.city, 80);
  const category = clean(req.body.category, 60);
  const agencyName = clean(req.body.agencyName, 80) || 'Your Agency';
  const agencyColor = /^#[0-9a-f]{6}$/i.test(req.body.agencyColor || '') ? req.body.agencyColor : '#c2410c';
  const ownReviews = Number.isFinite(+req.body.ownReviews) && req.body.ownReviews !== '' ? Math.max(0, Math.floor(+req.body.ownReviews)) : null;
  const competitorReviews = Number.isFinite(+req.body.competitorReviews) && req.body.competitorReviews !== '' ? Math.max(0, Math.floor(+req.body.competitorReviews)) : null;
  if (!business || !city || !category) return res.status(400).json({ error: 'Business, city and category are required.' });

  const cacheKey = escKey(`${business}|${city}|${category}`);
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL) { bump('checkerRuns'); bump('checkerCached'); return res.json({ ...cached.report, sharePath: sharePathFor(cached.report), cached: true }); }

  const today = new Date().toISOString().slice(0, 10);
  if (db.cap.day !== today) db.cap = { day: today, count: 0 };
  if (process.env.GEMINI_API_KEY && db.cap.count >= DAILY_CAP)
    return res.status(429).json({ error: 'Daily report cap reached. This protects the API budget; try again tomorrow.' });

  const prompts = buildPrompts(category, city);
  const reviewGap = ownReviews !== null && competitorReviews !== null ? competitorReviews - ownReviews : null;
  let report;
  if (!process.env.GEMINI_API_KEY) {
    report = {
      mode: 'demo', score: null, business, city, category, agencyName, agencyColor,
      prompts, mentions: null, competitors: [], ownReviews, competitorReviews, reviewGap,
      fixes: fixList(0, prompts.length, reviewGap),
      note: 'DEMO / MANUAL MODE: no Gemini key is connected, so no live AI answers were checked and no score was invented. Add GEMINI_API_KEY on the server, or enter verified manual findings before sending this to a client.'
    };
  } else {
    try {
      db.cap.count++; save();
      /* Batches of 5: sequential calls risk the serverless time limit,
         all-at-once risks free-tier rate limits (retry handles 429s). */
      const answers = [];
      for (let i = 0; i < prompts.length; i += 5) {
        const batch = prompts.slice(i, i + 5);
        answers.push(...await Promise.all(batch.map(async prompt => ({ prompt, answer: await askGemini(prompt) }))));
      }
      const needle = escKey(business);
      answers.forEach(a => { a.named = escKey(a.answer).includes(needle); });
      const mentions = answers.filter(a => a.named).length;
      report = {
        mode: 'gemini', engine: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        score: Math.round((mentions / prompts.length) * 100), business, city, category,
        agencyName, agencyColor, prompts, mentions, answers, competitors: [], ownReviews, competitorReviews, reviewGap,
        fixes: fixList(mentions, prompts.length, reviewGap),
        note: 'Competitor names should be reviewed from the saved answers before client delivery; this app does not invent competitor or review data.'
      };
    } catch (err) { return res.status(502).json({ error: err.message }); }
  }
  report.id = crypto.randomBytes(6).toString('hex');
  report.date = new Date().toISOString();
  report.sharePath = sharePathFor(report);
  report.cacheKey = cacheKey;
  report.disclaimer = 'Sample-based estimate only. AI answers vary by time, place and wording, and an API answer is not a copy of what every consumer sees in an AI app. No ranking is promised.';
  bump('checkerRuns'); bump('reportsCreated');
  db.reports[report.id] = report;
  cache.set(cacheKey, { at: Date.now(), report });
  save();
  res.json(report);
});

/* ---------- shareable report page (server-rendered, print/PDF friendly) ---------- */
app.get('/report/:id', (req, res) => {
  const r = findReport(req.params.id, req.query.d);
  if (!r) return res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
  if (!BOT_UA.test(req.get('user-agent') || '')) bump('reportViews');
  const date = new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const score = r.score === null ? 'Demo' : `${r.score}<small>/100</small>`;
  const mentions = r.mentions === null ? 'Not checked — demo/manual mode' : `Named in ${r.mentions} of ${r.prompts.length} sample answers`;
  const reviews = r.ownReviews === null ? 'Review counts not entered'
    : `${r.ownReviews} reviews${r.competitorReviews !== null ? ` vs ${r.competitorReviews} for the top competitor (gap ${r.reviewGap})` : ''}`;
  const promptRows = (r.answers && r.answers.length)
    ? r.answers.map(a => { const named = a.named !== undefined ? a.named : escKey(a.answer).includes(escKey(r.business)); return `<tr><td>${escHtml(a.prompt)}</td><td><span class="verdict ${named ? 'yes' : 'no'}">${named ? 'Yes' : 'No'}</span></td></tr>`; }).join('')
    : r.prompts.map(p => `<tr><td>${escHtml(p)}</td><td><span class="verdict no">${r.mentions === null ? 'Not checked' : 'See note above'}</span></td></tr>`).join('');
  const base = SITE_URL || `${req.protocol}://${req.get('host')}`;
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(r.business)} — AI Visibility Scorecard</title>
<meta name="description" content="AI visibility scorecard for ${escHtml(r.business)}, ${escHtml(r.city)}. ${escHtml(mentions)}.">
<meta property="og:title" content="${escHtml(r.business)} — AI Visibility Scorecard">
<meta property="og:description" content="${escHtml(mentions)} · ${escHtml(r.city)} · ${date}">
<meta property="og:type" content="website"><meta property="og:url" content="${base}/report/${r.id}">
<link rel="stylesheet" href="/styles.css"></head>
<body class="report-page"><main class="report-wrap">
<article class="sheet result">
  <div class="sheet-head"><span class="report-brand"><i class="agency-dot" style="background:${escHtml(r.agencyColor)}"></i><span>${escHtml(r.agencyName)}</span></span>
  <span class="stamp">${r.mode === 'demo' ? 'Demo / manual' : 'Live sample'}</span></div>
  <div class="sheet-title"><h1>${escHtml(r.business)}</h1>
  <p class="mono muted">${escHtml(r.category)} · ${escHtml(r.city)} · ${date}${r.engine ? ` · Engine: ${escHtml(r.engine)}` : ''}</p></div>
  <div class="score-block"><div class="score-num">${score}</div>
  <div class="score-note"><strong>${escHtml(mentions)}</strong><span>${escHtml(reviews)}</span></div></div>
  ${r.score !== null ? `<div class="scale" role="img" aria-label="Visibility score ${r.score} out of 100"><i style="--w:${r.score}%;width:${r.score}%"></i></div>` : ''}
  <p>${escHtml(r.note)}</p>
  <h4 class="mono">Fix first</h4>
  <ol class="priority-list compact">${r.fixes.map((f, i) => `<li><span>P${i + 1}</span><div>${escHtml(f)}</div></li>`).join('')}</ol>
  <h4 class="mono">Prompt-by-prompt evidence</h4>
  <table class="ledger-table"><thead><tr><th>Prompt</th><th>Named?</th></tr></thead><tbody>${promptRows}</tbody></table>
  <p class="fine">${escHtml(r.disclaimer)}</p>
  <div class="report-actions no-print">
    <button class="btn primary" onclick="window.print()">Print / save PDF</button>
    <button class="btn line" id="copyBtn">Copy link</button>
    <a class="btn line" href="/#checker">Run another checker</a>
  </div>
  <form id="leadForm" class="lead-form no-print">
    <label>Email me this report link<input type="email" name="email" required placeholder="you@agency.com" autocomplete="email"></label>
    <button class="btn line" type="submit">Save my email</button>
    <p class="fine" id="leadMsg" role="status"></p>
  </form>
</article></main>
<script>
document.getElementById('copyBtn').addEventListener('click',async e=>{try{await navigator.clipboard.writeText(location.href);e.target.textContent='Copied ✓'}catch{e.target.textContent='Copy failed'}});
document.getElementById('leadForm').addEventListener('submit',async e=>{e.preventDefault();
 const email=new FormData(e.target).get('email');
 const r=await fetch('/api/lead',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,reportId:'${r.id}'})});
 const b=await r.json();document.getElementById('leadMsg').textContent=r.ok?b.message:(b.error||'Something went wrong.');});
</script><script defer src="/_vercel/insights/script.js"></script></body></html>`);
});

/* ---------- admin (token via ADMIN_TOKEN env; header or ?token=) ---------- */
function requireAdmin(req, res, next) {
  const token = process.env.ADMIN_TOKEN || '';
  const given = req.get('x-admin-token') || req.query.token || '';
  if (!token) return res.status(503).json({ error: 'Admin is disabled. Set ADMIN_TOKEN in the hosting environment to enable it.' });
  const a = Buffer.from(given), b = Buffer.from(token);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Unauthorized.' });
  next();
}
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const reports = Object.values(db.reports).sort((x, y) => y.date.localeCompare(x.date));
  res.json({
    counts: { reports: reports.length, contacts: db.contacts.length, leads: db.leads.length, events: db.events.length },
    mode: process.env.GEMINI_API_KEY ? 'gemini' : 'demo',
    views: statsSummary(),
    cap: db.cap, dailyCap: DAILY_CAP,
    reports: reports.slice(0, 100).map(r => ({ id: r.id, business: r.business, city: r.city, category: r.category, score: r.score, mode: r.mode, date: r.date, sharePath: r.sharePath })),
    contacts: db.contacts.slice(-100).reverse(),
    leads: db.leads.slice(-100).reverse()
  });
});
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

/* ---------- static + 404 ---------- */
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', etag: true }));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error.' }); });

if (require.main === module) app.listen(PORT, () => console.log(`Scorecard Pro running on http://localhost:${PORT}`));
module.exports = app;
