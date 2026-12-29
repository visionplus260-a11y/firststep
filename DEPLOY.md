# First Steps (أوّل الخطوات) on Cloudflare Pages

One Pages project, `firststep`, serves everything from the `site` folder:
the site, the free guide, the reader at `/app/`, payments, and the admin report at `/report`.
`site/_worker.js/` is the server (ported from the Node version, `server.mjs`).
`site/priv/` holds the guide PDF; the worker never serves it by its own address.

Bindings on the `firststep` project:
- D1 database bound as `DB`: registrations, visits and downloads (tables are created on first use)
- KV namespace bound as `CODES`: buyers' devices and stopped codes

Variables: `PRICE_IQD`, `SALES_OPEN`, `WAYL_ENV`, `SITE_ORIGIN` (text);
secrets: `SIGNING_KEY`, `WAYL_API_KEY`, `ADMIN_PASSWORD` (10 characters or more).
Optional: `GUIDE_FORM=no` for a direct download, `TERMS_REVIEWED=yes` to drop the draft banner.

`app/` and the `firststep-app` project are the previous reader; the new site no longer uses them.
