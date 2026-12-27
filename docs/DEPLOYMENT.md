# Deployment: Vercel and Neon

Tables are created on the first request. There is no migration or seed step.

1. On vercel.com choose **Add New > Project** and import `SciAditya03/deliverfde`. Keep all build settings.
2. Before deploying, add these environment variables:

   | Name | Value |
   |---|---|
   | `APP_SECRET` | 32 or more random characters |
   | `CRON_SECRET` | another random string |
   | `EVAL_HOOKS_ENABLED` | `true` |
   | `ANTHROPIC_API_KEY` | optional |

3. Open the project's **Storage** tab, create a **Neon** Postgres database and connect it to the project for Production. This adds `DATABASE_URL`. Choose a region close to the functions.
4. **Redeploy**, so that the app sees the database.
5. Open `/api/health`. It must show `"database":"postgres"` and `"eval_hooks":true`.
6. Open `/console` once and keep it open for about four minutes. The first import reads 41 pages at no more than 24 requests a minute.
7. Check it from outside:

```bash
npm run smoke -- https://your-app.vercel.app
```

8. Open the link in an incognito window. If Vercel asks for a login, you are using a deployment URL: use the production domain, or switch off Deployment Protection.

**Background work.** Vercel's free plan runs a cron once a day. For a tick every five minutes, set the repository secret `CRON_SECRET` in GitHub (Settings > Secrets and variables > Actions). For another address or a fork, edit `.github/workflows/tick.yml`. An open console also drives the background work.

**Elsewhere.** `npm run build` and `npm start` on any Node host with `DATABASE_URL`, `APP_SECRET` and `APP_URL`.
