# Premium Collection Point UK — Gift Shop

Standalone e-commerce website. Node.js, zero packages to install.

- Storefront: `/`
- Owner backend/admin: `/admin` (separate link, password protected)
- Business: Premium Collection Point UK — Gift Shop, 100 Bolton Road, Blackburn BB2 3PZ, WhatsApp 07876 357106
- Categories: Home Décor, Gifts, Crockery, Kitchenware, Clothing

## Important: demo prices
Seed product prices are **demo prices only** — edit them to real prices in `/admin` before trading. Product photos supplied at build time are seeded as the initial catalogue; the owner can add/edit/delete products and upload photos in `/admin`.

## Run locally / own server
```bash
ADMIN_PASSWORD='choose-a-strong-password' npm start
```
Then open http://localhost:3000 and http://localhost:3000/admin

If `ADMIN_PASSWORD` is not set, admin login is locked (503) — there is no default password.

## Deploy on Render (free demo)
1. Put this folder in a GitHub repository (render.yaml at repo root), or create a Web Service manually:
   - Runtime: Node, Plan: Free
   - Build command: `npm install`
   - Start command: `npm start`
   - Health check path: `/healthz`
2. Environment variables:
   - `ADMIN_PASSWORD` — set your own (or read the generated value in Render → Environment)
   - `NODE_VERSION=20`
   - Optional Stripe keys below.
3. Note: Render may ask for a payment card even on the Free plan at service creation.

**Free-tier caveat:** Render free services sleep when idle and the filesystem is ephemeral — `data.json` (products/orders) and uploaded photos can reset on restart/redeploy. Fine for demo/showing; for real trading use your own server or a paid service with a persistent disk. `DATA_FILE` and `UPLOAD_DIR` env vars can point at a persistent disk.

## Card payments (Stripe)
Payments use Stripe Checkout. The shop owner needs their **own Stripe account**; Stripe fees apply per transaction.

1. Create a Stripe account and complete verification.
2. In Stripe Dashboard → Developers → API keys, copy the **Secret key**.
3. Set env var `STRIPE_SECRET_KEY` on the server (never put it in code or chat). Restart/redeploy.
4. Optional but recommended: Stripe Dashboard → Developers → Webhooks → add endpoint `https://YOUR-DOMAIN/api/stripe-webhook`, event `checkout.session.completed`, copy the signing secret into env var `STRIPE_WEBHOOK_SECRET`.
5. Test with Stripe test keys first (test card 4242 4242 4242 4242), then swap to live keys.

Without `STRIPE_SECRET_KEY`, checkout still saves the order and falls back to pay on collection / bank transfer arranged with the shop — clearly labelled on the site.

## Data
- `data.json` — settings, products, orders (created on first run with seed catalogue).
- `public/images/` — seeded product/banner photos.
- `public/uploads/` — owner-uploaded product photos (JPG/PNG/WebP/GIF, max 5MB).
