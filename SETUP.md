# PlaceReady — Setup Guide

This guide installs PlaceReady on your own Ubuntu server, starting from the code in this repository. It covers:

| Part | Folder | What it is | Required? |
|---|---|---|---|
| Backend (API) | `backend/` | Node.js (Express + Prisma) API on PostgreSQL | Yes |
| Web console | `frontend/` | Static React site for TPO staff, faculty, management and super admin | Yes |
| Student web app | `mobile/` (built for web) | Students take coding/SQL tests in the browser at `/app` | Needed for coding tests |
| AI interview agent | `agent/` | Background worker that runs AI voice interviews (LiveKit) | Needed for AI interviews |
| Mobile app | `mobile/` | Android app for students | Optional (see section 13) |

Run every command as **root** (or prefix with `sudo`).

## 1. How it fits together

```
Browser / mobile app ──https──▶ nginx :443 ─┬─ /api/*  ──▶ PlaceReady backend :4100 ──▶ PostgreSQL
                                            ├─ /app/*  ──▶ PlaceReady backend :4100 (student web app)
                                            └─ /*      ──▶ /var/www/placeready/web (web console)

PlaceReady backend ──▶ SOU portal API (students, events, postings)
                   ──▶ CRM / ERP, ZeptoMail, onlinecompiler.io, OpenAI / Anthropic / Sarvam
AI agent (PM2) ──▶ PlaceReady backend (localhost) + LiveKit Cloud   (outbound only, no nginx entry)
```

Values used in this guide. Replace them with your own everywhere you see them:

| Placeholder | Meaning | Example |
|---|---|---|
| `<your-domain>` | The public hostname for PlaceReady | `placeready.example.ac.in` |
| `<sou-api-url>` | The SOU portal's API base URL | `https://placement.example.ac.in/api` |
| `/opt/placeready` | Where the code is cloned | Any folder works |
| `4100` | Backend port (localhost only, never opened in the firewall) | Any free port |

> PlaceReady uses its **own** PostgreSQL database. Never point it at the SOU portal's database.

---

## 2. Prerequisites

| # | What | Command / check |
|---|---|---|
| 1 | Ubuntu 22.04 or 24.04 server, at least 2 vCPU / 4 GB RAM | |
| 2 | DNS `A` record `<your-domain>` → server public IP | `dig +short <your-domain>` |
| 3 | Node.js **22 LTS** and npm | `node -v` → `v22.x` |
| 4 | PostgreSQL 14 or newer | `psql --version` |
| 5 | nginx and certbot | `apt-get install -y nginx certbot python3-certbot-nginx` |
| 6 | git | `apt-get install -y git` |
| 7 | PM2 (keeps the backend and agent running) | `npm install -g pm2` |
| 8 | Firewall: open HTTP/HTTPS only. Do **not** open 4100 | `ufw allow 'Nginx Full'` |
| 9 | **Flutter SDK 3.44 or newer** (Dart 3.12+) on any machine (server or a laptop). Only needed to build the student web app and the Android app | `flutter --version` |

Accounts and keys to collect before you start (each one is explained in section 5):

- SOU portal: its API URL and a service-account login (section 12 shows how to create it).
- CRM/ERP API key.
- ZeptoMail token (signup OTP emails).
- onlinecompiler.io API key (coding tests).
- For AI interviews: a LiveKit Cloud project, a Sarvam AI key, and an OpenAI and/or Anthropic key.
- Optional: a Firebase service-account JSON (mobile push notifications).

---

## 3. Get the code

```bash
git clone https://github.com/swaruppatilheptanesia/silver-oak-placeready.git /opt/placeready
cd /opt/placeready
```

(Or use **Code → Download ZIP** on GitHub and unzip it to `/opt/placeready`. Using git makes updates easier,
see section 15.)

---

## 4. PostgreSQL

| # | Step | Command |
|---|---|---|
| 1 | Generate a strong DB password and keep it | `openssl rand -hex 24` |
| 2 | Create the DB user | `sudo -u postgres psql -c "CREATE USER placeready WITH PASSWORD '<DB_PASSWORD>';"` |
| 3 | Create the database owned by that user | `sudo -u postgres psql -c "CREATE DATABASE placeready OWNER placeready;"` |
| 4 | Test the connection | `psql "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready" -c "select 1;"` |

---

## 5. Backend configuration (`backend/.env`)

```bash
cd /opt/placeready/backend
cp .env.example .env
chmod 600 .env
nano .env
```

`.env.example` lists every variable with comments. Set the values below; anything not listed can keep its
example value. **`.env` holds secrets: never commit it or share it.**

Generate random secrets with `openssl rand -hex 48` (JWT) or `openssl rand -hex 32` (the others).

### 5.1 Server, database, login

| Variable | Required | Production value |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | `4100` (must match nginx, section 11) |
| `DATABASE_URL` | Yes | `postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready` |
| `JWT_SECRET` | Yes | A new random string (`openssl rand -hex 48`). **Never keep the example value** |
| `JWT_EXPIRY`, `REFRESH_TOKEN_EXPIRY_DAYS` | No | Keep `15m` and `7` |
| `DEFAULT_TENANT_SLUG` | Yes | `silver-oak-university` (must match the SOU portal's tenant slug) |
| `LOG_LEVEL` | No | `info` |
| `CORS_ORIGIN` | Yes | `https://<your-domain>` exactly, no trailing slash. Without it every save in the web console fails with a CORS error |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` (15 minutes) |
| `RATE_LIMIT_MAX_REQUESTS` | Yes | `1000`. The example's `100` is too low for a web console plus the mobile app |

### 5.2 SOU portal link

PlaceReady reads students, events and postings from the SOU portal using a service account.

| Variable | Required | Production value |
|---|---|---|
| `SOU_API_BASE_URL` | Yes | `<sou-api-url>`, e.g. `https://placement.example.ac.in/api` |
| `SOU_SERVICE_EMAIL` | Yes | Email of a **TPO Admin** user on the SOU portal created for PlaceReady (section 12) |
| `SOU_SERVICE_PASSWORD` | Yes | That user's password. Use a strong one, **not** `Password@123` |
| `SOU_SERVICE_TENANT_SLUG` | Yes | `silver-oak-university` |
| `PR_SOU_WEBHOOK_SECRET` | Recommended | Random string (`openssl rand -hex 32`). The SOU backend sends the **same** value when it notifies PlaceReady about events (section 12). Empty = notifications off |

### 5.3 CRM / ERP and email

| Variable | Required | Production value |
|---|---|---|
| `CRM_API_KEY` | Yes | Your real CRM API key (student signup looks students up in the CRM) |
| `CRM_STUDENT_DETAIL_URL`, `CRM_INSTITUTE_LIST_URL`, `CRM_COURSE_LIST_URL`, `CRM_BRANCH_LIST_URL` | Yes | Your CRM endpoints. Keep the example values if they are already correct |
| `MAIL_ZEPTO_TOKEN` | Yes | The full ZeptoMail header value, starting `Zoho-enczapikey …`. **In production, student signup fails without it** (no OTP email can be sent) |
| `MAIL_ZEPTO_URL` | No | Keep `https://api.zeptomail.in/v1.1/email` |
| `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | Yes | A sender address verified in your ZeptoMail account, and its display name |
| `STUDENT_SIGNUP_OTP`, `STUDENT_SIGNUP_SESSION_TTL_MINUTES` | No | Keep as is. The fixed OTP is never used when `NODE_ENV=production` |

### 5.4 Coding tests (onlinecompiler.io)

| Variable | Required | Production value |
|---|---|---|
| `PR_CODE_RUNNER_KIND` | Yes | `onlinecompiler` (**change it**: the example says `piston`) |
| `PR_CODE_RUNNER_KEY` | Yes | API key from https://onlinecompiler.io |
| `PR_CODE_RUNNER_URL` | No | Leave **empty** (it then uses `https://api.onlinecompiler.io`). Remove the example's `http://127.0.0.1:2000` |
| `PR_CODE_RUNNER_BATCH` | No | Tests per request for your plan: Free `8`, Starter `20`, Pro `40` |
| `PR_CODE_RUNNER_COMPILERS`, `PR_CODE_RUNNER_TIMEOUT_MS`, `PR_CODE_RUN_PER_MIN`, `PR_CODE_GRADE_BUDGET_MS` | No | Keep the defaults |
| `PR_STUDENT_WEB_URL` | Yes | `https://<your-domain>/app` (the mobile app shows this link for coding tests) |

> The free onlinecompiler.io plan allows **30 requests per minute** for the whole account. If many students
> submit coding tests at the same moment, some submissions wait for manual review; staff can re-grade them
> from the console later. Use a paid plan for large batches.

### 5.5 AI interviews (skip if you won't use them)

| Variable | Required | Production value |
|---|---|---|
| `LIVEKIT_URL` | For AI | `wss://<project>.livekit.cloud` from your LiveKit Cloud project |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | For AI | From the same LiveKit project |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | For AI | At least the provider(s) your test types use for scoring |
| `SARVAM_API_KEY` | For AI | Sarvam AI key (dashboard.sarvam.ai). Same key as in `agent/.env` |
| `PR_AGENT_SHARED_SECRET` | For AI | Random string (`openssl rand -hex 32`). Put the **same** value in `agent/.env` |

### 5.6 Push notifications and storage (optional)

| Variable | Required | Production value |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_PATH` | No | Path to the Firebase service-account JSON, e.g. `/etc/placeready/firebase.json` (`chmod 600`). Empty = no mobile push (in-app notifications still work) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | No | Alternative to the path: the JSON content in one line. Set only one of the two |
| `PR_MEDIA_DIR` | Recommended | Folder for mock-interview videos, e.g. `/var/lib/placeready/pr-mock`. Default is `backend/uploads/pr-mock` |
| `PR_AI_DOCS_DIR` | Recommended | Folder for AI reference PDFs, e.g. `/var/lib/placeready/pr-ai-docs` |
| `PUPPETEER_EXECUTABLE_PATH` | No | Only if PDF reports can't use the bundled Chrome (section 6, step 3): path to an installed Chrome/Chromium |

Include `PR_MEDIA_DIR`, `PR_AI_DOCS_DIR` and `backend/uploads/` in your server backups.

---

## 6. Backend install and start

| # | Step | Command |
|---|---|---|
| 1 | Go to the backend | `cd /opt/placeready/backend` |
| 2 | Install dependencies (dev dependencies are needed for the build and Prisma) | `npm ci --include=dev` |
| 2a | Check Prisma. Both must show `5.22.x` | `npm ls prisma @prisma/client` |
| 3 | Install the system libraries Chrome needs for PDF reports. Repeat the check until it prints nothing | Install: `apt-get install -y libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2` (on Ubuntu 24.04 use `libasound2t64`). Check: `ldd ~/.cache/puppeteer/chrome/*/chrome-linux64/chrome \| grep 'not found'` |
| 4 | Generate the Prisma client | `npm run db:generate` |
| 5 | Create the database tables | `npm run migrate:deploy` |
| 6 | Create the default tenant, staff logins and standard test types (safe to re-run) | `npm run db:seed` |
| 7 | Build | `npm run build` |
| 8 | Start with PM2 | `pm2 start dist/server.js --name placeready-api --cwd /opt/placeready/backend --kill-timeout 15000` |
| 9 | Check health | `curl -s http://localhost:4100/health` → `{"status":"ok",...}` |
| 10 | Check the logs | `pm2 logs placeready-api --lines 50` |

With `NODE_ENV=production` the seed creates **no demo data**: only the tenant, five staff logins and the seven
standard test types (Aptitude, Technical, English Proficiency, Psychometric, Group Discussion, AI HR
Interview, AI Communication).

> ⚠ **The seeded staff logins all use the password `Password@123`.** Log in with each one and change the
> password straight away:
>
> | Role | Email |
> |---|---|
> | Super Admin | `superadmin@silveroak.ac.in` |
> | TPO Admin | `tpoadmin@silveroak.ac.in` |
> | TPO Employee | `tpoemployee@silveroak.ac.in` |
> | Faculty Coordinator | `faculty@silveroak.ac.in` |
> | Management | `management@silveroak.ac.in` |

> Never run `npm run migrate` (`prisma migrate dev`) on the server. It can reset the database. Only use
> `npm run migrate:deploy`.

---

## 7. Web console (frontend)

The console calls the API on the same domain (`/api`), so it needs no domain name in its settings.

| # | Step | Command |
|---|---|---|
| 1 | Go to the frontend | `cd /opt/placeready/frontend` |
| 2 | Create the production settings (block below) | `nano .env.production` |
| 3 | Install dependencies | `npm ci --include=dev` |
| 4 | Build (output in `dist/`) | `npm run build` |
| 5 | Publish to the web root | `mkdir -p /var/www/placeready/web && rsync -a --delete dist/ /var/www/placeready/web/` |

`/opt/placeready/frontend/.env.production`:

```dotenv
VITE_API_BASE_URL=/api
VITE_PR_API_BASE_URL=/api
VITE_TENANT_SLUG=silver-oak-university
```

> These values are built into the site. If you change them, run steps 4 and 5 again.

---

## 8. Student web app (`/app`, for coding tests)

Coding and SQL tests run only in the browser version of the student app. You build it once with Flutter and
the backend serves it.

**Build it** (any machine with Flutter; replace `<your-domain>`):

```bash
cd /opt/placeready/mobile          # or your local copy of the repo
flutter pub get
flutter build web --release --base-href /app/ --no-web-resources-cdn \
  --dart-define=API_BASE_URL=https://<your-domain>/api \
  --dart-define=PR_BASE_URL=https://<your-domain>/api
```

**Install it** on the server:

| # | Step | Command |
|---|---|---|
| 1 | Copy the build into the backend. If you built on the server: | `rm -rf /opt/placeready/backend/public/app && mkdir -p /opt/placeready/backend/public && cp -R /opt/placeready/mobile/build/web /opt/placeready/backend/public/app` |
| 1a | If you built on another machine: | `rsync -a --delete mobile/build/web/ root@<server>:/opt/placeready/backend/public/app/` |
| 2 | Restart the backend. It only looks for this folder at startup, so the first copy needs a restart | `pm2 restart placeready-api` |
| 3 | Check it (after nginx, section 11) | `curl -sI https://<your-domain>/app/` → `200` with a `content-security-policy` header |

- The `--dart-define` values are built into the app. Without them it calls `localhost` and nothing works.
- `--no-web-resources-cdn` is required. The `/app` security policy only allows files from your own server, so
  Flutter must not load its engine from Google's CDN.
- `backend/public/app/` is not part of the repository. After a `git pull` it stays in place, but rebuild and
  re-copy it whenever `mobile/` changes.

---

## 9. AI interview agent (optional)

Needed only for AI voice interviews. It makes outbound connections only (to LiveKit Cloud and to the backend on
localhost), so it needs no nginx entry or open port.

| # | Step | Command |
|---|---|---|
| 1 | Go to the agent | `cd /opt/placeready/agent` |
| 2 | Create its settings (table below) | `cp .env.example .env && chmod 600 .env && nano .env` |
| 3 | Install dependencies (`tsx` runs the agent, so keep dev dependencies) | `npm ci --include=dev` |
| 4 | Start with PM2 | `pm2 start "node --import tsx src/main.ts start" --name placeready-agent --cwd /opt/placeready/agent --kill-timeout 30000` |
| 5 | Check the logs: it should register with LiveKit | `pm2 logs placeready-agent --lines 50` |

`agent/.env`:

| Variable | Required | Value |
|---|---|---|
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Yes | The **same** LiveKit project as the backend |
| `SARVAM_API_KEY` | Yes | Same key as the backend. Sarvam is the default voice (Indian-accent English, Hindi, Gujarati and more) |
| `PR_VOICE_PROVIDER` | No | `sarvam` (default) or `deepgram` (English only, needs `DEEPGRAM_API_KEY`) |
| `SARVAM_TTS_SPEAKER`, `SARVAM_TTS_MODEL` | No | Keep `shubh` and `bulbul:v3` |
| `DEEPGRAM_API_KEY` | No | Only with `PR_VOICE_PROVIDER=deepgram` |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Yes | Same keys as the backend |
| `PR_BACKEND_URL` | Yes | `http://localhost:4100/api` |
| `PR_AGENT_SHARED_SECRET` | Yes | **Same** value as the backend's `PR_AGENT_SHARED_SECRET` |

---

## 10. Start everything on reboot

| # | Step | Command |
|---|---|---|
| 1 | Save the running PM2 processes | `pm2 save` |
| 2 | Generate the boot script, then **run the command it prints** | `pm2 startup` |
| 3 | Rotate PM2 logs so they don't fill the disk | `pm2 install pm2-logrotate` |
| 4 | Check | `pm2 status` → `placeready-api` (and `placeready-agent`) `online` |

Run `pm2 save` again whenever you add or remove a process.

---

## 11. nginx and HTTPS

Create `/etc/nginx/sites-available/<your-domain>`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name <your-domain>;

    # A whole mock interview is uploaded as one video of up to 600 MB (single answers up to 200 MB,
    # AI reference PDFs up to 20 MB)
    client_max_body_size 610m;

    root /var/www/placeready/web;
    index index.html;

    # Backend API. No trailing slash on proxy_pass, so /api is passed through unchanged.
    location /api/ {
        proxy_pass http://localhost:4100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_request_buffering off;
        # AI scoring and CV parsing can be slow, and a 600 MB upload on a slow link takes minutes
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }

    # Student web app (coding tests). The backend serves it with its own security headers.
    location = /app { return 301 /app/; }
    location /app/ {
        proxy_pass http://localhost:4100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
    }

    # Web console assets have hashed names: cache them for a long time
    location /assets/ {
        try_files $uri =404;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Web console: unknown paths fall back to index.html. Never cache index.html.
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
```

| # | Step | Command |
|---|---|---|
| 1 | Enable the site | `ln -s /etc/nginx/sites-available/<your-domain> /etc/nginx/sites-enabled/` |
| 2 | Test and reload | `nginx -t && systemctl reload nginx` |
| 3 | Get the certificate; choose **redirect HTTP → HTTPS** if asked | `certbot --nginx -d <your-domain>` |
| 4 | Test and reload again | `nginx -t && systemctl reload nginx` |
| 5 | Confirm automatic renewal | `certbot renew --dry-run` |

If you later edit this file, make the change inside the `listen 443` block that certbot created.

---

## 12. Connect the SOU portal

PlaceReady and the SOU portal have separate databases and logins. They are linked in two directions.

**PlaceReady → SOU (required).** On the SOU portal, log in as Super Admin and create a user for PlaceReady:

| Field | Value |
|---|---|
| Role | **TPO Admin** (the only role that can read events, postings and student details) |
| Email | e.g. `placeready-service@<your-institute-domain>` (staff emails must use an allowed institute domain) |
| Password | A strong password |

Put that email and password in PlaceReady's `backend/.env` as `SOU_SERVICE_EMAIL` / `SOU_SERVICE_PASSWORD`, then
`pm2 restart placeready-api`.

**SOU → PlaceReady (recommended).** The SOU portal notifies PlaceReady when a campus drive is published or
students are assigned. In the **SOU backend's** `.env`:

```dotenv
PLACEREADY_WEBHOOK_URL=https://<your-domain>/api/pr/integrations/sou/events
PLACEREADY_WEBHOOK_SECRET=<same value as PlaceReady's PR_SOU_WEBHOOK_SECRET>
```

Then restart the SOU backend.

---

## 13. Android app (optional)

Build on a machine with Flutter and the Android SDK:

```bash
cd mobile
flutter pub get
flutter build apk --release --split-per-abi --target-platform android-arm64 \
  --dart-define=API_BASE_URL=https://<your-domain>/api \
  --dart-define=PR_BASE_URL=https://<your-domain>/api
# Output: build/app/outputs/flutter-apk/app-arm64-v8a-release.apk (works on almost every phone since ~2017)
```

- Both addresses are your **PlaceReady** domain. The app never calls the SOU portal directly.
- To support very old 32-bit phones too, drop `--split-per-abi --target-platform android-arm64` (the APK is then
  about three times larger).
- The release build is signed with Flutter's debug key: fine for installing directly on phones, but **not** for
  the Play Store. For the Play Store, create your own signing key
  (https://docs.flutter.dev/deployment/android#sign-the-app) and build with `flutter build appbundle`.
- Push notifications need `mobile/android/app/google-services.json` from **your** Firebase project, plus the
  matching service account in the backend (`FIREBASE_SERVICE_ACCOUNT_PATH`).

---

## 14. Verify the installation

| # | Check | Expected |
|---|---|---|
| 1 | `curl -s http://localhost:4100/health` | `{"status":"ok",...}` |
| 2 | `pm2 status` | `placeready-api` (and `placeready-agent`) `online` |
| 3 | `curl -sI https://<your-domain>/` | `200`, valid certificate |
| 4 | `curl -s https://<your-domain>/api/pr/config` | `401` JSON ("authentication required"): nginx reaches the backend |
| 5 | Open `https://<your-domain>/login`, then refresh the page | The login page loads both times |
| 6 | Log in as `superadmin@silveroak.ac.in` / `Password@123`, then change the password | Dashboard loads, no CORS errors in the browser's DevTools console |
| 7 | Logged in, open `https://<your-domain>/api/pr/code-languages` | Each language shows `available: true` |
| 8 | Open a drive in the console | Students and events from the SOU portal appear (proves the SOU service account works) |
| 9 | Open `https://<your-domain>/app/`, log in as a student, run code in a coding question | Output appears, no errors in DevTools |
| 10 | Download a PDF report from the console | The PDF downloads |
| 11 | Start an AI interview as a student (if the agent is set up) | The interviewer speaks; `pm2 logs placeready-agent` shows the session |
| 12 | `sudo reboot`, then repeat checks 1 and 2 | Everything comes back by itself |

---

## 15. Updating to a new version

Back up first, then update only the parts that changed (when unsure, do all of them).

| # | Step | Command |
|---|---|---|
| 1 | Back up the database | `pg_dump -Fc "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready" > /root/placeready_$(date +%Y%m%d_%H%M).dump` |
| 2 | Note the current version (for rollback) | `cd /opt/placeready && git rev-parse --short HEAD` |
| 3 | Get the new code | `git pull --ff-only` |
| 4 | Check for new settings: add any new variable to your `.env` | `git diff <old-version> HEAD -- '*/.env.example'` |
| 5 | Backend | `cd backend && npm ci --include=dev && npm run db:generate && npm run migrate:deploy && npm run build && pm2 restart placeready-api` |
| 6 | Web console | `cd ../frontend && npm ci --include=dev && npm run build && rsync -a --delete dist/ /var/www/placeready/web/` |
| 7 | Agent | `cd ../agent && npm ci --include=dev && pm2 restart placeready-agent` |
| 8 | Student web app, if `mobile/` changed | Rebuild and copy it (section 8), then `pm2 restart placeready-api` |
| 9 | Verify | Section 14, checks 1–6 |

**Rolling back:** `git checkout <old-version>`, then repeat steps 5–7. Database changes are forward-only: restore
the step-1 backup (`pg_restore --clean --if-exists -d "<DATABASE_URL>" <file>.dump`) **only** if the new
database changes actually break the old version, because it overwrites all data since the backup.

---

## 16. Everyday commands

| Task | Command |
|---|---|
| Status | `pm2 status` |
| Live logs | `pm2 logs placeready-api` / `pm2 logs placeready-agent` |
| Restart | `pm2 restart placeready-api` / `pm2 restart placeready-agent` |
| Reload `.env` changes | `pm2 restart placeready-api` (settings are read only at startup) |
| nginx logs | `tail -f /var/log/nginx/access.log /var/log/nginx/error.log` |
| Database shell | `psql "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready"` |
| Certificate status | `certbot certificates` |

---

## 17. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `502 Bad Gateway` on `/api/*` | The backend is down or not on the nginx port. Check `pm2 logs placeready-api` and `PORT` in `backend/.env` |
| Backend exits with `Missing required environment variables` | `DATABASE_URL` or `JWT_SECRET` is not set in `backend/.env` |
| Saving anything in the console fails with a CORS error | `CORS_ORIGIN` must be exactly `https://<your-domain>` (no trailing slash). Then `pm2 restart placeready-api` |
| Many `429 Too Many Requests` | Raise `RATE_LIMIT_MAX_REQUESTS` |
| `413 Request Entity Too Large` on upload | `client_max_body_size 610m` is missing from the `listen 443` block in nginx (mock-interview videos are up to 600 MB) |
| Refreshing a page such as `/drives` gives `404` | `try_files $uri $uri/ /index.html;` is missing from `location /` |
| The console calls `localhost:4100` | `frontend/.env.production` is missing or wrong. Rebuild and re-publish (section 7) |
| Drives show no students/events, or SOU errors in the logs | Check `SOU_API_BASE_URL`, and that the `SOU_SERVICE_*` user exists on SOU, is active, and is a **TPO Admin** |
| Student signup fails at the OTP step | `MAIL_ZEPTO_TOKEN` is missing or wrong, or `MAIL_FROM_ADDRESS` isn't verified in ZeptoMail |
| Coding questions can't run / `available: false` | `PR_CODE_RUNNER_KIND` must be `onlinecompiler` with a valid `PR_CODE_RUNNER_KEY`, and `PR_CODE_RUNNER_URL` empty. Restart the backend |
| Coding answers go to "review pending" during a busy test | The onlinecompiler.io rate limit was reached. Staff can re-grade later from the console; consider a paid plan |
| `/app/` shows the web console instead of the student app | The `/app/` location is missing from the `listen 443` block in nginx |
| `/app/` returns `404` | `backend/public/app/` didn't exist when the backend started. Copy the build (section 8), then `pm2 restart placeready-api` |
| `/app/` is a blank page, with security-policy errors in DevTools | The web app was built without `--no-web-resources-cdn`. Rebuild (section 8) |
| PDF reports fail with `Failed to launch the browser process` | Missing Chrome libraries (section 6, step 3), or set `PUPPETEER_EXECUTABLE_PATH` to an installed Chrome |
| AI interviews never start or never get a score | The agent isn't running (`pm2 status`), or `PR_AGENT_SHARED_SECRET` differs between backend and agent, or LiveKit keys differ |
| Agent fails with `Cannot find package 'tsx'` | Run `npm ci --include=dev` in `agent/` and start it with `--cwd /opt/placeready/agent` |
| `npx prisma …` fails with `No command registered for 'generate'` | Run `npm ci --include=dev` in `backend/` first, then use `npm run db:generate` / `npm run migrate:deploy` |
| `prisma migrate deploy` fails with a permissions error | The DB user must own the database: `ALTER DATABASE placeready OWNER TO placeready;` |
| Nothing runs after a reboot | Run `pm2 startup`, run the command it prints, then `pm2 save` |
