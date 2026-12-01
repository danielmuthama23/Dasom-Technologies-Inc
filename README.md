# Dasom Technologies Inc.

Company portfolio, product store, client portal, AI assistant and admin dashboard.
Daniel Muthama, Co-founder and Chief Executive Officer.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm start
```

Open **http://localhost:3000**. The first start prints the administrator password in the terminal. Save it.
Sign in at **http://localhost:3000/admin**, then change the password under *My account > Profile*.

| Command | What it does |
|---|---|
| `npm start` | Runs the app |
| `npm run dev` | Runs it and restarts when server files change |
| `npm test` | Runs the API tests (no internet or API keys needed) |
| `npm run reset-admin` | Prints a new administrator password |

## What is in it

**Visitors and clients**
- Home page with a "switch on what you need" project builder
- 31 services in four groups, applications for 10 industries, integration as a service
- Product store with search, filters, likes, star ratings, reviews and comments
- Cart, checkout, order history and licence keys
- Inquiry form, with replies visible in the client's account
- AI assistant (floating button and full page)

**Administrator**
- Revenue, gross profit, net profit and order charts for 30 days, 13 weeks or 12 months
- Profit by product, revenue by category, likes and ratings, CSV export
- AI analyst for questions about sales
- Approve or reject payments, reviews, comments and inquiries
- Add, edit, hide and delete products (with picture upload)
- Customers, expenses, email outbox and company settings

## Make it yours

1. **Settings** (admin): contact email, phone, WhatsApp, location, M-Pesa or bank instructions.
2. **Products** (admin): the eight products are *sample listings* with example prices and costs.
   Replace them with your real ones. Saving a product removes its "Sample listing" label.
3. **Sample sales** (admin overview): press *Remove sample data* before relying on the charts.
4. **Services, industries and integrations:** edit `server/content.js`. Keep only what you really offer.
5. **Daniel's profile and page text:** edit `public/js/pages/site.js`.
6. **Colours and fonts:** the variables at the top of `public/css/styles.css`.

## Connect email, OpenAI and card payments

Fill in `.env`, then restart.

- **Email:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Until then, messages are
  saved under *Admin > Email* and are not sent. Inquiries go to the contact email in Settings.
- **OpenAI:** `OPENAI_API_KEY`. Without it the assistant runs in offline mode, which searches your catalogue.
  `OPENAI_MODEL` changes the model. API use is billed by OpenAI.
- **Cards:** `STRIPE_SECRET_KEY`. Start with a test key. Check that Stripe supports your business's country.
  Payment is confirmed when the customer returns to the site, or when they press *Check payment*.
  There is no webhook yet.
- **M-Pesa:** orders are confirmed by hand. The customer pays, enters the transaction code, and you
  check it and press *Approve payment*. Automatic STK push is not included.

## Before going live

- Set `NODE_ENV=production` and an `https://` `APP_URL`. Leave `SEED_DEMO` and `DEMO_PAYMENTS` empty
  (or `false`), so there are no sample sales and no free test payment.
- Use a new database (delete `data/` if you tried things out), and set your own `ADMIN_PASSWORD`.
- Host it somewhere with a **persistent disk** and back up `data/` and `uploads/`.
- Set `TRUST_PROXY=true` behind a reverse proxy.
- Add your privacy policy, terms and refund policy.

## Known limits

- No password reset by email and no email address verification.
- "Mark refunded" only updates the record. Send the money back through your payment provider.
- Licence keys are generated codes. Your software has to check them if you want them enforced.
- Prices have one currency, and tax is not calculated.
- Rate limits are kept in memory, so they suit a single server.

## Project layout

```
server/   API, database (SQLite), email, AI, payments, analytics
public/   Website and dashboard (plain HTML, CSS and JavaScript, no build step)
test/     API tests
data/     Your database (created on first run)
uploads/  Product pictures
```
# Dasom-Technologies-Inc
