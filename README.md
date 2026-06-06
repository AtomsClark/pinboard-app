# pinboard

An invite-only digital corkboard for sharing local events within a group of
friends. Members pin events to a shared wall; a set of bots scrape public event
sources on a schedule and surface the good ones automatically. Live at
[pinboard.club](https://pinboard.club).

Built with **Astro 5** (SSR) on **Cloudflare Workers**, with **D1** (SQLite) for
data, **R2** for uploaded images, and a **cron trigger** that runs bot ingestion
every two hours. Sign-in is passwordless (magic-link email via Resend) and
invite-only.

This repo is a working personal project, not a turnkey product — but it's
structured so you can stand up your own instance. The steps below assume a
Cloudflare account and the `wrangler` CLI (installed as a project dependency).

## Stack

- **Astro 5** SSR via the Cloudflare adapter; `worker.js` wraps the generated
  worker and adds the `scheduled()` cron handler.
- **D1** for all relational data (`migrations/` holds the schema, applied in
  order). **R2** for uploaded card images (falls back to base64-in-D1 if the
  bucket isn't bound).
- **Resend** for transactional magic-link email.
- Bot sources live in `src/bot/sources/` (Funcheap, SeatGeek, ICS calendars,
  etc.); ingestion classifies, dedupes, and scores events, promoting strong ones
  to the curated wall and parking the rest in a back room.
- Tests: `vitest` unit tests (pure logic) + `playwright` E2E (public flows only).

## Local development

```sh
npm install
cp .dev.vars.example .dev.vars     # fill in secrets (see comments in the file)
npm run db:migrate                 # apply migrations to the local D1
npm run db:seed                    # optional sample data
npm run dev                        # http://localhost:4321
```

Without `RESEND_API_KEY` set, sign-in runs in **stub mode**: the magic link is
printed to the console and shown on the `/login?sent=1` page, so you can sign in
locally without sending email.

```sh
npm run test:unit                  # vitest
npm run test:e2e                   # playwright (needs the dev server + local migrate)
```

## Deploying your own instance

1. **Create the D1 database** and point `wrangler.jsonc` at it:
   ```sh
   npx wrangler d1 create pinboard
   ```
   Put the returned `database_id` into the `d1_databases` block in
   `wrangler.jsonc` (replacing the existing one).

2. **Apply migrations to production:**
   ```sh
   npm run db:migrate:remote
   ```

3. **Create the R2 bucket** (optional but recommended for image uploads):
   ```sh
   npx wrangler r2 bucket create pinboard-images
   ```
   The `r2_buckets` binding is already in `wrangler.jsonc`.

4. **Set up Resend** for magic-link email: add and verify a sending domain
   (SPF + DKIM DNS records), then create a sending API key. See
   [Resend's docs](https://resend.com/docs) for the domain-verification flow.

5. **Set the Worker secrets** (these are NOT committed — `.dev.vars` is for local
   only):
   ```sh
   npx wrangler secret put INGEST_SECRET       # any long random string
   npx wrangler secret put RESEND_API_KEY       # your Resend key
   npx wrangler secret put MAIL_FROM            # e.g. pinboard <noreply@yourdomain.com>
   npx wrangler secret put SEATGEEK_CLIENT_ID   # optional, enables SeatGeek source
   ```

6. **Bootstrap yourself as the first admin** (so you're not locked out — there's
   no public signup, only invites):
   ```sh
   node scripts/make-admin.mjs you@example.com --remote
   ```
   This upserts your user row with `role='admin'`. Sign in with that email's
   magic link, pick a username, then visit `/admin/invite` to issue invite codes
   for everyone else.

7. **Deploy:**
   ```sh
   npm run deploy
   ```
   `deploy` is test-gated via the `predeploy` hook (unit tests + build) — don't
   call `npx wrangler deploy` directly if you want that gate.

The cron trigger (`wrangler.jsonc` → `triggers.crons`) fires `scheduled()` every
two hours, which dispatches an internal `POST /api/ingest` carrying
`INGEST_SECRET` to run the bots. To trigger ingestion manually in local dev:
`npm run bot:run`.

## Configuration

Adjust to make it yours:

- **Event sources** — `src/bot/sources/`. Add, remove, or retune the scrapers;
  they're independent modules registered in the ingestion pipeline.
- **Curation** — the back-room-vs-wall promotion heuristic and per-source
  demotion/feature levers live in the bot/feed layer (see `CLAUDE.md` for the
  specifics).
- **Branding** — `pinboard.club` references, the `MAIL_FROM` address, and the
  city-specific copy/sources are all yours to swap.

## License

No license is currently attached, which by default means all rights reserved.
If you'd like to reuse this, open an issue.
