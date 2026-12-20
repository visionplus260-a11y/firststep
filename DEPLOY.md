# First Steps (أوّل الخطوات) on Cloudflare Pages

Two Pages projects come from this one repository. Neither has a build command.

| Pages project | Output directory | Custom domain |
|---|---|---|
| firststep | `site` | firststep.visionplusms.com |
| firststep-app | `app` | firststep-app.visionplusms.com |

`site` is the built marketing site and `app` is the built reader with `_worker.js`.
`source/` is the original package, including its README.

To rebuild after a change:
- app: in `source/كتاب ودليل اول الخطوات/نسخة_التطبيق`, run `AWAL_SECRETS_DIR=<outside folder> node build.mjs` and copy `dist` to `app`.
- site: in `source/الموقع/مصدر_الصفحات`, run `python3 -I build_pages.py --prod --reader https://firststep-app.visionplusms.com --support +9647700905992` and copy `موقع_للنشر` to `site`.

The firststep-app project needs a KV binding named CODES, the secrets SIGNING_KEY and WAYL_API_KEY,
and the variables PRICE_IQD=10000, SALES_OPEN=false, WAYL_ENV=test, SITE_ORIGIN=https://firststep.visionplusms.com.
