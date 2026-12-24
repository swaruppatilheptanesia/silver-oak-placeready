# PlaceReady — Server Deployment

Deploys the **backend** (Express + Prisma + PostgreSQL), the **web console** (Vite/React static build), the
**student web app** (Flutter web, served by the backend), the **code runner** (Piston in Docker), and optionally
the **AI interview agent** (LiveKit worker) to an Ubuntu server behind nginx, with HTTPS from certbot. All
commands run as **root**.

| Item | Value |
|---|---|
| Domain | `https://placeready.heptanesia.com` |
| Backend port (localhost only) | `9709` |
| App checkout (this repo) | `/mnt/disks/mounts/nodeapps/placeready` |
| Web console | Static files served by nginx from `/var/www/placeready/web` |
| API path | `/api/*` → `http://localhost:9709/api/*` (no prefix stripping, the backend routes already start with `/api`) |
| Student web app | `/app/*` → `http://localhost:9709/app/*`, files in `backend/public/app/` |
| Code runner | Docker container `placeready-piston`, `127.0.0.1:2000` only |
| Services (systemd) | `placeready-api.service`, `placeready-agent.service` (optional) |
| Database | PostgreSQL database `placeready`, user `placeready` |

```
Browser ──https──▶ nginx :443 ─┬─ /api/*  ──▶ node backend :9709 ──▶ PostgreSQL
                               ├─ /app/*  ──▶ node backend :9709 (student web app)
                               └─ /*      ──▶ /var/www/placeready/web (SPA, index.html fallback)
node backend ──▶ Piston (Docker) 127.0.0.1:2000
Mobile app ──https──▶ same /api/*
Agent worker (systemd) ──▶ http://localhost:9709/api/pr/agent/*  +  LiveKit Cloud (outbound only)
```

> Node, npm, PostgreSQL, nginx and certbot are assumed to be installed already. Docker is installed in **1.8**.
> For convenience: `export APP=/mnt/disks/mounts/nodeapps/placeready`. The commands below use `$APP`.

---

## 1. First-time deployment

### 1.1 Server prerequisites

| # | Step | Command / action |
|---|---|---|
| 1 | Point DNS: create an `A` record `placeready.heptanesia.com` → server public IP | DNS provider. Check with `dig +short placeready.heptanesia.com` |
| 2 | Open firewall for HTTP/HTTPS (only if ufw is used). Do **not** open 9709 | `ufw allow 'Nginx Full'` |
| 3 | Confirm the Node path used in the systemd units (`/root/.nvm/versions/node/v26.15.1/bin` in this doc). If it differs, use your path in both units | `which node` / `ls /root/.nvm/versions/node/` |
| 4 | Give the server read access to GitHub (private repo): add root's SSH public key as a **Deploy key** on `swaruppatilheptanesia/silver-oak-placeready` | `ssh-keygen -t ed25519 -C placeready-deploy` → `cat /root/.ssh/id_ed25519.pub` → GitHub → Settings → Deploy keys |
| 5 | Clone the repo | `git clone git@github.com:swaruppatilheptanesia/silver-oak-placeready.git /mnt/disks/mounts/nodeapps/placeready` |
| 6 | Create the web root | `mkdir -p /var/www/placeready/web` |

### 1.2 PostgreSQL

| # | Step | Command |
|---|---|---|
| 1 | Generate a strong DB password and keep it | `openssl rand -hex 24` |
| 2 | Create the DB user | `sudo -u postgres psql -c "CREATE USER placeready WITH PASSWORD '<DB_PASSWORD>';"` |
| 3 | Create the database owned by that user | `sudo -u postgres psql -c "CREATE DATABASE placeready OWNER placeready;"` |
| 4 | Test the connection | `psql "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready" -c "select 1;"` |

> Use a **separate** database. Do not point this at the SOU database.

### 1.3 Backend

| # | Step | Command |
|---|---|---|
| 1 | Go to the backend | `cd $APP/backend` |
| 2 | Create `.env` from the template and edit it (see **1.3.1**) | `cp .env.example .env && nano .env && chmod 600 .env` |
| 3 | Install dependencies (dev deps included, since `tsc` and `prisma` are needed) | `npm ci --include=dev` |
| 3a | Verify the project's Prisma is installed. Do not continue unless both show `5.22.0` | `npm ls prisma @prisma/client` |
| 3b | Install Chrome's system libraries (PDF reports use the Chrome that `npm ci` downloads). Repeat the check until it prints nothing | Check: `ldd /root/.cache/puppeteer/chrome/*/chrome-linux64/chrome \| grep 'not found'`. Install: `apt-get install -y libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2` |
| 4 | Generate the Prisma client | `npm run db:generate` |
| 5 | Apply the database migrations | `npm run migrate:deploy` |
| 6 | Seed the default tenant, staff logins and standard test types (idempotent, run **once**) | `npm run db:seed` |
| 7 | Build TypeScript → `dist/` | `npm run build` |
| 8 | Create the systemd unit (see **1.3.2**) | `nano /etc/systemd/system/placeready-api.service` |
| 9 | Load, enable at boot, and start | `systemctl daemon-reload && systemctl enable --now placeready-api` |
| 10 | Check it is running | `systemctl status placeready-api` |
| 11 | Check health | `curl -s http://localhost:9709/health` → `{"status":"ok",...}` |
| 12 | Check the logs | `journalctl -u placeready-api -n 50 --no-pager` |

> **The seed creates staff accounts with the password `Password@123`**
> (`superadmin@silveroak.ac.in`, `tpoadmin@silveroak.ac.in`, …). Change these passwords right after the
> first login.

#### 1.3.1 Production values for `backend/.env`

Only the values that differ from `.env.example` are listed. Keep the rest as they are.

```dotenv
NODE_ENV=production
PORT=9709

DATABASE_URL=postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready

# Generate with: openssl rand -hex 48
JWT_SECRET=<long-random-string>

LOG_LEVEL=info

# REQUIRED: browsers send an Origin header on same-origin POST/PUT/DELETE too.
# Without this, every write from the web console fails with a CORS error.
CORS_ORIGIN=https://placeready.heptanesia.com

# Real secrets (never commit)
SOU_API_BASE_URL=<prod SOU api url>
SOU_SERVICE_EMAIL=<service account email>
SOU_SERVICE_PASSWORD=<service account password>
CRM_API_KEY=<real CRM key>
MAIL_ZEPTO_TOKEN=Zoho-enczapikey <token>

# Requests per IP per 15 min. 100 is tight for an SPA plus mobile app, so raise it if users see 429s.
RATE_LIMIT_MAX_REQUESTS=1000

# AI interviews
LIVEKIT_URL=wss://<project>.livekit.cloud
LIVEKIT_API_KEY=<key>
LIVEKIT_API_SECRET=<secret>
OPENAI_API_KEY=<key>
ANTHROPIC_API_KEY=<key>
# Generate with: openssl rand -hex 32. Use the SAME value in agent/.env
PR_AGENT_SHARED_SECRET=<shared-secret>
# Only needed if a test type uses the Sarvam LLM. Same key as agent/.env
SARVAM_API_KEY=<key>

# Coding tests (see 1.8)
PR_CODE_RUNNER_KIND=piston
PR_CODE_RUNNER_URL=http://127.0.0.1:2000

# Student web app (see 1.9). The example file has a localhost value, so this must be changed
PR_STUDENT_WEB_URL=https://placeready.heptanesia.com/app

# Generate with: openssl rand -hex 32. Set the SAME value as PLACEREADY_WEBHOOK_SECRET in the SOU backend.
# Empty = SOU event webhook disabled
PR_SOU_WEBHOOK_SECRET=<shared-secret>

# Mobile push. Keep the file outside git and chmod 600. Empty = push disabled (in-app notifications still work)
FIREBASE_SERVICE_ACCOUNT_PATH=/root/secrets/placeready-firebase-service-account.json
```

Uploaded media and AI reference PDFs are stored in `$APP/backend/uploads/` by default. That folder is
gitignored, so it survives `git pull`. Include it in your backups. To keep uploads elsewhere, set
`PR_MEDIA_DIR` and `PR_AI_DOCS_DIR` to absolute paths.

#### 1.3.2 `/etc/systemd/system/placeready-api.service`

Based on the existing Kaiwa unit on this server (nvm Node in `/root/.nvm`). Check the Node version folder
first with `which node` (or `ls /root/.nvm/versions/node/`) and replace `v26.15.1` if it differs.

> **Node 26:** the project was first run on Node 22. Before you enable the unit, start the backend once by hand
> (`node dist/server.js`, then `curl -s http://localhost:9709/health`), and start the agent the same way (**1.7**).
> If Prisma, Puppeteer or the LiveKit / onnxruntime native modules fail, install Node 22 next to it
> (`nvm install 22`) and point both units at that folder.

```ini
[Unit]
Description=PlaceReady API (Express + Prisma, port 9709)
After=network-online.target postgresql.service
Wants=network-online.target postgresql.service
# Code lives on a mounted disk: wait for the mount before starting
RequiresMountsFor=/mnt/disks/mounts/nodeapps/placeready
# Stop retrying after 10 failed starts in 5 minutes (prevents a tight crash loop)
StartLimitIntervalSec=300
StartLimitBurst=10

[Service]
Type=simple
User=root
Group=root
WorkingDirectory=/mnt/disks/mounts/nodeapps/placeready/backend
# No EnvironmentFile: the app loads backend/.env itself (dotenv). Variables set here take precedence
# over .env, so NODE_ENV is always production.
Environment="NODE_ENV=production"
Environment="PATH=/root/.nvm/versions/node/v26.15.1/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Compiled build (npm run build). Direct path to nvm-installed Node.js
ExecStart=/root/.nvm/versions/node/v26.15.1/bin/node dist/server.js

Restart=on-failure
RestartSec=5

# Graceful shutdown: the app handles SIGTERM, closes HTTP + DB, and forces exit after 10 s
KillSignal=SIGTERM
TimeoutStopSec=20

# Journald logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=placeready-api

# Security hardening (compatible with nvm in /root)
NoNewPrivileges=true
PrivateTmp=true
# ProtectHome=true is left out on purpose: it would block /root/.nvm/
# /usr, /boot and /etc become read-only. /mnt (uploads) stays writable.
ProtectSystem=full
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictRealtime=true
RestrictNamespaces=true
LockPersonality=true

# Increase file descriptors
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

### 1.4 Web console (frontend)

| # | Step | Command |
|---|---|---|
| 1 | Go to the frontend | `cd $APP/frontend` |
| 2 | Create the production env file (relative `/api`, so it uses the same origin as the console) | see the block below |
| 3 | Install dependencies | `npm ci --include=dev` |
| 4 | Build | `npm run build` (output in `dist/`) |
| 5 | Publish to the nginx web root | `rsync -a --delete dist/ /var/www/placeready/web/` |

`$APP/frontend/.env.production` (gitignored, so create it on the server):

```dotenv
VITE_API_BASE_URL=/api
VITE_PR_API_BASE_URL=/api
VITE_TENANT_SLUG=silver-oak-university
```

> `VITE_*` values are compiled into the bundle at build time. If you change them, rebuild and re-publish.
> The build is copied to `/var/www` so nginx (running as `www-data`) can read it without needing access
> to the `/mnt/disks/...` path.

### 1.5 nginx (HTTP first, then certbot adds HTTPS)

| # | Step | Command |
|---|---|---|
| 1 | Create the site file with the config below | `nano /etc/nginx/sites-available/placeready.heptanesia.com` |
| 2 | Enable it | `ln -s /etc/nginx/sites-available/placeready.heptanesia.com /etc/nginx/sites-enabled/` |
| 3 | Test and reload | `nginx -t && systemctl reload nginx` |
| 4 | Smoke test over HTTP | `curl -sI http://placeready.heptanesia.com/` → `200` |

`/etc/nginx/sites-available/placeready.heptanesia.com`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name placeready.heptanesia.com;

    # The whole mock interview is uploaded as one video of up to 600 MB (single answer clips up to 200 MB),
    # AI reference PDFs up to 20 MB
    client_max_body_size 610m;

    root /var/www/placeready/web;
    index index.html;

    # Backend API. No trailing slash on proxy_pass, so the /api prefix is passed through unchanged.
    location /api/ {
        proxy_pass http://localhost:9709;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        # Stream large uploads (mock-interview videos) to the backend instead of buffering them to disk first
        proxy_request_buffering off;
        # AI scoring / CV parsing can be slow, and a 600 MB video upload on a slow link takes minutes
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }

    # Student web app (Flutter build, coding tests). The backend serves it and sets its own CSP.
    location = /app { return 301 /app/; }
    location /app/ {
        proxy_pass http://localhost:9709;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
    }

    # Hashed Vite assets: cache for a long time
    location /assets/ {
        try_files $uri =404;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # SPA: unknown paths fall back to index.html (react-router). Never cache index.html.
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
```

### 1.6 HTTPS with certbot

| # | Step | Command |
|---|---|---|
| 1 | Issue the certificate and let certbot edit the site (choose **redirect HTTP → HTTPS** if asked) | `certbot --nginx -d placeready.heptanesia.com` |
| 2 | Test and reload nginx | `nginx -t && systemctl reload nginx` |
| 3 | Confirm auto-renewal works | `certbot renew --dry-run` |

certbot adds the `listen 443 ssl` / `ssl_certificate …` lines and an HTTP → HTTPS redirect block. The
result looks like your existing `reksauaetest` site.

### 1.7 AI interview agent (optional, needed only for AI voice interviews)

The agent makes only outbound connections (to LiveKit Cloud and the local backend), so it needs no nginx
entry.

| # | Step | Command |
|---|---|---|
| 1 | Go to the agent | `cd $APP/agent` |
| 2 | Create `.env` (see below) | `cp .env.example .env && nano .env && chmod 600 .env` |
| 3 | Install dependencies (`tsx` is used at runtime, so keep dev deps) | `npm ci --include=dev` |
| 4 | Create the systemd unit (see below) | `nano /etc/systemd/system/placeready-agent.service` |
| 5 | Load, enable at boot, and start | `systemctl daemon-reload && systemctl enable --now placeready-agent` |
| 6 | Check the logs: it should register with LiveKit | `journalctl -u placeready-agent -n 50 --no-pager` |

`$APP/agent/.env`:

```dotenv
LIVEKIT_URL=wss://<project>.livekit.cloud      # same project as backend
LIVEKIT_API_KEY=<key>
LIVEKIT_API_SECRET=<secret>
# Sarvam is the default voice provider (PR_VOICE_PROVIDER=sarvam), so this key is required
SARVAM_API_KEY=<key>
# Only needed with PR_VOICE_PROVIDER=deepgram
DEEPGRAM_API_KEY=
OPENAI_API_KEY=<key>
ANTHROPIC_API_KEY=<key>
PR_BACKEND_URL=http://localhost:9709/api
PR_AGENT_SHARED_SECRET=<same value as backend PR_AGENT_SHARED_SECRET>
```

`/etc/systemd/system/placeready-agent.service`:

```ini
[Unit]
Description=PlaceReady AI interview agent (LiveKit worker)
After=network-online.target placeready-api.service
Wants=network-online.target placeready-api.service
RequiresMountsFor=/mnt/disks/mounts/nodeapps/placeready
StartLimitIntervalSec=300
StartLimitBurst=10

[Service]
Type=simple
User=root
Group=root
# agent/ (not the repo root) so `--import tsx` resolves: tsx lives in agent/node_modules
WorkingDirectory=/mnt/disks/mounts/nodeapps/placeready/agent
# No EnvironmentFile: the agent loads agent/.env itself (dotenv)
Environment="NODE_ENV=production"
Environment="PATH=/root/.nvm/versions/node/v26.15.1/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Same as `npm start` (tsx src/main.ts start), without npm as a wrapper process
ExecStart=/root/.nvm/versions/node/v26.15.1/bin/node --import tsx src/main.ts start

Restart=on-failure
RestartSec=5

# The worker spawns child job processes. Stop them all and give in-progress interviews time to drain.
KillMode=mixed
KillSignal=SIGTERM
TimeoutStopSec=30

StandardOutput=journal
StandardError=journal
SyslogIdentifier=placeready-agent

NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictRealtime=true
RestrictNamespaces=true
LockPersonality=true

LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

### 1.8 Code runner: Docker and Piston (needed for coding tests)

Piston runs students' coding and SQL answers. Without it, coding questions can't run and fall to manual review.

**Check the server first**

| # | Check | Command | Expected |
|---|---|---|---|
| 1 | cgroup v2 | `stat -fc %T /sys/fs/cgroup` | `cgroup2fs` |
| 2 | CPU architecture (the Piston image is amd64 only) | `dpkg --print-architecture` | `amd64` |
| 3 | Free disk on the disk that will hold `/var/lib/docker` | `df -h /var` | At least 10 GB free (runtime downloads alone are about 1.4 GB compressed) |
| 4 | Docker's default subnet doesn't clash with your network | `ip route` | Nothing already using `172.17.0.0/16` |
| 5 | Memory | `free -h` | At least 4 GB `available` (see the note on memory below) |
| 6 | `python3` is installed (the runtime install script uses it) | `python3 --version` | A version number |

**Install Docker** (official apt repository, skip if `docker compose version` already works)

```bash
apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
systemctl enable --now docker
docker compose version
docker run --rm hello-world
```

> If the root disk is short on space, put Docker's data on the mounted disk **before the first image pull**:
> create `/etc/docker/daemon.json` with `{"data-root": "/mnt/disks/mounts/docker"}`, then run
> `systemctl restart docker`.

**Start Piston and install the runtimes**

| # | Step | Command |
|---|---|---|
| 1 | Go to the backend | `cd $APP/backend` |
| 2 | Start the container (it restarts by itself after a reboot) | `npm run piston:up` |
| 3 | Install the languages (idempotent, can take several minutes) | `npm run piston:install` |
| 4 | Confirm it is bound to localhost only | `docker ps --filter name=placeready-piston` → `127.0.0.1:2000->2000/tcp` |
| 5 | Confirm the memory cap | `docker stats --no-stream placeready-piston` → `MEM USAGE / LIMIT` shows `3GiB` |
| 6 | Test Java with the same memory limit real questions use (below) | Output contains `"stdout":"42\n"` |
| 7 | Set `PR_CODE_RUNNER_KIND` and `PR_CODE_RUNNER_URL` in `backend/.env`, then restart | `systemctl restart placeready-api` |
| 8 | Check every language from the backend (logged in as staff) | `GET /api/pr/code-languages` → each one shows `available: true` |

```bash
curl -s http://127.0.0.1:2000/api/v2/execute -H 'Content-Type: application/json' -d '{
  "language":"java","version":"15.0.2",
  "files":[{"name":"Main.java","content":"public class Main{public static void main(String[] a){System.out.println(42);}}"}],
  "run_memory_limit":268435456}'
```

> **Never publish port 2000.** Piston has no authentication and the container is privileged. Docker's
> published ports bypass ufw, so the `127.0.0.1` binding in `docker-compose.yml` is the protection. Keep it.

**Memory.** The container is capped at 3 GB. It runs at most 8 jobs at once, and each question's run limit
defaults to 256 MB (maximum 512 MB). To change the cap, run `PISTON_MEM_LIMIT=4g npm run piston:up`, or set it
in `infra/piston/.env`. During the first real test, watch `docker stats` and `vmstat 1`: steady non-zero `si`
and `so` columns mean the server is short of memory. If that happens, lower `PISTON_MAX_CONCURRENT_JOBS` in
`docker-compose.yml`.

### 1.9 Student web app (`/app`)

Students take coding tests in this Flutter web build. The backend serves it from `backend/public/app/`. That
folder is gitignored, so `git pull` doesn't update it: build on a machine with Flutter and copy the result.

Run on the **dev machine**, from the repo root:

```bash
cd mobile
flutter build web --release --base-href /app/ --no-web-resources-cdn \
  --dart-define=API_BASE_URL=https://placeready.heptanesia.com/api \
  --dart-define=PR_BASE_URL=https://placeready.heptanesia.com/api
ssh root@<server> mkdir -p /mnt/disks/mounts/nodeapps/placeready/backend/public/app
rsync -a --delete build/web/ root@<server>:/mnt/disks/mounts/nodeapps/placeready/backend/public/app/
```

Then, on the **server**:

| # | Step | Command |
|---|---|---|
| 1 | Set the link the mobile app shows for web-only stages | `PR_STUDENT_WEB_URL=https://placeready.heptanesia.com/app` in `backend/.env` |
| 2 | Restart. The backend only looks for this folder at startup, so the first copy needs a restart | `systemctl restart placeready-api` |
| 3 | Check it | `curl -sI https://placeready.heptanesia.com/app/` → `200` with a `content-security-policy` header |

> `--no-web-resources-cdn` matters: the CSP on `/app` only allows scripts from this server, so Flutter's
> engine files can't be loaded from Google's CDN.

### 1.10 Verify the deployment

| # | Check | Expected |
|---|---|---|
| 1 | `curl -s http://localhost:9709/health` | `{"status":"ok",...}` |
| 2 | `curl -sI https://placeready.heptanesia.com/` | `200`, valid certificate |
| 3 | `curl -s https://placeready.heptanesia.com/api/pr/config` | `401` JSON (auth required), which proves nginx → backend routing works |
| 4 | Open `https://placeready.heptanesia.com/login` and refresh the page | Login page loads (SPA fallback works) |
| 5 | Log in as `superadmin@silveroak.ac.in` / `Password@123`, then change the password | Dashboard loads with no CORS errors in DevTools |
| 6 | `systemctl is-active placeready-api placeready-agent` | `active` |
| 7 | `systemctl is-enabled placeready-api placeready-agent docker` | `enabled` (starts on reboot) |
| 8 | `docker ps --filter name=placeready-piston` | `Up`, bound to `127.0.0.1:2000` |
| 9 | Log in to the console and call `/api/pr/code-languages` | Every language shows `available: true` |
| 10 | Open `https://placeready.heptanesia.com/app/`, log in as a student, and run code in a coding question | Output appears, no CSP errors in DevTools |
| 11 | Download a PDF report from the console | PDF downloads (proves Chrome works under systemd) |

### 1.11 Mobile app (point it at production)

Build the Flutter app against the production API:

```bash
cd mobile
flutter build apk --release \
  --dart-define=API_BASE_URL=https://placeready.heptanesia.com/api \
  --dart-define=PR_BASE_URL=https://placeready.heptanesia.com/api
# iOS: flutter build ipa --release  (same --dart-define flags)
```

---

## 2. Updating an existing deployment

Do only the sections for the parts that changed. When in doubt, run all of them.

### 2.1 Pull the code

| # | Step | Command |
|---|---|---|
| 1 | Go to the repo | `cd $APP` |
| 2 | Note the current commit (for rollback) | `git rev-parse --short HEAD` |
| 2a | Make sure the server has no local changes (output must be empty). If a file shows up, such as a `package-lock.json` fixed on the server, discard it | `git status --short` → if needed `git checkout -- <file>` |
| 3 | Pull | `git pull --ff-only origin main` |
| 4 | See what changed | `git diff --stat <old-commit> HEAD` |
| 5 | If any `.env.example` changed, add the new keys to the matching `.env` | `git diff <old-commit> HEAD -- '*/.env.example'` |

### 2.2 Backend

| # | Step | Command | When |
|---|---|---|---|
| 1 | Back up the DB | `mkdir -p /root/backups && pg_dump -Fc "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready" > /root/backups/placeready_$(date +%Y%m%d_%H%M).dump` | Always before migrations |
| 2 | `cd $APP/backend` | | |
| 3 | Install dependencies | `npm ci --include=dev` | `package-lock.json` changed (safe to always run) |
| 4 | Regenerate the Prisma client | `npm run db:generate` | `schema.prisma` changed (safe to always run) |
| 5 | Apply new migrations | `npm run migrate:deploy` | `prisma/migrations/` changed (safe to always run) |
| 6 | Build | `npm run build` | Always |
| 7 | Restart | `systemctl restart placeready-api` | Always |
| 8 | Verify | `curl -s http://localhost:9709/health && journalctl -u placeready-api -n 30 --no-pager` | Always |

> Never run `npm run migrate` (`prisma migrate dev`) on the server. It can reset the database. Use only
> `migrate deploy`.

### 2.3 Web console

| # | Step | Command |
|---|---|---|
| 1 | `cd $APP/frontend` | |
| 2 | Install dependencies | `npm ci --include=dev` |
| 3 | Build | `npm run build` |
| 4 | Publish (no nginx reload needed) | `rsync -a --delete dist/ /var/www/placeready/web/` |
| 5 | Verify | Hard-refresh `https://placeready.heptanesia.com` |

### 2.4 Agent (if deployed)

| # | Step | Command |
|---|---|---|
| 1 | `cd $APP/agent` | |
| 2 | Install dependencies | `npm ci --include=dev` |
| 3 | Restart | `systemctl restart placeready-agent` |

### 2.5 systemd unit or nginx changes (rare)

| # | Step | Command |
|---|---|---|
| 1 | After editing a `.service` file | `systemctl daemon-reload && systemctl restart <service>` |
| 2 | After editing the nginx site (keep the certbot-managed lines) | `nginx -t && systemctl reload nginx` |

### 2.6 One-time steps for the code runner, web app and notifications release

Needed once on any server deployed before this release. Do these along with **2.1 to 2.4**.

| # | Step | Details |
|---|---|---|
| 1 | Add the new `backend/.env` values, then the new `agent/.env` values | **1.3.1** and **1.7** |
| 2 | Install Chrome's system libraries for PDF reports | Step 3b in **1.3** |
| 3 | Add the `/app` location and raise `client_max_body_size` in the site file. Put them in the **`listen 443`** server block that certbot manages | **1.5**, then `nginx -t && systemctl reload nginx` |
| 4 | Install Docker, start Piston, install the runtimes | **1.8** |
| 5 | Build and copy the student web app | **1.9** |
| 6 | Copy old nudges into the new notifications feed (only if the server already has data). The first command is a dry run | `cd $APP/backend && npx tsx scripts/backfill-nudge-notifications.ts`, then add `--apply` |
| 7 | Build and release the mobile app | **1.11** |

---

## 3. Rollback

| # | Step | Command |
|---|---|---|
| 1 | Check out the previous commit | `cd $APP && git checkout <old-commit>` |
| 2 | Rebuild and restart the backend | `cd backend && npm ci --include=dev && npm run db:generate && npm run build && systemctl restart placeready-api` |
| 3 | Rebuild and publish the frontend | `cd ../frontend && npm ci --include=dev && npm run build && rsync -a --delete dist/ /var/www/placeready/web/` |
| 4 | Only if a migration broke data: restore the backup (**overwrites the DB**) | `pg_restore --clean --if-exists -d "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready" /root/backups/<file>.dump` |
| 5 | Return to `main` when the fix lands | `git checkout main && git pull --ff-only` |

Prisma migrations are forward-only. Rolling back the code does not undo a migration that already ran.
Restore the backup only if the new schema actually breaks the old code.

---

## 4. Operations cheat sheet

| Task | Command |
|---|---|
| Service status | `systemctl status placeready-api` / `systemctl status placeready-agent` |
| Live logs | `journalctl -u placeready-api -f` / `journalctl -u placeready-agent -f` |
| Restart backend | `systemctl restart placeready-api` |
| Stop / start | `systemctl stop placeready-api` / `systemctl start placeready-api` |
| nginx logs | `tail -f /var/log/nginx/access.log /var/log/nginx/error.log` |
| DB shell | `psql "postgresql://placeready:<DB_PASSWORD>@localhost:5432/placeready"` |
| Certificate status | `certbot certificates` |
| Piston status and memory | `docker ps --filter name=placeready-piston` / `docker stats --no-stream placeready-piston` |
| Piston logs | `cd $APP/backend && npm run piston:logs` |
| Restart Piston | `docker restart placeready-piston` |

## 5. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `502 Bad Gateway` on `/api/*` | Backend is down or not on 9709. Check `journalctl -u placeready-api -n 100` and `PORT=9709` in `backend/.env` |
| Service fails with `status=203/EXEC` | Wrong Node path in `ExecStart` / `PATH`. Check `ls /root/.nvm/versions/node/` and fix the version in the unit, then `systemctl daemon-reload` |
| Service stuck in `failed` with `start request repeated too quickly` | It crashed 10 times in 5 minutes. Fix the cause in `journalctl -u <service>`, then `systemctl reset-failed <service> && systemctl start <service>` |
| Agent fails with `Cannot find package 'tsx'` | Run `npm ci --include=dev` in `agent/` (dev deps are needed). `WorkingDirectory` must be `agent/` |
| Upgraded Node via nvm and services won't start | Update the version in both units' `PATH` and `ExecStart`, then `daemon-reload` and restart |
| Service fails at boot but works when started by hand | The `/mnt/disks` mount wasn't ready. Keep `RequiresMountsFor=` in the unit |
| Writes fail with a CORS error / `Origin not allowed by CORS` in the logs | `CORS_ORIGIN` must contain `https://placeready.heptanesia.com` exactly (no trailing slash). Then `systemctl restart placeready-api` |
| Many `429 Too Many Requests` | `RATE_LIMIT_MAX_REQUESTS` too low |
| `413 Request Entity Too Large` on upload | Raise `client_max_body_size` in nginx (the backend allows up to 600 MB for the one-video mock interview, so use `610m`). If big uploads stop partway, check `proxy_request_buffering off` and the 600 s timeouts in `location /api/` |
| Coding questions can't run, or `PR_CODE_RUNNER_UNAVAILABLE` | Check `docker ps`, then `curl -s http://127.0.0.1:2000/api/v2/runtimes`, and `PR_CODE_RUNNER_URL` in `backend/.env`. Re-run `npm run piston:install` if runtimes are missing |
| Java, Go or C# fail in Piston with memory errors while Python works | These runtimes can need more memory than the question's limit. Raise the question's `memory_mb` (maximum 512) and retest with the `curl` in **1.8** |
| `/app/` shows the web console instead of the student app | The `/app/` location is missing from the `listen 443` server block in nginx |
| `/app/` returns `404` from the backend | `backend/public/app/` was missing at startup. Copy the build (**1.9**), then restart `placeready-api` |
| `/app/` is blank, with CSP errors in DevTools | The build used Google's CDN. Rebuild with `--no-web-resources-cdn` (**1.9**) |
| PDF reports fail with `Failed to launch the browser process` | Missing Chrome libraries: step 3b in **1.3**. Or set `PUPPETEER_EXECUTABLE_PATH` to an installed Chrome |
| Refreshing a page like `/drives` gives `404` | Missing `try_files $uri $uri/ /index.html;` in `location /` |
| Console calls `localhost:4100` | `frontend/.env.production` is missing or wrong. Rebuild and re-publish |
| Backend exits with `Missing required environment variables` | `DATABASE_URL` / `JWT_SECRET` not set in `backend/.env` |
| `prisma migrate deploy` fails with a permissions error | The DB user must own the database (`ALTER DATABASE placeready OWNER TO placeready;`) |
| `npx prisma …` fails with `[CLI.UNKNOWN_COMMAND] No command registered for 'generate'` | `npx` downloaded some other `prisma` package because the project's copy wasn't installed (run from the wrong folder, or before `npm ci --include=dev`). Run `npm ci --include=dev` in `backend/`, then use `npm run db:generate` / `npm run migrate:deploy`, which only use the installed Prisma 5.22 |
| `npm ci` fails with `EUSAGE … package.json and package-lock.json … are in sync` / `Missing: @esbuild/linux-x64 … from lock file` | The lock file was generated on a Mac without the other platforms' optional builds. On a dev machine run `npm install --package-lock-only` in that app's folder, commit `package-lock.json`, then `git pull` on the server. Never fix it by running `npm install` on the server |
| AI interviews never start or score | Agent not running, or `PR_AGENT_SHARED_SECRET` differs between backend and agent |
