# AI-Visibility Scorecard Pro

White-label AI visibility reports for US/UK local agencies serving home-service businesses.
Pilot month **$10**. Agency plan abhi nahi rakha (Usama ka faisla 2026-12-17).

## Seedhi baat / honest status
- Bina `GEMINI_API_KEY` ke app **demo/manual mode** mein chalti hai. Demo score invent nahi hota; report par saaf label aata hai.
- Gemini free tier ki limit hoti hai aur Search grounding free tier par nahi milti. Report sample-based estimate hai, consumer AI app ke jawab ki copy nahi.
- Bank details is app mein kabhi nahi dalni. Payment Paddle lega aur payout owner Paddle dashboard se apne Payoneer/bank par set karega.

## Local run
```bash
cd ~/workspace/scorecard-pro
npm install
cp .env.example .env   # phir .env mein apni values dalo, commit kabhi nahi
npm start
```
Browser: http://localhost:3000

## Environment variables
| Variable | Matlab |
|---|---|
| `PORT` | Server port, hosting khud de deti hai |
| `GEMINI_API_KEY` | Owner khud Google AI Studio se banaye; code/chat mein kabhi nahi |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite`; deploy se pehle official Google model page par current naam confirm karo |
| `MAX_PROMPTS_PER_REPORT` | Zyada se zyada 10 |
| `DAILY_REPORT_CAP` | Roz ki hard cap, API budget bachane ke liye |
| `CACHE_TTL_HOURS` | Ek hi business/city/category dobara check na ho |
| `PADDLE_CLIENT_TOKEN` | Paddle dashboard se client-side token |
| `PADDLE_ENV` | `sandbox` test ke liye, `production` live ke liye |
| `PADDLE_PRICE_PILOT` | $10 pilot ki Paddle price ID |

## Gemini key — owner khud
1. Google AI Studio mein apne Google account se login karo.
2. API key banao. Billing/card tab tak mat lagao jab tak pilot interest ya pehla $10 na aaye.
3. Key sirf `.env` ya hosting dashboard ke environment variables mein dalo.
4. Key chat, GitHub ya code mein kabhi mat bhejo. GitHub ki "free keys" chori shuda ho sakti hain — kabhi istemal nahi.

## Paddle setup — owner khud
1. Paddle par seller account banao aur pehle Pakistan seller eligibility/approval official page se confirm karo.
2. Ek product/price banao: Pilot $10 first month.
3. Payout method (Payoneer/wire) **Paddle dashboard mein khud** set karo. Bank details is app ya chat mein mat do.
4. Client token aur dono price IDs hosting env vars mein dalo.
5. Pehle `PADDLE_ENV=sandbox` par test checkout karo, phir production.

## Free hosting deploy (Vercel — card nahi mangta)
1. Code GitHub par push karo (`.env` gitignore mein hai, key push nahi hogi).
2. Vercel par GitHub se login karke repo import karo. Framework preset: **Other**. Build/start command khali rakho — `vercel.json` sab requests `server.js` (Express app) par bhejta hai aur `public/` static files saath include karta hai.
3. Env vars Vercel dashboard (Project → Settings → Environment Variables) mein dalo: `GEMINI_API_KEY`, `PADDLE_CLIENT_TOKEN`, `PADDLE_ENV`, `PADDLE_PRICE_PILOT`, `ADMIN_TOKEN`, `SITE_URL` (live URL). Key sirf wahan, chat/code mein kabhi nahi.
4. Deploy ke baad `/api/health` kholo: `mode` demo ya gemini, `storage` tmp dikhayega.
5. Domain abhi mat khareedo; free `*.vercel.app` subdomain chalega. Domain pehli kamai se.
6. Serverless hadd: reports/contacts `/tmp` mein save hote hain, jo sirf garam function instance tak rehta hai — cold start/redeploy par purani reports ja sakti hain. Paying customers aayein to asal database (masalan free Postgres) lagao. Gemini calls 5-5 ke batch mein jati hain taake function time limit mein rahe.

## API
- `GET /api/health` · `GET /api/config` — sirf public config (Paddle token/price, analytics ID)
- `POST /api/scorecard` — `{business, city, category, agencyName, agencyColor, ownReviews, competitorReviews}`
- `GET /report/:id` — shareable report page, Print/PDF button ke saath; `GET /api/report/:id` JSON
- `POST /api/lead` — report ke liye email capture (save hota hai; email bhejna owner baad mein wire kare)
- `POST /api/contact` — messages save hote hain, admin mein dikhte hain
- `GET /admin` — owner overview; `ADMIN_TOKEN` env lazmi, token page mein dalo (chat/code mein kabhi nahi)
- `GET /robots.txt` · `GET /sitemap.xml` — `SITE_URL` env set karo live domain ke liye
- Rate limiting, security headers aur daily API cap built-in hain; Gemini retry/timeout ke saath hai
- `ANALYTICS_ID` (GA4) env set ho to hi analytics load hota hai

## Limits / agla step
- Reports/contact/leads `data/db.json` mein save hote hain (restart par nahi kho te). Free hosting par disk aksar ephemeral hoti hai — paying customers aayein to persistent disk ya asal database lagao, `DATA_DIR` env se jagah badal sakte ho.
- Competitor names saved AI answers se review karke client ko bhejo; app competitor/review data invent nahi karti.
- Fake reviews, ranking guarantee aur spam outreach bilkul nahi.

## Views counting — roz ke asal numbers
- Built-in counter sirf **aggregate numbers** rakhta hai: homepage views, kul page views (home + terms/privacy/refund/contact), report page views, checker runs (cached समेत alag), reports created. Koi IP, user-agent, cookie ya pehchan save nahi hoti; mashhoor bots ginay nahi jate.
- Din **Asia/Karachi (PKT)** se gina jata hai. Numbers kahan dikhte hain: `GET /api/health` ke `views` hisay mein (today + totals + last 14 days) aur `/admin` overview mein table ke saath. Roz subah/shaam update ke liye health wala `views.today` parho.
- **Serverless hadd (imaandar):** Vercel par counter `/tmp` mein rehta hai, jo sirf garam function instance tak hai — cold start ya redeploy par numbers reset ho sakte hain. Ye numbers us instance ke asal numbers hain, hamesha ke kul nahi. Koi fake/backfill number kabhi mat dalo; counting jis din deploy hua, `since` wahi dikhayega.
- **Pakkay numbers ka free rasta — Vercel Web Analytics:** Hobby (free) plan par 50,000 events/mahina shamil hain, 1 mahine ki reporting window, custom events Hobby par nahi (Dec 2026 ki maloomat; enable karne se pehle Vercel pricing page par dobara confirm karo). Tareeqa: Vercel dashboard → project **ai-visibility-scorecard** → **Analytics** tab → Web Analytics **Enable** karo, phir site mein `@vercel/analytics` ka script/component lagao aur redeploy karo. Ye owner/dashboard ka kaam hai, code mein abhi nahi lagaya taake bina enable kiye aadha setup na ho. Enable ho jaye to roz ke views Vercel dashboard se bhi milenge aur built-in counter checker/report numbers deta rahega.

## Durable report links (17 Dec 2026 fix)
- Vercel `/tmp` reset se reports kho gayin aur agencies ko bheje links 404 ho gaye. Ab report ka data link ke andar compressed encode hota hai (`/report/<id>?d=...`), is liye link server restart/redeploy ke baad bhi khulta hai — koi database/card/account nahi chahiye. Link lamba (~1 KB) hota hai, ye qeemat hai.
- 17 Dec ko bheji gayi 10 reports code mein seed hain, taake un ke purane links bhi redeploy ke baad phir khul jayein.
- `REPORT_SECRET` env (Vercel dashboard mein, chat/code mein kabhi nahi) set karo to naye links HMAC-signed honge aur score badla nahi ja sakega. Secret badla to purane signed links toot jayenge — ek dafa set karke chhor do. Set na ho to links phir bhi chalte hain.
- Payment: Paddle checkout error ab khamosh nahi — customer ko contact page par bhej kar manual pilot ka rasta milta hai. Live checkout phir bhi Paddle verification + approved domain par ruk sakta hai, ye dashboard ka kaam hai.
