const form = document.getElementById('scoreForm');
const result = document.getElementById('result');
const errorBox = document.getElementById('formError');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Reading progress */
const progress = document.getElementById('readProgress');
addEventListener('scroll', () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  if (progress) progress.style.width = `${max > 0 ? (scrollY / max) * 100 : 0}%`;
}, { passive: true });

/* Quiet entrance */
const io = new IntersectionObserver(entries => {
  entries.forEach((e, i) => {
    if (!e.isIntersecting) return;
    e.target.style.transitionDelay = reducedMotion ? '0ms' : `${Math.min(i, 3) * 70}ms`;
    e.target.classList.add('in');
    e.target.querySelectorAll('.bar i').forEach(bar => { bar.style.width = bar.style.getPropertyValue('--w'); });
    io.unobserve(e.target);
  });
}, { threshold: 0.1 });
document.querySelectorAll('.reveal').forEach(el => io.observe(el));

/* Hero score: count, ring and bars */
const scoreEl = document.querySelector('[data-count]');
if (scoreEl) {
  const target = +scoreEl.dataset.count;
  const ring = document.querySelector('.ring-value');
  const run = () => {
    if (ring) ring.style.strokeDashoffset = String(327 * (1 - target / 100));
    document.querySelectorAll('.demo .bar i').forEach(bar => { bar.style.width = bar.style.getPropertyValue('--w'); });
    if (reducedMotion) { scoreEl.textContent = target; return; }
    const t0 = performance.now(), dur = 1000;
    const tick = t => {
      const p = Math.min(1, (t - t0) / dur);
      scoreEl.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { run(); o.disconnect(); } }, { threshold: 0.35 }).observe(scoreEl);
}

/* Demo tabs */
const tabs = [...document.querySelectorAll('[data-tab]')];
function activateTab(tab, focus = false) {
  tabs.forEach(t => t.setAttribute('aria-selected', String(t === tab)));
  document.querySelectorAll('[data-panel]').forEach(panel => {
    const active = panel.dataset.panel === tab.dataset.tab;
    panel.classList.toggle('hidden', !active);
    if (active) panel.querySelectorAll('.bar i').forEach(bar => { bar.style.width = bar.style.getPropertyValue('--w'); });
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', e => {
    if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    activateTab(next, true);
  });
});

/* White-label live preview */
const brandNameInput = document.getElementById('brandNameInput');
const brandColorInput = document.getElementById('brandColorInput');
const sampleAgency = document.getElementById('sampleAgency');
const previewDot = document.getElementById('previewDot');
function setBrand(name, color) {
  if (sampleAgency && name !== undefined) sampleAgency.textContent = name.trim() || 'Your Agency';
  if (previewDot && color) previewDot.style.background = color;
  const formAgency = form?.elements.agencyName;
  const formColor = form?.elements.agencyColor;
  if (formAgency && name !== undefined) formAgency.value = name;
  if (formColor && color) formColor.value = color;
}
brandNameInput?.addEventListener('input', e => setBrand(e.target.value));
brandColorInput?.addEventListener('input', e => {
  document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
  setBrand(undefined, e.target.value);
});
document.querySelectorAll('.swatch').forEach(swatch => swatch.addEventListener('click', () => {
  document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('active', s === swatch));
  if (brandColorInput) brandColorInput.value = swatch.dataset.color;
  setBrand(undefined, swatch.dataset.color);
}));

/* Form step indicator follows focus */
form?.querySelectorAll('fieldset').forEach(fieldset => {
  fieldset.addEventListener('focusin', () => {
    document.querySelectorAll('[data-step-dot]').forEach(dot =>
      dot.classList.toggle('active', dot.dataset.stepDot === fieldset.dataset.step));
  });
});

function validateForm(data) {
  let firstBad = null;
  const checks = [
    ['business', data.business.trim().length >= 2, 'Enter the business name.'],
    ['city', data.city.trim().length >= 2, 'Enter the city.'],
    ['ownReviews', data.ownReviews === '' || (+data.ownReviews >= 0 && Number.isFinite(+data.ownReviews)), 'Review counts cannot be negative.'],
    ['competitorReviews', data.competitorReviews === '' || (+data.competitorReviews >= 0 && Number.isFinite(+data.competitorReviews)), 'Review counts cannot be negative.']
  ];
  let message = '';
  checks.forEach(([name, ok, text]) => {
    const input = form.elements[name];
    input.classList.toggle('invalid', !ok);
    input.setAttribute('aria-invalid', String(!ok));
    if (!ok && !firstBad) { firstBad = input; message = text; }
  });
  if (firstBad) { errorBox.textContent = message; firstBad.focus(); return false; }
  return true;
}

function reviewChart(r) {
  if (r.ownReviews === null || r.competitorReviews === null) return '';
  const max = Math.max(r.ownReviews, r.competitorReviews, 1);
  return `<h4 class="mono">Verified review counts</h4>
    <div class="review-chart">
      <div class="chart-row"><span>${esc(r.business)}</span><div class="bar client-bar"><i style="--w:${Math.round(r.ownReviews / max * 100)}%"></i></div><b>${r.ownReviews}</b></div>
      <div class="chart-row"><span>Top competitor</span><div class="bar"><i style="--w:${Math.round(r.competitorReviews / max * 100)}%"></i></div><b>${r.competitorReviews}</b></div>
    </div>`;
}

function promptTable(r) {
  if (Array.isArray(r.answers) && r.answers.length) {
    const needle = r.business.toLowerCase();
    return `<h4 class="mono">Prompt-by-prompt evidence</h4>
      <table class="ledger-table"><thead><tr><th>Prompt</th><th>Named?</th></tr></thead><tbody>
      ${r.answers.map(a => `<tr><td>${esc(a.prompt)}</td><td><span class="verdict ${a.answer.toLowerCase().includes(needle) ? 'yes' : 'no'}">${a.answer.toLowerCase().includes(needle) ? 'Yes' : 'No'}</span></td></tr>`).join('')}
      </tbody></table>`;
  }
  return `<h4 class="mono">Prompts prepared</h4>
    <table class="ledger-table"><tbody>
    ${r.prompts.map(p => `<tr><td>${esc(p)}</td><td><span class="verdict no">Not checked</span></td></tr>`).join('')}
    </tbody></table>`;
}

function renderReport(r) {
  const date = new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const score = r.score === null ? 'Demo' : `${r.score}<small>/100</small>`;
  const mentions = r.mentions === null ? 'Not checked — demo mode' : `Named in ${r.mentions} of ${r.prompts.length} sample answers`;
  const reviews = r.ownReviews === null ? 'Review counts not entered' : `${r.ownReviews} reviews${r.competitorReviews !== null ? ` vs ${r.competitorReviews} for the top competitor (gap ${r.reviewGap})` : ''}`;
  result.innerHTML = `
    <div class="sheet-head">
      <span class="report-brand"><i class="agency-dot" style="background:${esc(r.agencyColor)}"></i><span>${esc(r.agencyName)}</span></span>
      <span class="stamp">${r.mode === 'demo' ? 'Demo / manual' : 'Live sample'}</span>
    </div>
    <div class="sheet-title"><h3>${esc(r.business)}</h3>
    <p class="mono muted">${esc(r.category)} · ${esc(r.city)} · ${date}${r.engine ? ` · Engine: ${esc(r.engine)}` : ''}</p></div>
    <div class="score-block">
      <div class="score-num" style="font-size:${r.score === null ? '64px' : '88px'}">${score}</div>
      <div class="score-note"><strong>${esc(mentions)}</strong><span>${esc(reviews)}</span></div>
    </div>
    ${r.score !== null ? `<div class="scale" role="img" aria-label="Visibility score ${r.score} out of 100"><i style="--w:${r.score}%"></i></div>` : ''}
    <p>${esc(r.note)}</p>
    ${reviewChart(r)}
    <h4 class="mono">Fix first</h4>
    <ol class="priority-list compact">${r.fixes.map((f, i) => `<li><span>P${i + 1}</span><div>${esc(f)}</div></li>`).join('')}</ol>
    ${promptTable(r)}
    <p class="fine">${esc(r.disclaimer)}</p>
    <p><span class="tag">Shareable report</span><a href="${esc(r.sharePath)}">${esc(location.origin + r.sharePath)}</a>
    <button type="button" class="btn line" id="copyReportLink" style="padding:8px 14px;margin-left:10px">Copy link</button>
    <a class="btn line" href="${esc(r.sharePath)}" style="padding:8px 14px;margin-left:6px">Open report page</a>
    <button type="button" class="btn line" id="printReport" style="padding:8px 14px;margin-left:6px">Print / PDF</button></p>
    <form id="leadForm" class="lead-form no-print">
      <label>Email me this report link<input type="email" name="email" required placeholder="you@agency.com" autocomplete="email"></label>
      <button class="btn line" type="submit">Save my email</button>
      <p class="fine" id="leadMsg" role="status"></p>
    </form>`;
  result.classList.remove('hidden');
  requestAnimationFrame(() => result.querySelectorAll('.bar i,.scale i').forEach(bar => { bar.style.width = bar.style.getPropertyValue('--w'); }));
  document.getElementById('printReport')?.addEventListener('click', () => window.print());
  document.getElementById('leadForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const email = new FormData(e.target).get('email');
    const msg = document.getElementById('leadMsg');
    try {
      const res = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, reportId: r.id }) });
      const body = await res.json();
      msg.textContent = res.ok ? body.message : (body.error || 'Something went wrong.');
    } catch { msg.textContent = 'Network error. The report link above still works.'; }
  });
  document.getElementById('copyReportLink')?.addEventListener('click', async e => {
    try { await navigator.clipboard.writeText(location.origin + r.sharePath); e.target.textContent = 'Copied ✓'; }
    catch { e.target.textContent = 'Copy failed'; }
  });
  result.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
}

form?.addEventListener('submit', async e => {
  e.preventDefault(); errorBox.textContent = '';
  const data = Object.fromEntries(new FormData(form).entries());
  if (!validateForm(data)) return;
  const btn = form.querySelector('[type=submit]');
  const label = btn.innerHTML;
  const loading = document.getElementById('loadingState');
  const loadingText = document.getElementById('loadingText');
  const messages = ['Preparing the ten prompts…', 'Sampling AI answers…', 'Counting mentions…', 'Building the fix list…'];
  let step = 0;
  btn.disabled = true; btn.textContent = 'Creating…';
  loading?.classList.remove('hidden');
  const timer = reducedMotion ? null : setInterval(() => {
    step = Math.min(step + 1, messages.length - 1);
    if (loadingText) loadingText.textContent = messages[step];
  }, 1400);
  try {
    const res = await fetch('/api/scorecard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Something went wrong.');
    history.replaceState(null, '', body.sharePath);
    renderReport(body);
  } catch (err) { errorBox.textContent = err.message; }
  finally {
    if (timer) clearInterval(timer);
    loading?.classList.add('hidden');
    btn.disabled = false; btn.innerHTML = label;
  }
});

(async () => {
  const id = new URLSearchParams(location.search).get('report');
  if (id) {
    try {
      const res = await fetch(`/api/report/${encodeURIComponent(id)}`);
      if (res.ok) renderReport(await res.json());
    } catch {}
  }
  let cfg = {};
  try { cfg = await (await fetch('/api/config')).json(); } catch {}
  /* Analytics placeholder: owner sets ANALYTICS_ID (GA4) in env; nothing loads without it. */
  if (cfg.analyticsId) {
    const g = document.createElement('script');
    g.async = true; g.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.analyticsId);
    document.head.appendChild(g);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date()); gtag('config', cfg.analyticsId);
  }
  const track = name => { try { navigator.sendBeacon?.('/api/event', new Blob([JSON.stringify({ name })], { type: 'application/json' })); } catch {} };
  let paddleReady = false;
  document.querySelectorAll('[data-plan]').forEach(btn => btn.addEventListener('click', () => {
    const priceId = cfg.prices?.[btn.dataset.plan];
    if (!cfg.paddleClientToken || !priceId || !window.Paddle) {
      alert('Checkout is not connected yet. The owner needs to add the Paddle client token and price ID in the hosting environment variables.');
      return;
    }
    track('pilot_checkout_open');
    /* Paddle account verification / approved-domain check pending ho to live
       checkout khamoshi se fail ho sakta hai — error chhupana nahi, customer
       ko saaf rasta dena hai taake sale haath se na jaye. */
    const checkoutFailed = () => {
      track('pilot_checkout_error');
      alert('Checkout could not open just now. Please use the contact page and we will set up your $10 pilot manually — no charge until it is confirmed.');
      location.href = '/contact.html';
    };
    try {
      if (!paddleReady) {
        Paddle.Environment.set(cfg.paddleEnv === 'production' ? 'production' : 'sandbox');
        Paddle.Initialize({
          token: cfg.paddleClientToken,
          eventCallback: ev => {
            if (ev.name === 'checkout.completed') {
              track('pilot_checkout_completed');
              btn.textContent = 'Pilot started ✓ Check your email';
              btn.disabled = true;
            } else if (ev.name === 'checkout.error') {
              checkoutFailed();
            }
          }
        });
        paddleReady = true;
      }
      Paddle.Checkout.open({ items: [{ priceId, quantity: 1 }] });
    } catch { checkoutFailed(); }
  }));
})();

/* ===== Full-site interaction upgrade ===== */
/* Scroll-spy navigation */
(() => {
  const links = [...document.querySelectorAll('nav a[href^="#"]')];
  const sections = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  if (!sections.length) return;
  const spy = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      links.forEach(a => a.classList.toggle('active', a.getAttribute('href') === `#${entry.target.id}`));
    });
  }, { rootMargin: '-35% 0px -55% 0px' });
  sections.forEach(section => spy.observe(section));
})();

/* Checker live summary */
(() => {
  if (!form) return;
  const business = document.getElementById('summaryBusiness');
  const meta = document.getElementById('summaryMeta');
  const agency = document.getElementById('summaryAgency');
  const sync = () => {
    const d = Object.fromEntries(new FormData(form).entries());
    if (business) business.textContent = d.business?.trim() || 'Your client';
    if (meta) meta.textContent = [d.city?.trim(), d.category].filter(Boolean).join(' · ') || 'City and trade will appear here.';
    if (agency) agency.textContent = d.agencyName?.trim() || 'Your Agency';
  };
  form.addEventListener('input', sync);
  form.addEventListener('change', sync);
  brandNameInput?.addEventListener('input', () => requestAnimationFrame(sync));
  sync();
})();

/* Clear field errors as soon as the user fixes them */
form?.querySelectorAll('input,select').forEach(input => {
  input.addEventListener('input', () => {
    input.classList.remove('invalid');
    input.removeAttribute('aria-invalid');
    if (errorBox && !form.querySelector('.invalid')) errorBox.textContent = '';
  });
});

/* Animated ledger numbers where the value is a plain count */
(() => {
  const targets = [...document.querySelectorAll('.ledger b,.pilot-math b')]
    .filter(el => /^\d+$/.test(el.textContent.trim()));
  const animate = el => {
    const end = +el.textContent.trim();
    if (reducedMotion || end === 0) return;
    const t0 = performance.now(), dur = 800;
    const tick = t => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const counterIO = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    animate(entry.target);
    counterIO.unobserve(entry.target);
  }), { threshold: .5 });
  targets.forEach(el => counterIO.observe(el));
})();
