# PlaceReady Web Console

TPO / Faculty / Admin console for the **PlaceReady** AI placement-readiness module. Separate
Vite + React + TS + Tailwind app that talks to the **shared placement backend** (`../backend`) —
same auth, users, roles and tenant as the main portal (`../frontend`). Students use the separate
PlaceReady mobile app, not this console.

## Run
```bash
npm install
cp .env.example .env      # point VITE_API_BASE_URL at the backend
npm run dev               # http://localhost:5174 (proxies /api + /uploads to the backend)
```
Start the backend first (`cd ../backend && npm run dev`). Sign in with a staff account
(tpo_admin / tpo_employee / faculty_coordinator / management / super_admin). Students are blocked
from this console.

## Scripts
- `npm run dev` — dev server on :5174
- `npm run build` / `npm run preview`
- `npm run typecheck` — `tsc --noEmit -p tsconfig.app.json`

## Layout
- `src/services/apiClient.ts` — JWT client with single-flight refresh (copied from the portal).
- `src/services/authService.ts` — login / logout / me against `/api/auth/*`.
- `src/contexts/AuthContext.tsx` — session bootstrap + `auth:session-expired` handling.
- `src/lib/permissions.ts` — `hasPermission(module, action)` (super_admin bypass), mirrors the backend RBAC.
- `src/components/AppShell.tsx` — permission-gated sidebar; feature routes render a placeholder until their phase ships.

Design tokens (green PlaceReady theme) live in `src/index.css`, ported from the Claude Design prototype.
Feature screens (drive-tests, question banks, assessments, reviews, reports, admin) are added phase by phase.
