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
| `GEMINI_MODEL` | Default `gemini-2.5-flash`; deploy se pehle official Google model page par current naam confirm karo |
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

## Free hosting deploy (Render/Railway jaisi Node hosting)
1. Code GitHub par push karo (`.env` gitignore mein hai, key push nahi hogi).
2. Hosting par new Web Service banao, repo connect karo.
3. Build command: `npm install` · Start command: `npm start`
4. Env vars hosting dashboard mein dalo.
5. Deploy ke baad `/api/health` kholo: `mode` demo ya gemini dikhayega.
6. Domain abhi mat khareedo; free subdomain chalega. Domain pehli kamai se.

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
