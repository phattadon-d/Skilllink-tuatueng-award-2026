# Deploy SkillLink to Vercel

The [GitHub repository](https://github.com/phattadon-d/Skilllink-tuatueng-award-2026) uses Vite to build the React site and a Node.js Vercel Function to serve the Express API. The hosted app needs a PostgreSQL database and a private Vercel Blob store. Use Node.js 24 locally for the setup commands. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) · [Supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

## 1. Create the production database

1. In the Neon Console, create a PostgreSQL 18 project in Singapore.
2. Under **Settings → Postgres**, set the project's **History window** to **0** before collecting real ballots, as required by this project's voting setup. This disables instant restore and Time Travel.
3. From **Connect**, copy both URLs for the same production database and role. Use the **pooled** URL in Vercel. Use the **direct** URL for Prisma migrations and initial roster setup. Keep the SSL parameters supplied by Neon. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling) · [Neon History window](https://neon.com/docs/postgres/backup-restore/history-window)

From the repository root in PowerShell, apply the migrations. They create the default event with two rounds, **ผู้ชนะการแต่งกาย** and **ขวัญใจมหาชน**.

```powershell
$env:DIRECT_DATABASE_URL = Read-Host 'Paste the direct Neon production database URL'
npm ci
npm run db:setup
```

Confirm that Prisma lists the intended Neon database and reports success before continuing. Keep this terminal open for the initial roster import. [Prisma migrate deploy](https://www.prisma.io/docs/orm/v7/reference/prisma-cli-reference#migrate-deploy)

## 2. Import the GitHub project into Vercel

In Vercel, choose **Add New → Project**, import `phattadon-d/Skilllink-tuatueng-award-2026`, and use these settings. Choose a Pro team or another plan that covers company use. [Vercel Git deployment](https://vercel.com/docs/git) · [Vercel Function regions](https://vercel.com/docs/functions/configuring-functions/region) · [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | Repository root |
| Framework preset | Vite |
| Node.js version | 24.x |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Function region | Singapore (`sin1`), configured in [vercel.json](./vercel.json) |

Add these variables to **Production**. Set a new organizer password for the hosted app. Use the command below to generate a session secret. [Vercel environment variables](https://vercel.com/docs/environment-variables)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Pooled Neon production URL from step 1 |
| `SESSION_SECRET` | A random server-only secret of at least 32 bytes |
| `ORGANIZER_PASSWORD` | A new password of at least 4 characters |
| `BLOB_READ_WRITE_TOKEN` | Set by the production Blob connection in step 3 |

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep the variable names as shown so the credentials stay on the server. Use separate credentials, database, and Blob store for any Preview environment that needs working APIs. Click **Deploy** to create the project. Then in the project's **Environment Variables** settings, enable access to system environment variables. The server uses `VERCEL=1` for secure cookies and hosted photo storage. [Vercel environment variables](https://vercel.com/docs/environment-variables) · [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

## 3. Connect private photo storage

1. In Vercel **Storage**, create a **Blob** store with **Private** access.
2. Connect it to this project for **Production** and enable the option to add the read-write token as an environment variable. Confirm that `BLOB_READ_WRITE_TOKEN` appears in the project's environment settings.
3. Deploy or redeploy the production deployment after the variable is set. Open the project's stable production domain from **Domains**. [Vercel Blob setup](https://vercel.com/docs/vercel-blob/using-blob-sdk) · [Vercel deployments](https://vercel.com/docs/deployments) · [Vercel domains](https://vercel.com/docs/domains/working-with-domains)

## 4. Set up the first organizer and import employees

A fresh hosted database requires its own organizer account. Create a private JSON file outside the repository with at least two actual accounts, including one with role `organizer`. Use your own names and codes in place of the examples.

```json
[
  { "emp_code": "ADMIN", "first_name": "Organizer", "last_name": "Name", "role": "organizer" },
  { "emp_code": "001", "first_name": "Employee", "last_name": "Name", "role": "employee" }
]
```

In the same PowerShell window as step 1, run this command with your file path before opening either round.

```powershell
npm run db:roster -- 'C:/path/to/private-roster.json'
Remove-Item Env:DIRECT_DATABASE_URL
```

Open `/admin` on the production domain. Enter the organizer code from the JSON, confirm the name, and enter the production `ORGANIZER_PASSWORD`. In **พนักงาน → นำเข้าจาก Excel**, import the remaining roster. The workbook accepts `emp_code`, `first_name`, `last_name`, and optional `nickname`. Keep employee codes formatted as text to preserve leading zeros. Upload employee photos through the organizer page to populate the production Blob store.

For a dedicated controller account, run this in the Neon SQL Editor before opening voting to keep that account off the ballot. Use the organizer code from your roster.

```sql
UPDATE "user"
SET is_candidate = false
WHERE emp_code = 'ADMIN' AND role = 'organizer';
```

## 5. Verify production before sharing the QR

- Open `/` and `/scores` from a signed-out phone over cellular data. Both should open without a Vercel login. Use a production domain covered by **Standard Protection** if Preview deployments need to stay protected. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)
- Open `/api/scores/live` directly. It should return JSON with a `live` property. Before either round opens, expect `{"live":null}`. A Vercel 404 or HTML response points to API routing or deployment settings. A 500 calls for checking Function logs, database settings, and migration status. [Vercel Function logs](https://vercel.com/docs/logs/runtime)
- Sign in at `/admin`, check that the two default rounds appear, and test one photo upload. Rehearse voting and live scores on a separate environment or follow the [README rehearsal instructions](./README.md#ขึ้นระบบจริง) if you rehearse before the live event.
- Generate a new QR from the stable production HTTPS homepage, and scan it from a phone before sharing it.

```powershell
npm run qr -- 'https://YOUR-PRODUCTION-DOMAIN/'
```

The script saves `qr.png` in the repository root. Future pushes to `main` trigger production builds through the GitHub integration. If an update includes a database migration, run `npm run db:setup` against Neon with the direct URL before promoting that update. [Vercel Git deployment](https://vercel.com/docs/git)
