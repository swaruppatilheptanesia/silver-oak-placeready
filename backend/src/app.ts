import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { logger } from './config/logger';
import { errorHandler } from './middleware/error-handler';
import { authenticate } from './middleware/auth';
import prTestTypeRoutes from './modules/pr-test-types/pr-test-type.routes';
import prReadinessRoutes from './modules/pr-readiness/pr-readiness.routes';
import prReportsRoutes from './modules/pr-reports/pr-reports.routes';
import prNudgeRoutes from './modules/pr-nudges/pr-nudges.routes';
import prCrmRoutes from './modules/pr-crm/pr-crm.routes';
import prVideoRoutes from './modules/pr-videos/pr-video.routes';
import prDriveRoutes from './modules/pr-drives/pr-drive.routes';
import prAssessmentRoutes from './modules/pr-assessments/pr-assessment.routes';
import prQuestionBankRoutes from './modules/pr-question-banks/pr-question-bank.routes';
import prSkillRoutes from './modules/pr-skills/pr-skill.routes';
import prPromptTemplateRoutes from './modules/pr-prompt-templates/pr-prompt-template.routes';
import prMockInterviewRoutes from './modules/pr-mock-interviews/pr-mock-interview.routes';
import prConfigRoutes from './modules/pr-config/pr-config.routes';
import prAdminRoutes from './modules/pr-admin/pr-admin.routes';
import prStudentRoutes from './modules/pr-students/pr-student.routes';
import prSouRoutes from './modules/pr-sou/pr-sou.routes';
import prInterviewRoutes, { agentRouter as prAgentRoutes, aiRouter as prAiRoutes } from './modules/pr-interviews/pr-interview.routes';
import prAiApprovalRoutes from './modules/pr-ai-approvals/pr-ai-approvals.routes';
import prNotificationRoutes, { integrationRouter as prIntegrationRoutes } from './modules/pr-notifications/pr-notifications.routes';
import authRoutes from './modules/auth/auth.routes';
import fs from 'fs';
import path from 'path';

const app = express();

// One proxy (nginx) sits in front in production. Without this, every client looks like 127.0.0.1 and
// express-rate-limit puts all users in one bucket.
app.set('trust proxy', 1);

// Request logging
app.use(
  pinoHttp({
    logger,
    autoLogging: {
      ignore: (req) => req.url === '/health',
    },
    redact: ['req.headers.authorization'],
  })
);

// Security
app.use(helmet());
/** Whether `origin` is this very server (same host:port as the request) — e.g. the Flutter web app at /app. */
function isSameOrigin(origin: string, req: express.Request): boolean {
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

app.use((req, res, next) =>
  cors({
    // Allow any configured origin (PlaceReady web console + dev origins) and the server's OWN origin.
    // Requests with no Origin header (native/Flutter clients, curl) are allowed. ⚠ Browsers DO send an
    // Origin header on same-origin `import()` module loads and non-GET fetches, so the student web app
    // served from /app (SR 17) hits this with Origin = this backend — it must not be rejected.
    origin: (origin, callback) => {
      if (!origin || env.corsOrigins.includes(origin) || isSameOrigin(origin, req)) return callback(null, true);
      return callback(new Error(`Origin not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })(req, res, next),
);

// Rate limiting
app.use(
  rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.isDevelopment ? 10000 : env.rateLimitMaxRequests,
    // SR 17 — a lab of students behind one NAT IP would exhaust the per-IP wall during a coding test
    // (start + runs + violations + submit); attempt traffic has its own per-attempt run limiter.
    skip: (req) => env.isTest || /^\/api\/pr\/assessments\/[^/]+\/attempts\//.test(req.path),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later',
      },
    },
  })
);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Public static media (mock-interview recordings). Mounted ABOVE `authenticate` so <video src> and
// the mobile app can fetch a clip without a bearer (file names are unguessable uuids). Mirrors SOU's
// public /api/uploads mount.
// helmet()'s default `Cross-Origin-Resource-Policy: same-origin` would make the browser block the
// console (:5174) from playing clips served here (:4100) — override CORP on this mount only (mirrors SOU).
fs.mkdirSync(env.mediaDir, { recursive: true });
app.use(
  '/api/pr/media',
  express.static(env.mediaDir, {
    setHeaders: (res) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }),
);

// SR 17 — the student WEB app (Flutter web build of the mobile app) is served from this backend at /app,
// so coding tests run on the same origin as the API (no CORS). Build + copy with `npm run web:sync`
// (see .env.example / changefile). helmet()'s default CSP would block Flutter's CanvasKit/wasm, so this
// mount sets its own policy; API routes keep helmet's defaults. Mounted ABOVE `authenticate`.
const studentWebDir = path.resolve(__dirname, '..', 'public', 'app');
const STUDENT_WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https: wss: ws: data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
].join('; ');
const studentWebHeaders = (res: express.Response) => {
  res.setHeader('Content-Security-Policy', STUDENT_WEB_CSP);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
};
if (fs.existsSync(studentWebDir)) {
  app.use('/app', express.static(studentWebDir, { index: 'index.html', setHeaders: studentWebHeaders }));
  // SPA fallback: any deep link under /app serves the shell (Flutter routes client-side).
  app.get(/^\/app(\/.*)?$/, (_req, res) => {
    studentWebHeaders(res);
    res.sendFile(path.join(studentWebDir, 'index.html'));
  });
}

// Health check (public)
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Auth module — public except logout/me/password (which call `authenticate` per-route). Mounted
// ABOVE the blanket `app.use('/api', authenticate)` so login/refresh/signup stay unauthenticated.
app.use('/api/auth', authRoutes);

// LiveKit agent worker's server-to-server surface. Shared-secret auth (x-pr-agent-key) instead of a
// user JWT, so it must sit ABOVE the blanket `authenticate` below.
app.use('/api/pr/agent', prAgentRoutes);

// SOU portal → PlaceReady webhooks (SR 36). Shared-secret auth (x-sou-webhook-key), so ABOVE `authenticate`.
app.use('/api/pr/integrations', prIntegrationRoutes);

// -----------------------------------------------
// Auth for all other /api routes. Tenant comes from the JWT claim (req.user.tenant_id); the
// authenticate middleware loads the user row and attaches identity + (for students) student_id.
// -----------------------------------------------
app.use('/api', authenticate);

app.use('/api/pr/test-types', prTestTypeRoutes);
app.use('/api/pr/videos', prVideoRoutes);
app.use('/api/pr/drives', prDriveRoutes);
app.use('/api/pr/assessments', prAssessmentRoutes);
app.use('/api/pr/readiness', prReadinessRoutes);
app.use('/api/pr/reports', prReportsRoutes);
app.use('/api/pr/nudges', prNudgeRoutes);
app.use('/api/pr/notifications', prNotificationRoutes);
app.use('/api/pr/crm', prCrmRoutes);
app.use('/api/pr/mock-interviews', prMockInterviewRoutes);
app.use('/api/pr/config', prConfigRoutes);
app.use('/api/pr/admin', prAdminRoutes);
app.use('/api/pr/students', prStudentRoutes);
app.use('/api/pr/sou', prSouRoutes);
app.use('/api/pr/interviews', prInterviewRoutes);
app.use('/api/pr/ai-approvals', prAiApprovalRoutes);
app.use('/api/pr/ai', prAiRoutes);
app.use('/api/pr/skills', prSkillRoutes);
app.use('/api/pr/prompt-templates', prPromptTemplateRoutes);
app.use('/api/pr', prQuestionBankRoutes);

// 404 handler for unmatched routes
app.use((_req, res) => {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: 'The requested endpoint does not exist',
    },
  });
});

// Global error handler (must be last)
app.use(errorHandler);

export default app;
