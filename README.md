# Sujhav — feedback board, roadmap and changelog

Each product gets a public board at `/b/<address>`. Users post ideas without an account and upvote them (one vote per idea per browser). The owner sets status (Open, Planned, In progress, Done, Closed), replies in public, and posts changelog updates that can mark ideas done. Priced in rupees: Free, Pro ₹299/month, Business ₹799/month.

## Stack (Cloudflare only)
- **Workers** – board page `/b/:slug`, public API `/api/public/*`, dashboard API
- **Workers Static Assets** – landing page, dashboard, board script
- **D1** – database `sujhav` (schema in `migrations/`)
- **Housekeeping** – about 1 in 100 requests cleans up sessions and rate-limit rows
- Abuse guards: honeypot field, per-IP limits on ideas and votes, same-origin check on public writes, optional approval (Pro)

## Deploy (Cloudflare Workers Builds)
1. Workers & Pages → Create → Import a repository → this repo, project name `sujhav`.
2. Build command `npm install`, deploy command `npx wrangler deploy`.
3. D1 id is in `wrangler.jsonc` and the schema is applied. Fresh database: `npx wrangler d1 migrations apply sujhav --remote`.

## Settings (Worker → Settings → Variables and secrets)
| Name | Type | Needed for |
|---|---|---|
| `ADMIN_EMAILS` | secret | Emails that see the Admin page |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secret | Paid plans (`rzp_test_` keys first) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | text / secret | Optional bot check on sign-up |

## Tests
```
npm install && npx wrangler d1 migrations apply sujhav --local && npx wrangler dev
node test/smoke.mjs http://localhost:8787
```
49 checks: auth, sessions, access control, cross-site blocking, board CRUD, public posting, honeypot, vote toggle, sorting, escaping, status, replies, changelog, plan limits, billing guards, account deletion.

## Email
Set the `RESEND_API_KEY` secret to switch on emails (sent from alerts@c2cv.com, replies to support.c2cv@gmail.com; `ALERT_FROM` optional).
