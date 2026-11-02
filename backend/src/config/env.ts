import dotenv from 'dotenv';
import path from 'path';

const projectRoot = path.resolve(__dirname, '../..');
dotenv.config({ path: path.resolve(projectRoot, '.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),
  databaseUrl: process.env.DATABASE_URL!,
  // PlaceReady's OWN signing secret. PlaceReady now issues AND verifies its own HS256 tokens, so this
  // is independent of the SOU backend's JWT_SECRET (they no longer need to match).
  jwtSecret: process.env.JWT_SECRET!,
  jwtExpiry: process.env.JWT_EXPIRY || '15m',
  refreshTokenExpiryDays: parseInt(process.env.REFRESH_TOKEN_EXPIRY_DAYS || '7', 10),
  defaultTenantSlug: process.env.DEFAULT_TENANT_SLUG || 'silver-oak-university',
  logLevel: process.env.LOG_LEVEL || 'info',
  // CORS accepts a comma-separated list so the PlaceReady web console and dev origins can all be
  // allowed. A single value stays a single-item array. (Native/Flutter clients don't send an
  // Origin, so CORS never gates them.)
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:8080')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  // Base URL of the SOU backend. PlaceReady reads SOU events via a SERVICE ACCOUNT (not a forwarded
  // caller token): it logs in with the credentials below and attaches the resulting bearer.
  souApiBaseUrl: process.env.SOU_API_BASE_URL || 'http://localhost:3000/api',
  souServiceEmail: process.env.SOU_SERVICE_EMAIL || '',
  souServicePassword: process.env.SOU_SERVICE_PASSWORD || '',
  souServiceTenantSlug: process.env.SOU_SERVICE_TENANT_SLUG || 'silver-oak-university',
  // CRM (ERP) — direct server-key integration (no SOU proxy). Student-detail lookup + audience cascade.
  crmStudentDetailUrl:
    process.env.CRM_STUDENT_DETAIL_URL ||
    'http://115.244.149.106:44326/api/CRMAPIStudent/GetStudentDetailByEnrollmentNo',
  crmInstituteListUrl:
    process.env.CRM_INSTITUTE_LIST_URL ||
    'http://115.244.149.106:44326/api/CRMAPIStudent/GetInstituteList',
  crmCourseListUrl:
    process.env.CRM_COURSE_LIST_URL ||
    'http://115.244.149.106:44326/api/CRMAPIStudent/GetCourseList',
  crmBranchListUrl:
    process.env.CRM_BRANCH_LIST_URL ||
    'http://115.244.149.106:44326/api/CRMAPIStudent/GetBranchList',
  crmApiKey: process.env.CRM_API_KEY || '', // SECRET — set CRM_API_KEY in .env only
  // ZeptoMail transactional email (signup OTP delivery). The token is the full `Zoho-enczapikey …`
  // header value and is a SECRET — set MAIL_ZEPTO_TOKEN in .env only. Empty by default (no real send).
  mailZeptoUrl: process.env.MAIL_ZEPTO_URL || 'https://api.zeptomail.in/v1.1/email',
  mailZeptoToken: process.env.MAIL_ZEPTO_TOKEN || '',
  mailFromAddress: process.env.MAIL_FROM_ADDRESS || 'noreply@placementcrm.silveroakuni.ac.in',
  mailFromName: process.env.MAIL_FROM_NAME || 'Silver Oak T&P',
  studentSignupOtp: process.env.STUDENT_SIGNUP_OTP || '000000',
  studentSignupSessionTtlMinutes: parseInt(process.env.STUDENT_SIGNUP_SESSION_TTL_MINUTES || '10', 10),
  // Directory for uploaded media (mock-interview recordings). Served publicly at /api/pr/media.
  // Defaults to <projectRoot>/uploads/pr-mock. Local-disk MVP; swap for object storage later.
  mediaDir: process.env.PR_MEDIA_DIR || path.resolve(projectRoot, 'uploads', 'pr-mock'),
  // AI voice interviews. LiveKit Cloud project creds + provider keys are SECRETS — .env only.
  // aiDocsDir holds admin-uploaded reference PDFs; files are served ONLY via the authenticated
  // test-type docs route (never a public static mount — they contain question material).
  livekitUrl: process.env.LIVEKIT_URL || '', // wss://<project>.livekit.cloud
  livekitApiKey: process.env.LIVEKIT_API_KEY || '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET || '',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  // Batch F — Sarvam AI (Indian-language LLM for scoring; the agent worker has its own copy for STT/TTS).
  sarvamApiKey: process.env.SARVAM_API_KEY || '',
  // Shared secret the agent worker presents on /api/pr/agent/* (header x-pr-agent-key).
  prAgentSharedSecret: process.env.PR_AGENT_SHARED_SECRET || '',
  // Batch J — SOU portal → PlaceReady event webhook (header x-sou-webhook-key). SECRET; must equal the SOU
  // backend's PLACEREADY_WEBHOOK_SECRET. Empty = webhook disabled (503).
  prSouWebhookSecret: process.env.PR_SOU_WEBHOOK_SECRET || '',
  // Batch J — Firebase Cloud Messaging (mobile push). Path to the Firebase service-account JSON, or the JSON
  // itself (raw or base64) in FIREBASE_SERVICE_ACCOUNT_JSON. SECRET; never commit. Empty = push disabled.
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  aiDocsDir: process.env.PR_AI_DOCS_DIR || path.resolve(projectRoot, 'uploads', 'pr-ai-docs'),
  // SR 17 — coding tests. Self-hosted code runner (Piston: http://127.0.0.1:2000). Empty = coding questions
  // can't run or be auto-graded (they fall to manual review) and the student "Run" button is disabled.
  codeRunnerUrl: process.env.PR_CODE_RUNNER_URL || '',
  codeRunnerKind: process.env.PR_CODE_RUNNER_KIND || 'piston',
  // SR 17 — hosted runner (kind=onlinecompiler): API key + max tests per judged request (Free plan = 8).
  codeRunnerKey: process.env.PR_CODE_RUNNER_KEY || '',
  codeRunnerBatch: parseInt(process.env.PR_CODE_RUNNER_BATCH || '8', 10),
  // Optional overrides of the hosted runner's compiler ids, e.g. {"python":"python-3.15"} when a version rolls.
  codeRunnerCompilers: process.env.PR_CODE_RUNNER_COMPILERS || '',
  codeRunnerTimeoutMs: parseInt(process.env.PR_CODE_RUNNER_TIMEOUT_MS || '30000', 10),
  codeRunPerMin: parseInt(process.env.PR_CODE_RUN_PER_MIN || '20', 10),
  codeGradeBudgetMs: parseInt(process.env.PR_CODE_GRADE_BUDGET_MS || '60000', 10),
  // Where students take coding tests (the Flutter web build, served from this backend at /app by default).
  // Returned to the mobile app as the "Open on web" link for web-only stages.
  studentWebUrl: process.env.PR_STUDENT_WEB_URL || '',
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
  rateLimitMaxRequests: parseInt(
    process.env.RATE_LIMIT_MAX_REQUESTS || (process.env.NODE_ENV === 'development' ? '10000' : '100'),
    10
  ),

  get isDevelopment() {
    return this.nodeEnv === 'development';
  },
  get isProduction() {
    return this.nodeEnv === 'production';
  },
  get isTest() {
    return this.nodeEnv === 'test';
  },
};

export function validateEnv(): void {
  const required = ['DATABASE_URL', 'JWT_SECRET'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}
