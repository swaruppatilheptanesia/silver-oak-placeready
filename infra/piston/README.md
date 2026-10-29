# PlaceReady code runner (Piston)

Self-hosted [Piston](https://github.com/engineer-man/piston) executes students' coding/SQL answers (SR 17).
Everything needed is in this folder — nothing is configured by hand on the host.

```bash
# from placeready/backend (scripts are in package.json) …
npm run piston:up        # docker compose up -d
npm run piston:install   # install the runtimes in runtimes.txt (idempotent)
npm run piston:logs
npm run piston:down
# … or directly
docker compose -f infra/piston/docker-compose.yml up -d && ./infra/piston/install-runtimes.sh
```

Then set `PR_CODE_RUNNER_URL=http://127.0.0.1:2000` in `backend/.env` and restart the backend.
`GET /api/pr/code-languages` should list every language as `available: true`.

Host requirements: Docker with compose v2, cgroup v2 (default on Ubuntu 22.04+). On a Mac there is no daemon —
`brew install colima && colima start --cpu 2 --memory 4 --disk 20` (the amd64 image runs under emulation).

Changing a runtime version: edit `runtimes.txt` (versions must exist in Piston's package index) and re-run the install.
Changing limits: `docker-compose.yml` environment; the backend's per-request limits (question `time_limit_sec` /
`memory_mb`) must stay below these ceilings. Piston has no auth — keep the port bound to 127.0.0.1.
