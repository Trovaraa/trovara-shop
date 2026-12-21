# Trovara Shop (Accounts)

Customer Accounts SPA for **https://shop.trovara.farm**. Looks like Trovara OS
(operations chrome). It is **not** Trovara OS and is **not** published on Netlify.

Staff login stays on os.trovara.farm. The farm marketing site (trovara.farm)
links here and 301s old `/shop` paths.

## Local

Use the Node 24 version pinned in `.nvmrc`. The shop API is Trovara OS `trovara-api` on `127.0.0.1:3000`.

```bash
nvm use
npm ci
npm run dev          # http://127.0.0.1:5174
```

Vite proxies `/shop` JSON to the OS API. GET aliases (`/shop`, `/shop/verify-email`,
`/shop/reset-password`, and `/shop/credits/claim`) still render this SPA.

## Saved baskets and feedback

Choose **Repeat this basket** at checkout to save a weekly, fortnightly or monthly basket. In **My orders → Upcoming basket checkouts**, customers can edit extras, reschedule, skip one delivery or stop repeating. Each checkout still needs approval and payment. Saving a schedule does not reserve stock or place orders. The date and cutoff use West Africa Time.

Customers can suggest a crop from the Shop page. Guests provide an email and signed-in customers use their account email. Staff can review suggestions in **OS → Customer Insights**.

The public catalogue reads its settings from OS **Products**. Staff manage the Family Basket, product prices, inventory links, delivery windows, area fees and credit value there. The delivery selector previews windows and cutoffs in WAT. The OS API checks the area, window, remaining capacity, available inventory and current discount when quoting. Stock counts on the storefront exclude reservations.

Deploy the matching OS API and its database migrations before publishing these controls. The API supplies the credit rate when redemption is enabled. Shop displays the discount and remaining total only after the customer opts in for that order.

## Production

Second CloudPanel site on the same VPS as OS:

- Web root: `/home/trovara-os/htdocs/shop.trovara.farm`
- nginx: [`docs/nginx-shop.trovara.farm.conf.example`](./docs/nginx-shop.trovara.farm.conf.example)
- Deploy: `./deploy.sh` (this repo only — do not run from `trovara-os`)

Install the nginx policy from that template and reload nginx before the next
shop release. `deploy.sh` now verifies the public CSP, Permissions Policy,
HSTS, MIME-sniffing, and referrer headers after release; it intentionally fails
if server configuration has drifted.

OS production `.env` still needs `PUBLIC_SHOP_URL=https://shop.trovara.farm` and
`https://shop.trovara.farm` in `CORS_ORIGIN` so verify/reset/order emails and
cookies work. That API config is not this frontend.

## CI

PRs and `main` run [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)
(lint, `npm audit`, tests, production build) and
[`.github/workflows/security.yml`](./.github/workflows/security.yml) (CodeQL,
gitleaks, OSV-Scanner, ESLint), matching Trovara OS and the marketing site.
