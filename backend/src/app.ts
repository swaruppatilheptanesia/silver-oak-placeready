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
import prNotificationRoutes, { integrationRouter as prIntegrationRoutes } from './modules/pr-notifications/pr-notifications.routes';
import authRoutes from './modules/auth/auth.routes';
import fs from 'fs';

const app = express();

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
app.use(
  cors({
    // Allow any configured origin (PlaceReady web console + dev origins).
    // Requests with no Origin header (native/Flutter clients, curl, same-origin) are allowed.
    origin: (origin, callback) => {
      if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new Error(`Origin not allowed by CORS: ${origin}`));
    },
    credentials: true,
  })
);

// Rate limiting
app.use(
  rateLimit({
    windowMs: env.rateLimitWindowMs,
    max: env.isDevelopment ? 10000 : env.rateLimitMaxRequests,
    skip: () => env.isTest,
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
