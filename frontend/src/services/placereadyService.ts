// PlaceReady content/domain endpoints live on the standalone PlaceReady service (/pr/*).
// `apiClient` targets the PlaceReady service. With independent PlaceReady auth, the campus-drive
// picker + drive audience selector are now PlaceReady-owned (`/pr/sou/events` proxies SOU events via
// the backend service-account; `/pr/sou/students` reads the local Student table) — see souSharedService.
import { prApiClient as apiClient } from "./apiClient";
import { unwrap, toQuery } from "./http";

// ============================ Types ============================

export interface TestType {
  id: string;
  name: string;
  label: string;
  description: string | null;
  is_standard: boolean;
  is_active: boolean;
  is_ai: boolean;
  /** Module evaluation mode this test type maps to in a drive: auto-graded | AI | manual (e.g. GD). */
  evaluation: "auto" | "ai" | "manual";
  ai_prompt: string | null;
  ai_reference_docs: string[];
  /** AI only — model registry id (see aiService.models) the voice interview + scoring will use. */
  ai_model: string | null;
  /** AI only — legacy mirror of ai_source_bank_ids[0]. */
  ai_source_bank_id: string | null;
  /** AI only — question banks the interviewer draws questions from, in order. */
  ai_source_bank_ids: string[];
  /** AI only — interview languages the student may choose from (Batch F; BCP-47 codes, e.g. hi-IN). */
  ai_languages: string[];
  /** AI only — uploaded reference PDFs (text-extracted server-side). */
  docs: TestTypeDoc[];
  banks_count: number;
  created_at: string;
  updated_at: string;
}

export interface TestTypeDoc {
  id: string;
  name: string;
  file_url: string;
  size_bytes: number;
  created_at: string;
}

export interface AiModelOption {
  id: string;
  label: string;
  provider: "openai" | "anthropic";
  tier: "economy" | "premium";
  realtime: boolean;
}

export interface QuestionTypeDef {
  key: string;
  name: string;
  category: string;
  family: string;
  evaluation: "auto" | "ai" | "manual";
}

export interface QuestionOption {
  text: string;
  is_correct?: boolean;
}

export interface Question {
  id: string;
  bank_id: string;
  text: string;
  question_type_key: string;
  difficulty: string;
  options: QuestionOption[];
  correct: unknown;
  marks: number;
  reference_answer: string | null;
  sort_order: number;
  /** Skill master ids (SR 38). */
  skill_ids: string[];
  /** null = not mandatory; n = position among the bank's mandatory questions (SR 29/30). */
  mandatory_order: number | null;
  created_at: string;
  updated_at: string;
}

export interface QuestionBankListItem {
  id: string;
  name: string;
  tags: string[];
  test_type: { id: string; name: string; label: string };
  questions_count: number;
  /** SR 17 — coding / SQL questions in the bank (a stage drawing from it is web-only). */
  code_count?: number;
  created_at: string;
  updated_at: string;
}

export interface QuestionBankDetail extends Omit<QuestionBankListItem, "questions_count"> {
  questions: Question[];
}

export interface VideoCategory {
  id: string;
  name: string;
  sort_order: number;
  subcategories: VideoSubCategory[];
  _count: { videos: number };
}

export interface VideoSubCategory {
  id: string;
  category_id: string;
  name: string;
  sort_order: number;
}

/** SR 46: a company the TPO groups training videos under (flat, like a category). */
export interface VideoCompany {
  id: string;
  name: string;
  sort_order: number;
  _count: { videos: number };
}

export interface PracticeVideo {
  id: string;
  title: string;
  url: string;
  source: string;
  duration: string | null;
  category_id: string | null;
  sub_category_id: string | null;
  company_id: string | null;
  note: string | null;
  is_active: boolean;
  category: { id: string; name: string } | null;
  sub_category: { id: string; name: string } | null;
  company: { id: string; name: string } | null;
  created_at: string;
}

export interface QuestionInput {
  text: string;
  question_type_key: string;
  difficulty: string;
  options?: QuestionOption[];
  correct?: unknown;
  marks?: number;
  reference_answer?: string | null;
  sort_order?: number;
  skill_ids?: string[];
  /** Toggle mandatory (server assigns / clears the order). */
  mandatory?: boolean;
  /** Bulk import only — relative order of the imported mandatory rows. */
  mandatory_order?: number | null;
}

/** SR 17 — a language the code runner can execute (console authoring). */
export interface CodeLanguage {
  id: string;
  label: string;
  available: boolean;
}
export interface CodeLanguagesResponse {
  configured: boolean;
  error: string | null;
  data: CodeLanguage[];
}
/** SR 17 — staff run of a reference solution (one result per test input; SQL = one result). */
export interface CodeRunResponse {
  compile_error: string | null;
  results: { input: string; stdout: string; stderr: string; exit_code: number | null; timed_out: boolean; time_ms: number }[];
}
/** SR 17 — per-test results stored on a coding / SQL answer. */
export interface CodeRunResults {
  language: string | null;
  status: "graded" | "compile_error" | "runner_error" | "budget_exceeded" | "not_configured" | "invalid_language" | "empty";
  passed: number;
  total: number;
  weight_passed: number;
  weight_total: number;
  tests: { index: number; hidden: boolean; passed: boolean; timed_out: boolean; exit_code: number | null; time_ms: number; stdout_head: string; stderr_head: string; skipped?: boolean }[];
  compile_error: string | null;
  error: string | null;
  graded_at: string;
}
/** SR 17 — a coding / SQL answer on a student's attempt (staff view). */
export interface CodeAnswer {
  question_id: string;
  prompt: string;
  family: string;
  marks: number;
  awarded: number | null;
  graded: boolean;
  language: string | null;
  source: string;
  run_results: CodeRunResults;
}

/** Skill master row (SR 38). */
export interface Skill {
  id: string;
  name: string;
  is_active: boolean;
  question_count: number;
  created_at: string;
}

// ============================ Test Types ============================

export const testTypeService = {
  list: (params: { active?: string; search?: string } = {}) =>
    apiClient.get<{ data: TestType[] }>(`/pr/test-types${toQuery(params)}`).then((r) => unwrap(r, "Failed to load test types").data),
  create: (body: Partial<TestType>) =>
    apiClient.post<TestType>("/pr/test-types", body).then((r) => unwrap(r, "Failed to create test type")),
  update: (id: string, body: Partial<TestType>) =>
    apiClient.put<TestType>(`/pr/test-types/${id}`, body).then((r) => unwrap(r, "Failed to update test type")),
  setActive: (id: string, is_active: boolean) =>
    apiClient.patch<TestType>(`/pr/test-types/${id}/active`, { is_active }).then((r) => unwrap(r, "Failed to update")),
  remove: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/test-types/${id}`).then((r) => unwrap(r, "Failed to delete test type")),
  uploadDoc: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiClient
      .postMultipart<TestTypeDoc>(`/pr/test-types/${id}/docs`, form)
      .then((r) => unwrap(r, "Failed to upload PDF"));
  },
  removeDoc: (id: string, docId: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/test-types/${id}/docs/${docId}`).then((r) => unwrap(r, "Failed to remove PDF")),
};

// ============================ AI models (admin dropdown) ============================

export const aiService = {
  models: () =>
    apiClient.get<{ data: AiModelOption[] }>("/pr/ai/models").then((r) => unwrap(r, "Failed to load AI models").data),
};

// ============================ Question Banks ============================

export const questionBankService = {
  questionTypes: () =>
    apiClient.get<{ data: QuestionTypeDef[] }>("/pr/question-types").then((r) => unwrap(r, "Failed to load question types").data),
  listBanks: (params: { test_type_id?: string; search?: string } = {}) =>
    apiClient.get<{ data: QuestionBankListItem[] }>(`/pr/question-banks${toQuery(params)}`).then((r) => unwrap(r, "Failed to load banks").data),
  createBank: (body: { name: string; test_type_id: string; tags?: string[] }) =>
    apiClient.post<QuestionBankListItem>("/pr/question-banks", body).then((r) => unwrap(r, "Failed to create bank")),
  getBank: (id: string) =>
    apiClient.get<QuestionBankDetail>(`/pr/question-banks/${id}`).then((r) => unwrap(r, "Failed to load bank")),
  updateBank: (id: string, body: { name?: string; test_type_id?: string; tags?: string[] }) =>
    apiClient.put<QuestionBankListItem>(`/pr/question-banks/${id}`, body).then((r) => unwrap(r, "Failed to update bank")),
  deleteBank: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/question-banks/${id}`).then((r) => unwrap(r, "Failed to delete bank")),
  addQuestion: (bankId: string, body: QuestionInput) =>
    apiClient.post<Question>(`/pr/question-banks/${bankId}/questions`, body).then((r) => unwrap(r, "Failed to add question")),
  updateQuestion: (questionId: string, body: Partial<QuestionInput>) =>
    apiClient.put<Question>(`/pr/questions/${questionId}`, body).then((r) => unwrap(r, "Failed to update question")),
  deleteQuestion: (questionId: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/questions/${questionId}`).then((r) => unwrap(r, "Failed to delete question")),
  bulkImport: (bankId: string, questions: QuestionInput[]) =>
    apiClient.post<{ created: number }>(`/pr/question-banks/${bankId}/bulk-import`, { questions }).then((r) => unwrap(r, "Bulk import failed")),
  /** Copy questions (by id, from other banks) into this bank — independent copies. */
  copyQuestions: (bankId: string, questionIds: string[]) =>
    apiClient.post<{ created: number }>(`/pr/question-banks/${bankId}/copy-questions`, { question_ids: questionIds }).then((r) => unwrap(r, "Failed to copy questions")),
  /** Set the order of the bank's mandatory questions (listed ids first, in order). */
  reorderMandatory: (bankId: string, questionIds: string[]) =>
    apiClient.put<{ data: { id: string; mandatory_order: number }[] }>(`/pr/question-banks/${bankId}/mandatory-order`, { question_ids: questionIds }).then((r) => unwrap(r, "Failed to reorder mandatory questions").data),
  /** SR 17 — languages the code runner can execute right now. */
  codeLanguages: () =>
    apiClient.get<CodeLanguagesResponse>("/pr/code-languages").then((r) => unwrap(r, "Failed to load code languages")),
  /** SR 17 — run a reference solution (fill expected outputs) / compute a SQL expected result. */
  codeRun: (body: { language: string; source: string; stdin?: string; tests?: { input: string }[]; schema_sql?: string }) =>
    apiClient.post<CodeRunResponse>("/pr/code-run", body).then((r) => unwrap(r, "Code run failed")),
};

// ============================ Skills (skill master) ============================

export const skillService = {
  list: () => apiClient.get<{ data: Skill[] }>("/pr/skills").then((r) => unwrap(r, "Failed to load skills").data),
  create: (name: string) => apiClient.post<Skill>("/pr/skills", { name }).then((r) => unwrap(r, "Failed to add skill")),
  update: (id: string, body: { name?: string; is_active?: boolean }) =>
    apiClient.put<Skill>(`/pr/skills/${id}`, body).then((r) => unwrap(r, "Failed to update skill")),
  remove: (id: string) => apiClient.delete<{ success: boolean }>(`/pr/skills/${id}`).then((r) => unwrap(r, "Failed to delete skill")),
};

// ============================ Practice Videos ============================

export const videoService = {
  listCategories: () =>
    apiClient.get<{ data: VideoCategory[] }>("/pr/videos/categories").then((r) => unwrap(r, "Failed to load categories").data),
  createCategory: (body: { name: string; sort_order?: number }) =>
    apiClient.post<VideoCategory>("/pr/videos/categories", body).then((r) => unwrap(r, "Failed to create category")),
  updateCategory: (id: string, body: { name?: string; sort_order?: number }) =>
    apiClient.put<VideoCategory>(`/pr/videos/categories/${id}`, body).then((r) => unwrap(r, "Failed to update category")),
  deleteCategory: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/videos/categories/${id}`).then((r) => unwrap(r, "Failed to delete category")),
  createSubCategory: (body: { category_id: string; name: string; sort_order?: number }) =>
    apiClient.post<VideoSubCategory>("/pr/videos/subcategories", body).then((r) => unwrap(r, "Failed to create sub-category")),
  updateSubCategory: (id: string, body: { name?: string; sort_order?: number }) =>
    apiClient.put<VideoSubCategory>(`/pr/videos/subcategories/${id}`, body).then((r) => unwrap(r, "Failed to update sub-category")),
  deleteSubCategory: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/videos/subcategories/${id}`).then((r) => unwrap(r, "Failed to delete sub-category")),
  listCompanies: () =>
    apiClient.get<{ data: VideoCompany[] }>("/pr/videos/companies").then((r) => unwrap(r, "Failed to load companies").data),
  createCompany: (body: { name: string; sort_order?: number }) =>
    apiClient.post<VideoCompany>("/pr/videos/companies", body).then((r) => unwrap(r, "Failed to create company")),
  updateCompany: (id: string, body: { name?: string; sort_order?: number }) =>
    apiClient.put<VideoCompany>(`/pr/videos/companies/${id}`, body).then((r) => unwrap(r, "Failed to update company")),
  deleteCompany: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/videos/companies/${id}`).then((r) => unwrap(r, "Failed to delete company")),
  listVideos: (
    params: { category_id?: string; sub_category_id?: string; company_id?: string; search?: string; active?: string } = {},
  ) =>
    apiClient.get<{ data: PracticeVideo[] }>(`/pr/videos${toQuery(params)}`).then((r) => unwrap(r, "Failed to load videos").data),
  /** SR 51: one page of the library (the unpaged `listVideos` stays for the drive builder's picker). */
  listVideosPaged: (
    params: {
      category_id?: string;
      sub_category_id?: string;
      company_id?: string;
      search?: string;
      active?: string;
      page: number;
      limit: number;
    },
  ) => apiClient.get<PrPaginated<PracticeVideo>>(`/pr/videos${toQuery(params)}`).then((r) => unwrap(r, "Failed to load videos")),
  createVideo: (body: Partial<PracticeVideo>) =>
    apiClient.post<PracticeVideo>("/pr/videos", body).then((r) => unwrap(r, "Failed to add video")),
  updateVideo: (id: string, body: Partial<PracticeVideo>) =>
    apiClient.put<PracticeVideo>(`/pr/videos/${id}`, body).then((r) => unwrap(r, "Failed to update video")),
  deleteVideo: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/videos/${id}`).then((r) => unwrap(r, "Failed to delete video")),
};

// ============================ Drives ============================
// All /pr/drives* endpoints live on the PlaceReady service. Student/event data referenced by a drive
// (matrix/eligibility/grading rows, JD prefill) is hydrated server-side from SOU by the PlaceReady
// backend, so these methods return already-joined rows.

/** Paginated envelope returned by every PlaceReady list endpoint (snake_case wire fields). */
export interface PrPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}
export interface PrPaginated<T> {
  data: T[];
  pagination: PrPagination;
}

/** The 7 JD fields snapshotted on a drive. */
export interface JdFields {
  company: string;
  role: string;
  skills: string;
  eligibility: string;
  ctc: string;
  location: string;
  competencies: string;
}

/** A persisted drive module (stage). */
export type UnlockMode = "auto" | "manual";
export type ScoreRule = "highest" | "average" | "latest";

export interface UnlockResult {
  unlocked: number;
  skipped: number;
  /** "Next locked stage" targets that were AI rounds the caller (not TPO Head) can't unlock. */
  skipped_ai: number;
}

export interface StudentAttemptRow {
  id: string;
  no: number;
  started_at: string;
  finished_at: string | null;
  score: number | null;
  status: string;
  /** Counts against the budget (started after the latest reset). */
  counted: boolean;
  /** SR 39 proctoring (test stages only): app switches, the event log, and why it was submitted. */
  violation_count?: number;
  violations?: ProctorViolation[];
  submit_reason?: SubmitReason | null;
  /** SR 17 — coding / SQL answers with their per-test results (test stages only). */
  code_answers?: CodeAnswer[];
}
/** One logged proctoring event (SR 39). Only `app_switch` counts toward the stage limit. */
export interface ProctorViolation {
  type: "app_switch" | "paste_blocked";
  at: string;
  away_sec?: number;
}
export type SubmitReason = "manual" | "timeout" | "violations";
export interface StudentStageAttempts {
  stage_key: string;
  kind: DriveModuleKind;
  manual_unlock: boolean;
  score_rule: ScoreRule;
  attempts_allowed: number | null;
  attempts_used: number;
  /** SR 39: auto-submit limit for test stages (0 = log only); null for AI/manual stages. */
  max_violations?: number | null;
  status: string;
  score: number | null;
  unlock: { reason: string; by: string | null; at: string } | null;
  resets: { reason: string; by: string | null; at: string }[];
  attempts: StudentAttemptRow[];
}
export interface StudentAttempts {
  student_id: string;
  name: string;
  roll: string;
  /** Caller may unlock/reset AI rounds (TPO Head). */
  can_manage_ai: boolean;
  stages: StudentStageAttempts[];
}

/** SR 54: "mock" = a TPO Communication Practice test run as a drive stage. */
export type DriveModuleKind = "auto" | "ai" | "manual" | "mock";
/** SR 54: the communication test behind a mock stage (staff drive detail). */
export interface DriveModuleMockTest {
  id: string;
  name: string;
  status: "Draft" | "Published" | "Closed";
  question_count: number;
  time_limit_sec: number;
}

export interface DriveModule {
  id: string;
  tenant_id: string;
  drive_id: string;
  key: string;
  kind: DriveModuleKind;
  enabled: boolean;
  is_gate: boolean;
  gate_threshold: number;
  num_questions: number | null;
  time_min: number | null;
  /** Legacy mirror of bank_sources[0].bank_id. */
  bank_id: string | null;
  /** Banks the module draws from, with a question count each, in section order (SR 31/32). */
  bank_sources: BankSource[];
  attempts: number | null;
  mix_easy: number | null;
  mix_medium: number | null;
  mix_hard: number | null;
  auto_only: boolean;
  /** auto = opens when earlier gates are cleared; manual = admin unlocks per student (AI is always manual). */
  unlock_mode: UnlockMode;
  score_rule: ScoreRule;
  /** SR 39 proctoring: auto-submit after N app switches (0 = warn + log only). */
  max_violations: number;
  sort_order: number;
  /** Source test type (AI modules resolve their model/prompt/PDF config through it). */
  test_type_id: string | null;
  /** SR 17 — the stage has coding / SQL questions: students take it in the web app only. */
  web_only?: boolean;
  /** SR 54 — mock stages: the TPO Communication Practice test they run. */
  mock_interview_id?: string | null;
  mock_interview?: DriveModuleMockTest | null;
  created_at: string;
  updated_at: string;
}

/** Drive list row (+ derived stages/gates/registered). */
export interface DriveListItem {
  id: string;
  name: string;
  company: string;
  company_id: string | null;
  sou_event_id: string | null;
  type: "Graded" | "Practice";
  status: string;
  cgpa_min: number;
  threshold: number;
  eligible: string;
  eligible_count: number;
  registered: number;
  close_date: string | null;
  publish_from: string | null;
  visibility_ends: string | null;
  overall_time_on: boolean;
  overall_time_min: number | null;
  jd_attached: boolean;
  stages: string[];
  gates: Record<string, number>;
  created_at: string;
  updated_at: string;
}

/** Full drive detail (list row + JD + ordered modules + attached video ids). */
export interface DriveDetail extends DriveListItem {
  jd: JdFields;
  modules: DriveModule[];
  video_ids: string[];
}

export interface BankSource {
  bank_id: string;
  num_questions: number;
}

/** Something a module's banks can't supply (SR 12). */
export interface SupplyIssue {
  module: string;
  bank_id: string | null;
  bank_name: string | null;
  message: string;
}

/** One builder module in a create/update payload. */
export interface BuilderModulePayload {
  key: string;
  kind: DriveModuleKind;
  enabled?: boolean;
  is_gate?: boolean;
  gate_threshold?: number;
  num_questions?: number | null;
  time_min?: number | null;
  bank_id?: string | null;
  bank_sources?: BankSource[];
  attempts?: number | null;
  mix?: { easy: number; medium: number; hard: number } | null;
  auto_only?: boolean;
  unlock_mode?: UnlockMode;
  score_rule?: ScoreRule;
  max_violations?: number;
  sort_order?: number;
  test_type_id?: string | null;
  /** SR 54 — mock stages only. */
  mock_interview_id?: string | null;
}

export interface CreateDrivePayload {
  name: string;
  sou_event_id?: string | null;
  company?: string;
  company_id?: string | null;
  type?: "Graded" | "Practice";
  cgpa_min?: number;
  threshold?: number;
  eligible?: string;
  eligible_count?: number;
  close_date?: string | null;
  publish_from?: string | null;
  visibility_ends?: string | null;
  overall_time_on?: boolean;
  overall_time_min?: number | null;
  jd?: JdFields;
  jd_attached?: boolean;
  modules?: BuilderModulePayload[];
  audience?: { student_ids: string[]; excluded_ids: string[]; confirmed: boolean };
  video_ids?: string[];
  publish?: boolean;
}
export type UpdateDrivePayload = Partial<Omit<CreateDrivePayload, "audience" | "video_ids" | "publish">>;

export interface JdExtractResponse {
  fields: JdFields;
  confidence: Record<string, "High" | "Medium" | "Low">;
  overall: number;
}

export interface FunnelStage {
  key: string;
  name: string;
  count: number;
  pct: number;
}
export interface FunnelResponse {
  registered: number;
  derived: boolean;
  stages: FunnelStage[];
}

/** Drive detail overview — drive fields merged with the linked SOU posting (CTC / eligibility). */
export interface DriveOverview {
  sou_available: boolean;
  company: string | null;
  role: string | null;
  type: string;
  status: string;
  ctc: string | null;
  stipend: string | null;
  duration: string | null;
  bond_details: string | null;
  min_cgpa: number | null;
  max_backlogs: number | null;
  threshold: number;
  eligible_label: string | null;
  eligible_branches: string[];
  target_branches: string[];
  target_courses: string[];
  skill_requirements: string | null;
  location: string | null;
  registered: number;
  eligible_count: number;
}

export interface MatrixCell {
  stage: string;
  kind: DriveModuleKind;
  gate: number | null;
  state: string;
  label: string;
  /** Stage needs an admin unlock per student (every AI round + manual-unlock modules). */
  manual: boolean;
  /** The student holds an admin unlock on this stage. */
  unlocked: boolean;
}
export interface StageUnlockInfo {
  stage: string;
  reason: string;
  by: string | null;
  at: string;
}
export type MatrixBucket = "inprogress" | "cleared" | "dropped" | "notstarted";
export interface MatrixRow {
  student_id: string;
  name: string;
  roll: string;
  branch: string;
  cohort: string;
  cells: MatrixCell[];
  bucket: MatrixBucket;
  depth: number;
  cleared: string;
  statusLabel: string;
  granted: boolean;
  grantReason: string | null;
  unlocks: StageUnlockInfo[];
}
export interface MatrixResponse extends PrPaginated<MatrixRow> {
  bucket_counts: Record<string, number>;
  /** Distinct branches across the drive's registered students (for the Branch filter). */
  branches: string[];
}

export type EligBucket = "eligible" | "borderline" | "notEligible" | "decided";
export type EligAction = "approved" | "hold" | "reeval" | "rejected";
/** One module's score for a student in the eligibility breakdown. */
export interface EligStageScore {
  stage: string;
  score: number | null;
  status: string;
  gate: number | null;
}
export interface EligibilityRow {
  rank: number;
  student_id: string;
  name: string;
  roll: string;
  college: string;
  stream: string;
  batch: string;
  readiness: number;
  stage_scores: EligStageScore[];
  bucket: EligBucket;
  decision: EligAction | null;
}
export interface EligibilityResponse {
  type: string;
  threshold: number;
  stages: string[];
  gates: Record<string, number>;
  rows: EligibilityRow[];
  /** Whole-drive counts (KPIs) — not narrowed by search/branch. */
  bucket_counts: Record<string, number>;
  branches: string[];
  pagination: PrPagination;
}

export interface GradingQuestion {
  id: string;
  prompt: string;
  marks: number;
  answer: unknown;
  awarded: number | null;
}
export interface GradingModule {
  module_key: string;
  done: boolean;
  released: boolean;
  scores: Record<string, number>;
  questions_available: boolean;
  /** The student has a submitted attempt for this module's paper. */
  submitted?: boolean;
  /** Auto-scored part of the latest submitted attempt (test papers with written questions). */
  auto?: { earned: number; possible: number } | null;
  questions: GradingQuestion[];
}
export interface GradingRow {
  student_id: string;
  candidate_code: string;
  name: string | null;
  roll: string | null;
  status: "pending" | "graded";
  modules: GradingModule[];
}
export interface GradingResponse extends PrPaginated<GradingRow> {
  progress: { done_count: number; total: number; pending: number };
  note?: string;
}

export interface GdRosterRow {
  student_id: string;
  name: string;
  roll: string;
  branch: string;
  scores: Record<string, number>;
  absent: boolean;
  notes: string | null;
}

export interface DriveVideoRow {
  id: string;
  video_id: string;
  title: string | null;
  duration: string | null;
  url: string | null;
  clicks: number;
  watched: number;
  pct: number;
}
export interface DriveVideosResponse {
  data: DriveVideoRow[];
  summary: { attached: number; opens: number; watch_throughs: number; avg_reach: number };
}

export const driveService = {
  list: (params: { page?: number; limit?: number; search?: string; type?: string; status?: string } = {}) =>
    apiClient.get<PrPaginated<DriveListItem>>(`/pr/drives${toQuery(params)}`).then((r) => unwrap(r, "Failed to load drives")),
  get: (id: string) =>
    apiClient.get<DriveDetail>(`/pr/drives/${id}`).then((r) => unwrap(r, "Failed to load drive")),
  create: (body: CreateDrivePayload) =>
    apiClient.post<DriveDetail & { supply_warnings?: SupplyIssue[] }>("/pr/drives", body).then((r) => unwrap(r, "Failed to create drive")),
  update: (id: string, body: UpdateDrivePayload) =>
    apiClient.put<DriveDetail & { supply_warnings?: SupplyIssue[] }>(`/pr/drives/${id}`, body).then((r) => unwrap(r, "Failed to update drive")),
  /** What the modules' banks can't supply (SR 12) — the builder's live check. */
  checkSupply: (modules: BuilderModulePayload[]) =>
    apiClient.post<{ issues: SupplyIssue[] }>("/pr/drives/check-supply", { modules }).then((r) => unwrap(r, "Failed to check question supply").issues),
  duplicate: (id: string) =>
    apiClient.post<DriveDetail>(`/pr/drives/${id}/duplicate`, {}).then((r) => unwrap(r, "Failed to duplicate drive")),
  close: (id: string) =>
    apiClient.post<DriveDetail>(`/pr/drives/${id}/close`, {}).then((r) => unwrap(r, "Failed to close drive")),
  extractJd: (body: { text?: string; sou_event_id?: string }) =>
    apiClient.post<JdExtractResponse>("/pr/drives/jd/extract", body).then((r) => unwrap(r, "Failed to extract JD")),
  getFunnel: (id: string) =>
    apiClient.get<FunnelResponse>(`/pr/drives/${id}/funnel`).then((r) => unwrap(r, "Failed to load funnel")),
  getOverview: (id: string) =>
    apiClient.get<DriveOverview>(`/pr/drives/${id}/overview`).then((r) => unwrap(r, "Failed to load drive overview")),
  getStudentsMatrix: (id: string, params: { page?: number; limit?: number; search?: string; bucket?: string; branch?: string } = {}) =>
    apiClient.get<MatrixResponse>(`/pr/drives/${id}/students${toQuery(params)}`).then((r) => unwrap(r, "Failed to load students")),
  /** Unlock `stage_key` (or, when omitted, each student's next locked stage) for students. */
  unlockStages: (id: string, body: { student_ids: string[]; stage_key?: string | null; reason: string }) =>
    apiClient.post<UnlockResult>(`/pr/drives/${id}/students/unlock`, body).then((r) => unwrap(r, "Failed to unlock")),
  revokeUnlock: (id: string, studentId: string, stageKey: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/drives/${id}/students/${studentId}/unlock/${encodeURIComponent(stageKey)}`).then((r) => unwrap(r, "Failed to revoke unlock")),
  resetAttempts: (id: string, studentId: string, stageKey: string, body: { reason: string }) =>
    apiClient.post<{ id: string; reset_at: string }>(`/pr/drives/${id}/students/${studentId}/stages/${encodeURIComponent(stageKey)}/reset-attempts`, body).then((r) => unwrap(r, "Failed to reset attempts")),
  getStudentAttempts: (id: string, studentId: string) =>
    apiClient.get<StudentAttempts>(`/pr/drives/${id}/students/${studentId}/attempts`).then((r) => unwrap(r, "Failed to load attempts")),
  getEligibility: (id: string, params: { bucket?: string; search?: string; branch?: string; page?: number; limit?: number } = {}) =>
    apiClient.get<EligibilityResponse>(`/pr/drives/${id}/eligibility${toQuery(params)}`).then((r) => unwrap(r, "Failed to load eligibility")),
  decideEligibility: (id: string, studentId: string, body: { action: EligAction }) =>
    apiClient.put<unknown>(`/pr/drives/${id}/eligibility/${studentId}`, body).then((r) => unwrap(r, "Failed to record decision")),
  getGrading: (
    id: string,
    params: { page?: number; limit?: number; search?: string; status?: string; module?: string; blind?: boolean } = {},
  ) => {
    // z.coerce.boolean() on the server treats any non-empty string as true, so send `blind` only when true.
    const { blind, ...rest } = params;
    return apiClient
      .get<GradingResponse>(`/pr/drives/${id}/grading${toQuery({ ...rest, blind: blind ? "true" : undefined })}`)
      .then((r) => unwrap(r, "Failed to load grading"));
  },
  submitGrading: (id: string, studentId: string, moduleKey: string, body: { scores: Record<string, number> }) =>
    apiClient.post<unknown>(`/pr/drives/${id}/grading/${studentId}/${encodeURIComponent(moduleKey)}/submit`, body).then((r) => unwrap(r, "Failed to submit grading")),
  reopenGrading: (id: string, studentId: string, moduleKey: string) =>
    apiClient.post<unknown>(`/pr/drives/${id}/grading/${studentId}/${encodeURIComponent(moduleKey)}/reopen`, {}).then((r) => unwrap(r, "Failed to reopen grading")),
  releaseGrading: (id: string) =>
    apiClient.post<{ released: number }>(`/pr/drives/${id}/grading/release`, {}).then((r) => unwrap(r, "Failed to release scores")),
  getGdRoster: (id: string) =>
    apiClient.get<{ data: GdRosterRow[] }>(`/pr/drives/${id}/gd-roster`).then((r) => unwrap(r, "Failed to load GD roster").data),
  upsertGdScore: (id: string, studentId: string, body: { scores: Record<string, number>; absent: boolean; notes?: string | null }) =>
    apiClient.post<unknown>(`/pr/drives/${id}/gd/${studentId}`, body).then((r) => unwrap(r, "Failed to save GD score")),
  getVideos: (id: string) =>
    apiClient.get<DriveVideosResponse>(`/pr/drives/${id}/videos`).then((r) => unwrap(r, "Failed to load videos")),
};

// ============================ AI Voice Interviews ============================

export interface InterviewSessionRow {
  id: string;
  drive_id: string;
  module_key: string;
  student_id: string;
  student_name: string | null;
  enrollment_number: string | null;
  attempt_no: number;
  status: "created" | "active" | "completed" | "scored" | "expired" | "failed";
  /** Batch F — language the interview ran in (e.g. hi-IN); null for older sessions. */
  language?: string | null;
  model_used: string | null;
  duration_sec: number | null;
  score: number | null;
  started_at: string | null;
  created_at: string;
}

/** Interview languages (Batch F) — mirrors backend shared/interview-languages.ts. */
export const INTERVIEW_LANGUAGES: { code: string; label: string }[] = [
  { code: "en-IN", label: "English" },
  { code: "hi-IN", label: "Hindi" },
  { code: "gu-IN", label: "Gujarati" },
  { code: "mr-IN", label: "Marathi" },
  { code: "ta-IN", label: "Tamil" },
  { code: "te-IN", label: "Telugu" },
  { code: "kn-IN", label: "Kannada" },
  { code: "bn-IN", label: "Bengali" },
  { code: "pa-IN", label: "Punjabi" },
  { code: "ml-IN", label: "Malayalam" },
];
export const DEFAULT_INTERVIEW_LANGUAGES = ["en-IN", "hi-IN", "gu-IN"];
export const interviewLanguageLabel = (code: string | null | undefined) => INTERVIEW_LANGUAGES.find((l) => l.code === code)?.label ?? code ?? "English";

export interface InterviewTranscriptTurn {
  role: "interviewer" | "candidate";
  text: string;
  ts?: number;
}

export interface InterviewScoreBreakdown {
  communication: number;
  technical_accuracy: number;
  confidence: number;
  relevance: number;
  overall: number;
  summary: string;
  strengths: string[];
  improvements: string[];
}

export interface InterviewSessionDetail {
  id: string;
  drive_id: string;
  module_key: string;
  student_id: string;
  student_name: string | null;
  enrollment_number: string | null;
  attempt_no: number;
  status: InterviewSessionRow["status"];
  /** Batch F — language the interview ran in. */
  language?: string | null;
  started_at: string | null;
  ends_at: string;
  ended_at: string | null;
  duration_sec: number | null;
  model_used: string | null;
  score: number | null;
  score_breakdown: InterviewScoreBreakdown | null;
  scored_at: string | null;
  transcript: InterviewTranscriptTurn[];
  config: {
    model: string | null;
    /** Batch F — language the interview ran in. */
    language?: string | null;
    time_min: number | null;
    max_turns: number | null;
    admin_prompt: string | null;
    /** Whether the drive JD was in the interviewer's context (false on older sessions). */
    jd_used?: boolean;
    /** Which resume the interviewer saw (null on sessions from before resumes were used). */
    resume?: InterviewResumeMeta | null;
    mandatory_count?: number;
  };
}

export interface InterviewResumeMeta {
  source: "application" | "default" | "none";
  id: string | null;
  name: string | null;
  chars: number;
  reason?: string;
}

// ============================ AI prompt library ============================

export type PromptCategory = "hr" | "technical" | "communication" | "other";

export interface PromptTemplate {
  id: string;
  name: string;
  category: PromptCategory;
  body: string;
  is_builtin: boolean;
  created_by_name: string | null;
  created_at: string | null;
  updated_at: string | null;
  /** Author or TPO Head — may edit / delete (never for built-ins). */
  can_manage: boolean;
}

export const promptTemplateService = {
  list: () => apiClient.get<{ data: PromptTemplate[] }>("/pr/prompt-templates").then((r) => unwrap(r, "Failed to load prompt library").data),
  create: (body: { name: string; category: PromptCategory; body: string }) =>
    apiClient.post<PromptTemplate>("/pr/prompt-templates", body).then((r) => unwrap(r, "Failed to save prompt")),
  update: (id: string, body: Partial<{ name: string; category: PromptCategory; body: string }>) =>
    apiClient.put<PromptTemplate>(`/pr/prompt-templates/${id}`, body).then((r) => unwrap(r, "Failed to update prompt")),
  remove: (id: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/prompt-templates/${id}`).then((r) => unwrap(r, "Failed to delete prompt")),
};

export const interviewService = {
  list: (params: { drive_id?: string; module_key?: string; student_id?: string; status?: string; search?: string; page?: number; limit?: number } = {}) =>
    apiClient
      .get<PrPaginated<InterviewSessionRow>>(`/pr/interviews${toQuery(params)}`)
      .then((r) => unwrap(r, "Failed to load interview sessions")),
  get: (id: string) =>
    apiClient.get<InterviewSessionDetail>(`/pr/interviews/${id}`).then((r) => unwrap(r, "Failed to load interview session")),
  rescore: (id: string) =>
    apiClient
      .post<{ success: boolean; score: number }>(`/pr/interviews/${id}/rescore`, {})
      .then((r) => unwrap(r, "Failed to rescore interview")),
};

// ============================ Assessments ============================

export interface AssessmentListItem {
  id: string;
  name: string;
  drive_id: string | null;
  module_key: string | null;
  duration_min: number;
  cutoff: number;
  sections_count: number;
  attempts_count: number;
  created_at: string;
  updated_at: string;
}
export interface AssessmentQuestionInput {
  source_question_id?: string | null;
  family: string;
  eval?: "auto" | "ai" | "manual";
  prompt: string;
  marks?: number;
  config?: Record<string, unknown>;
  sort_order?: number;
}
export interface AssessmentSectionInput {
  name: string;
  sort_order?: number;
  questions?: AssessmentQuestionInput[];
}
export interface CreateAssessmentPayload {
  name: string;
  drive_id?: string | null;
  module_key?: string | null;
  duration_min?: number;
  cutoff?: number;
  /** SR 39 proctoring: auto-submit after N app switches (0 = warn + log only). */
  max_violations?: number;
  sections: AssessmentSectionInput[];
}
export interface AssessmentDefinition {
  id: string;
  name: string;
  duration_min: number;
  cutoff: number;
  sections: {
    name: string;
    questions: { id: string; family: string; eval: string; prompt: string; marks: number; config: Record<string, unknown> }[];
  }[];
  total_marks: number;
}
export interface AttemptResult {
  attempt_id: string;
  earned: number;
  possible: number;
  pct: number;
  band: string;
  passed: boolean;
  cutoff: number;
  auto_n: number;
  correct_n: number;
  ai_n: number;
  review_n: number;
  has_pending: boolean;
  sections: { name: string; earned: number; possible: number; pct: number }[];
}

export const assessmentService = {
  list: (params: { drive_id?: string; module_key?: string } = {}) =>
    apiClient.get<{ data: AssessmentListItem[] }>(`/pr/assessments${toQuery(params)}`).then((r) => unwrap(r, "Failed to load assessments").data),
  create: (body: CreateAssessmentPayload) =>
    apiClient.post<{ id: string; name: string }>("/pr/assessments", body).then((r) => unwrap(r, "Failed to create assessment")),
  getDefinition: (id: string) =>
    apiClient.get<AssessmentDefinition>(`/pr/assessments/${id}`).then((r) => unwrap(r, "Failed to load assessment")),
  startAttempt: (id: string) =>
    apiClient.post<{ attempt_id: string }>(`/pr/assessments/${id}/attempts`, {}).then((r) => unwrap(r, "Failed to start attempt")),
  submitAttempt: (id: string, attemptId: string, body: { responses: Record<string, unknown> }) =>
    apiClient.post<AttemptResult>(`/pr/assessments/${id}/attempts/${attemptId}/submit`, body).then((r) => unwrap(r, "Failed to submit attempt")),
  getAttemptResult: (attemptId: string) =>
    apiClient.get<AttemptResult>(`/pr/assessments/attempts/${attemptId}`).then((r) => unwrap(r, "Failed to load result")),
  /** SR 17 — re-run the code grading of an attempt whose coding answers could not be graded. */
  regradeCode: (attemptId: string) =>
    apiClient.post<{ regraded: number; graded: number; pct: number; status: string }>(`/pr/assessments/attempts/${attemptId}/regrade-code`, {}).then((r) => unwrap(r, "Re-grading failed")),
};

// ============================ SOU shared reads ============================
// Campus-drive picker (SOU events) + drive audience selector (local students). Both are served by the
// PlaceReady backend under /pr/sou/* and are staff-gated there (students 403).

export interface SouEvent {
  id: string;
  title: string;
  type: string;
  date: string | null;
  venue: string | null;
  company: { id: string; name: string } | null;
  /** `type` = the posting's posting-type master value (SOU flattens it). */
  posting: { id: string; title: string; type?: string } | null;
}
/** SOU posting-type master (Masters → posting_type), used to filter campus drives (SR 45). */
export interface SouPostingType {
  id: string;
  value: string;
}
export interface SouStudent {
  student_id: string;
  full_name: string;
  enrollment_number: string;
  roll_number?: string;
  branch: string | null;
  department: string | null;
  institute_name: string | null;
  course_name?: string | null;
  batch_year: string | null;
  academicProfile: { cgpa: number | null } | null;
  verificationStatus?: string;
}

export const souSharedService = {
  /** Campus-drive events — proxied from SOU by the PlaceReady backend (service-account). Paginated. */
  listEvents: (params: { page?: number; limit?: number; search?: string; type?: string; posting_type_master_id?: string } = {}) =>
    apiClient.get<PrPaginated<SouEvent>>(`/pr/sou/events${toQuery(params)}`).then((r) => unwrap(r, "Failed to load campus drives")),
  /** Active SOU posting types — the Create Drive "Posting Type / Program" filter (SR 45). */
  listPostingTypes: () =>
    apiClient
      .get<{ data: SouPostingType[] }>(`/pr/sou/posting-types`)
      .then((r) => unwrap(r, "Failed to load posting types").data),
  /** Global SOU admin students roster. Paginated; supports search. */
  listAdminStudents: (
    params: { page?: number; limit?: number; search?: string; batch?: string; min_cgpa?: number; verification_status?: string } = {},
  ) => apiClient.get<PrPaginated<SouStudent>>(`/pr/sou/students${toQuery(params)}`).then((r) => unwrap(r, "Failed to load students")),
  /** Students ENROLLED to a specific SOU campus drive (event's assigned students). The drive audience pool. */
  listEventStudents: (eventId: string) =>
    apiClient.get<PrPaginated<SouStudent>>(`/pr/sou/events/${eventId}/students`).then((r) => unwrap(r, "Failed to load enrolled students")),
};

// ============================ Readiness (Phase 2) ============================

export interface PillarScore {
  score: number;
  weight: number;
  count: number;
}
export interface ReadinessCollege {
  institute: string;
  count: number;
  avg: number;
  band_mix: Record<string, number>;
}
export interface ReadinessOverview {
  total_assessed: number;
  avg_overall: number;
  band_mix: Record<string, number>;
  pillar_avg: { label: string; avg: number }[];
  colleges: ReadinessCollege[];
  branches: { branch: string; count: number; avg: number }[];
  /** Faculty with no institute/course/branch assigned (sees no students). */
  scope_empty?: boolean;
}
export interface ReadinessStudentRow {
  student_id: string;
  name: string;
  roll: string;
  institute: string;
  course: string;
  branch: string;
  batch: string;
  cgpa: number | null;
  overall: number;
  band: string;
  pillars: Record<string, PillarScore>;
}
export interface ReadinessStudentDetail {
  student: { name: string; roll: string; institute: string; course: string; branch: string; batch: string; cgpa: number | null };
  overall: number;
  band: string;
  stages_total: number;
  drives_total: number;
  pillars: { label: string; score: number; weight: number; count: number }[];
  stages: { stage_key: string; pillar: string; status: string; score: number | null; drive: string }[];
}

export const readinessService = {
  /** Tenant readiness overview — band mix, pillar averages, cross-college comparison. */
  getOverview: () =>
    apiClient.get<ReadinessOverview>("/pr/readiness/overview").then((r) => unwrap(r, "Failed to load readiness overview")),
  /** Readiness roster (paginated) with search + band/institute filters. */
  getStudents: (params: { page?: number; limit?: number; search?: string; band?: string; institute?: string; course?: string; branch?: string } = {}) =>
    apiClient
      .get<PrPaginated<ReadinessStudentRow>>(`/pr/readiness/students${toQuery(params)}`)
      .then((r) => unwrap(r, "Failed to load students")),
  /** One student's readiness — weighted pillars + per-stage contributions. */
  getStudent: (studentId: string) =>
    apiClient.get<ReadinessStudentDetail>(`/pr/readiness/students/${studentId}`).then((r) => unwrap(r, "Failed to load student readiness")),
};

// ============================ Reports (Employability) ============================

export interface ReportAiScores {
  communication: number | null;
  technical_accuracy: number | null;
  confidence: number | null;
  relevance: number | null;
  overall: number | null;
  note: string | null;
}
export interface ReportCard {
  student_id: string;
  roll: string;
  name: string;
  institute: string;
  course: string;
  branch: string;
  batch: string;
  cgpa: number | null;
  overall: number;
  band: string;
  at_risk: boolean;
  pillars: Record<string, number>;
  stages_total: number;
  drives_total: number;
  ai: ReportAiScores | null;
  drive_eligibility: { readiness_avg: number; bucket: "eligible" | "borderline" | "notEligible" } | null;
  summary: string;
  passing_year: number | null;
  rank: number;
  ahead_pct: number;
  written: number | null;
  live: number | null;
  stages: Record<string, number | null>;
  rounds: ReportRound[];
  skills: TestSkills[];
  ai_summary: (StudentAiSummary & { generated_at: string }) | null;
  /** "What to work on" — AI actions when generated, else rule-based. */
  work_on: { title: string; detail: string }[];
}
/** One interview / GD round with rubric dimensions as /10. */
export interface ReportRound {
  stage_key: string;
  kind: "ai" | "gd";
  drive_id: string;
  score: number | null;
  dims: { label: string; score10: number }[];
  summary: string | null;
  strengths: string[];
  improvements: string[];
}
export interface SkillScore {
  skill: string;
  earned: number;
  possible: number;
  pct: number;
  weak: boolean;
}
export interface TestSkills {
  test: string;
  drive_id: string | null;
  earned: number;
  possible: number;
  pct: number;
  skills: SkillScore[];
}
export interface CohortSkill {
  test: string;
  skill: string;
  students: number;
  mean_pct: number;
  weak_students: number;
}
export interface StudentAiSummary {
  verdict: string;
  swot: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] };
  work_on: { title: string; detail: string }[];
  observation: string;
}
export interface DriveAiSummary {
  summary: string;
  highlights: string[];
  risks: string[];
  recommendations: { title: string; detail: string }[];
}
export interface ReportGroupStat {
  n: number;
  mean: number;
  median: number;
  at_risk_pct: number;
  weakest_pillar: string | null;
}
export interface ReportRecommendation {
  title: string;
  why: string;
  actions: string[];
}
export interface EmployabilityReport {
  meta: {
    generated_at: string;
    scope: { institute: string | null; course: string | null; branch: string | null; batch: string | null; passing_year: number | null; drive_id: string | null };
    scope_label: string;
    scope_empty: boolean;
    drive: { id: string; name: string; company: string; threshold: number; type: string } | null;
    counts: { in_scope: number; assessed: number; not_assessed: number; not_assessed_total: number; meets_drive_cutoff: number | null };
    pillar_weights: { label: string; weight: number }[];
    bands: { band: string; min: number }[];
    at_risk_definition: string;
    score_basis: string;
  };
  pillars: string[];
  stage_keys: { key: string; pillar: string }[];
  report_cards: ReportCard[];
  detailed: { student_id: string; roll: string; name: string; institute: string; branch: string; stages: Record<string, number | null>; ai: ReportAiScores | null }[];
  cohort: {
    n: number;
    mean: number | null;
    median: number | null;
    at_risk: number;
    at_risk_pct: number;
    band_mix: { band: string; count: number; pct: number }[];
    pillar_means: { label: string; mean: number; n: number; weight: number }[];
    by_branch: ({ branch: string } & ReportGroupStat)[];
    by_institute: ({ institute: string } & ReportGroupStat)[];
    histogram_deciles: { bucket: string; count: number }[];
    histogram_bands: { bucket: string; band: string; count: number }[];
    skills: CohortSkill[];
  };
  analysis: {
    risk_by_pillar: { label: string; n: number; pct_lt41: number; pct_41_60: number; pct_61_75: number; pct_ge76: number }[];
    written_vs_live: { definition: string; test_mean: number | null; live_mean: number | null; gap: number | null; r: number | null; n: number };
    correlations: { a: string; b: string; r: number | null; n: number; indicative: boolean }[];
    cgpa_vs_overall: { r: number | null; n: number; indicative: boolean };
    recommendations: ReportRecommendation[];
  };
  ai_drive_summary: (DriveAiSummary & { generated_at: string }) | null;
  not_assessed: { roll: string; name: string; institute: string; course: string; branch: string; batch: string; reason: string }[];
}
export interface EmployabilityReportParams {
  institute?: string;
  course?: string;
  branch?: string;
  batch?: string;
  passing_year?: number;
  drive_id?: string;
  /** SR 47/50: with no drive_id, cohort = students registered to drives of this program. */
  academic_year?: string;
  posting_type_id?: string;
  purpose?: "preview" | "download";
}
export interface PracticeReportParams extends Omit<EmployabilityReportParams, "drive_id" | "academic_year" | "posting_type_id"> {
  category?: string;
}
/** A drive with its program, for the Drive-report Academic Year → Posting Type → Drive cascade. */
export interface ReportDriveOption {
  id: string;
  name: string;
  company: string;
  type: string;
  status: string;
  academic_year: string | null;
  posting_type_id: string | null;
  posting_type: string | null;
}
export interface ReportFilters {
  batches: string[];
  passing_years: number[];
  practice_categories: string[];
  scope_empty: boolean;
}
export interface PracticeStudentRow {
  student_id: string;
  roll: string;
  name: string;
  institute: string;
  course: string;
  branch: string;
  batch: string;
  passing_year: number | null;
  active: boolean;
  tests_attempted: number;
  tests_unique: number;
  best_pct: number | null;
  avg_pct: number | null;
  by_category: Record<string, { attempts: number; best: number }>;
  mocks_started: number;
  mocks_submitted: number;
  mocks_reviewed: number;
  mock_avg: number | null;
  videos_watched: number;
  videos_completed: number;
  last_activity_at: string | null;
  skills: TestSkills[];
}
export interface PracticeReport {
  meta: { generated_at: string; scope_label: string; scope_empty: boolean; note: string; scope: Record<string, string | number | null> };
  cohort: {
    students: number;
    active: number;
    tests: { attempts: number; students: number; mean_pct: number | null; by_category: { category: string; attempts: number; students: number; mean_best_pct: number | null }[] };
    mocks: { sessions: number; submitted: number; reviewed: number; mean_score: number | null; students: number };
    videos: { students: number; views: number; completed: number; top: { video_id: string; title: string; viewers: number; completed: number }[] };
    skills: CohortSkill[];
  };
  students: PracticeStudentRow[];
  attempts: { roll: string; name: string; branch: string; test: string; category: string; pct: number; band: string | null; submitted_at: string | null }[];
  mocks: { roll: string; name: string; branch: string; interview: string; status: string; score: number | null; submitted_at: string | null; reviewed_at: string | null }[];
}
export interface HistoryAttempt {
  type: "test" | "interview" | "gd" | "grading" | "mock";
  label: string;
  attempt_no: number | null;
  at: string | null;
  status: string;
  score: number | null;
  band?: string | null;
  passed?: boolean | null;
  breakdown?: Record<string, unknown> | null;
  transcript?: { role: string; text: string }[];
  duration_sec?: number | null;
  notes?: string | null;
  violation_count?: number;
  violations?: ProctorViolation[];
  submit_reason?: SubmitReason | null;
}
export interface StudentHistory {
  generated_at: string;
  student: {
    student_id: string;
    name: string;
    roll: string;
    institute: string;
    course: string;
    branch: string;
    batch: string;
    passing_year: number | null;
    cgpa: number | null;
    email: string | null;
    mobile: string | null;
    gender: string | null;
    program: string | null;
    semester: string | null;
    spi: number | null;
    cpi: number | null;
    attendance_pct: number | null;
    skills: string[];
    joined_at: string;
  };
  readiness: {
    overall: number;
    band: string;
    stages_total: number;
    drives_total: number;
    computed_at: string | null;
    pillars: { label: string; score: number; weight: number; count: number }[];
    history: { at: string; overall: number; band: string }[];
  };
  drives: {
    drive_id: string;
    name: string;
    company: string;
    type: string;
    status: string;
    threshold: number;
    registered_at: string | null;
    excluded: boolean;
    stages: { stage_key: string; kind: string | null; pillar: string; score_rule: string | null; attempts_allowed: number | null; is_gate: boolean; status: string; score: number | null; attempts: HistoryAttempt[] }[];
    skills: TestSkills[];
  }[];
  mocks: {
    interview: string;
    practice: boolean;
    drive: string | null;
    status: string;
    started_at: string;
    submitted_at: string | null;
    reviewed_at: string | null;
    reviewed_by: string | null;
    score: number | null;
    answers: number;
    comments: { body: string; author: string | null; at: string; on_answer: boolean }[];
  }[];
  practice: {
    attempts: { test: string; category: string; pct: number | null; band: string | null; passed: boolean | null; at: string | null; violation_count?: number; submit_reason?: SubmitReason | null }[];
    videos: { title: string; duration: string | null; progress_pct: number; completed: boolean; views: number; last_viewed_at: string }[];
    skills: TestSkills[];
  };
  skills: TestSkills[];
  ai_summary: { content: StudentAiSummary; generated_at: string; model: string } | null;
}
export interface AiSummaryJob {
  id: string;
  status: "running" | "done" | "failed";
  total: number;
  done: number;
  cached: number;
  failed: number;
  error: string | null;
}
export interface AiSummaryStatus {
  students: number;
  fresh: number;
  stale: number;
  missing: number;
  drive: "fresh" | "stale" | "missing";
}

type Q = Record<string, string | number | undefined>;

/** Download an authenticated PDF and hand it to the browser as a file. Returns the filename. */
async function downloadPdf(path: string, fallbackName: string): Promise<string> {
  const res = await apiClient.getBlob(path);
  if (res.error || res.status !== 200) unwrap({ data: res.body as never, error: res.error ?? "Download failed", status: res.status }, "Download failed");
  const name = res.filename ?? fallbackName;
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return name;
}

export const reportsService = {
  /** Dropdown options: batches, passing years, practice categories (scoped to the caller). */
  filters: () => apiClient.get<ReportFilters>("/pr/reports/employability/filters").then((r) => unwrap(r, "Failed to load report filters")),
  /** Every drive with its academic year + posting type (backfills older drives from SOU). */
  driveOptions: () =>
    apiClient
      .get<{ data: ReportDriveOption[] }>("/pr/reports/employability/drive-options")
      .then((r) => unwrap(r, "Failed to load drives").data),
  /** The full Campus Employability Report payload for a scope (preview = no audit row). */
  employability: (params: EmployabilityReportParams = {}) =>
    apiClient
      .get<EmployabilityReport>(`/pr/reports/employability${toQuery(params as Q)}`)
      .then((r) => unwrap(r, "Failed to build the employability report")),
  /** PDF: cohort pages, individual cards, or both; `student_id` = one student's card. */
  employabilityPdf: (params: Omit<EmployabilityReportParams, "purpose"> & { mode?: "cohort" | "cards" | "full"; student_id?: string }) =>
    downloadPdf(`/pr/reports/employability/pdf${toQuery(params as Q)}`, "employability-report.pdf"),
  practice: (params: PracticeReportParams = {}) =>
    apiClient.get<PracticeReport>(`/pr/reports/practice${toQuery(params as Q)}`).then((r) => unwrap(r, "Failed to build the practice report")),
  practicePdf: (params: Omit<PracticeReportParams, "purpose"> = {}) => downloadPdf(`/pr/reports/practice/pdf${toQuery(params as Q)}`, "practice-report.pdf"),
  studentHistory: (studentId: string) =>
    apiClient.get<StudentHistory>(`/pr/reports/students/${studentId}/history`).then((r) => unwrap(r, "Failed to load student history")),
  studentHistoryPdf: (studentId: string) => downloadPdf(`/pr/reports/students/${studentId}/history/pdf`, "student-history.pdf"),
  /** Start generating AI summaries for the report scope (missing/stale only unless force). */
  startAiSummaries: (body: Omit<EmployabilityReportParams, "purpose"> & { student_ids?: string[]; force?: boolean }) =>
    apiClient.post<AiSummaryJob>("/pr/reports/ai-summaries", body).then((r) => unwrap(r, "Failed to start AI summaries", [202])),
  aiSummaryJob: (jobId: string) => apiClient.get<AiSummaryJob>(`/pr/reports/ai-summaries/jobs/${jobId}`).then((r) => unwrap(r, "Failed to load AI summary progress")),
  aiSummaryStatus: (params: Omit<EmployabilityReportParams, "purpose"> = {}) =>
    apiClient.get<AiSummaryStatus>(`/pr/reports/ai-summaries/status${toQuery(params as Q)}`).then((r) => unwrap(r, "Failed to load AI summary status")),
};

// ============================ Nudges (Phase 5) ============================

export type NudgeCohort =
  | "all"
  | "at_risk"
  | "placement_ready"
  | "job_ready"
  | "gate_pending"
  | "failed_stage"
  | "not_started";
/** Composite audience: every field is an optional filter, combined by intersection (AND). */
export interface NudgeAudience {
  cohort: NudgeCohort;
  institute?: string;
  course?: string;
  branch?: string;
  drive_id?: string; // a SOU campus-drive (event) id
}
export interface NudgeAudienceResult {
  count: number;
  label: string;
}
/** A SOU campus drive (event) selectable as a nudge audience source. */
export interface NudgeDrive {
  id: string;
  title: string;
  company: string | null;
}
export interface SentNudge {
  id: string;
  title: string | null;
  message: string;
  audience_kind: string;
  audience_label: string;
  recipient_count: number;
  read_count: number;
  created_at: string;
}

export const nudgeService = {
  /** Live reach preview for a candidate audience. */
  getAudience: (params: NudgeAudience) =>
    apiClient
      .get<NudgeAudienceResult>(
        `/pr/nudges/audience${toQuery({
          cohort: params.cohort,
          institute: params.institute,
          course: params.course,
          branch: params.branch,
          drive_id: params.drive_id,
        } as Record<string, string | undefined>)}`,
      )
      .then((r) => unwrap(r, "Failed to compute reach")),
  /** SOU campus drives usable as an audience source. */
  listDrives: () =>
    apiClient.get<{ data: NudgeDrive[] }>("/pr/nudges/drives").then((r) => unwrap(r, "Failed to load drives").data),
  /** Compose + send an in-app nudge. */
  send: (body: { title?: string; message: string; audience: NudgeAudience }) =>
    apiClient.post<{ id: string; recipient_count: number }>("/pr/nudges", body).then((r) => unwrap(r, "Failed to send nudge")),
  /** Staff "Sent" list (paginated). */
  listSent: (params: { page?: number; limit?: number; search?: string } = {}) =>
    apiClient.get<PrPaginated<SentNudge>>(`/pr/nudges${toQuery(params)}`).then((r) => unwrap(r, "Failed to load sent nudges")),
};

// ============================ CRM cascade (institute → course → branch) ============================

export interface CrmOption {
  id: number;
  name: string;
}

export const crmService = {
  getInstitutes: () =>
    apiClient.get<{ data: CrmOption[] }>("/pr/crm/institutes").then((r) => unwrap(r, "Failed to load institutes").data),
  getCourses: (instituteId: number | string) =>
    apiClient.get<{ data: CrmOption[] }>(`/pr/crm/courses?institute_id=${encodeURIComponent(String(instituteId))}`).then((r) => unwrap(r, "Failed to load courses").data),
  getBranches: (courseId: number | string) =>
    apiClient.get<{ data: CrmOption[] }>(`/pr/crm/branches?course_id=${encodeURIComponent(String(courseId))}`).then((r) => unwrap(r, "Failed to load branches").data),
};

// ============================ Mock Interviews (Phase 6) ============================

export type MockInterviewType = "practice" | "communication";
export interface MockInterview {
  id: string;
  name: string;
  /** SR 54: practice (Practice tab) | communication (TPO Communication Practice, added to a drive). */
  type: MockInterviewType;
  drive_id: string | null;
  /** The drive a communication test is a stage of. */
  drive: { id: string; name: string; company: string; status: string } | null;
  module_key: string;
  time_limit_sec: number;
  status: "Draft" | "Published" | "Closed";
  question_count: number;
  session_count: number;
  submitted_count: number;
  reviewed_count: number;
  created_at: string;
}
export interface MockSessionComment {
  id: string;
  body: string;
  author_name: string | null;
  answer_id?: string | null;
  created_at: string;
}
export interface MockSessionAnswer {
  id: string;
  question_id: string;
  prompt: string;
  media_url: string | null;
  media_kind: string;
  duration_sec: number | null;
  comments: MockSessionComment[];
}
export interface MockSessionRow {
  id: string;
  student_id: string;
  student_name: string;
  student_roll: string;
  status: string;
  /** SR 54: re-records of a drive-stage communication test (1, 2, …). */
  attempt_no: number;
  answer_count: number;
  /** One continuous video (current app) vs per-question clips (older builds). */
  has_video: boolean;
  question_count: number;
  overall_score: number | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
}
export interface MockSessionList {
  interview: { id: string; name: string };
  data: MockSessionRow[];
}
/** One question's part of a single-video session (seconds into the video, in the order the student answered). */
export interface MockSegment {
  no: number;
  question_id: string;
  prompt: string;
  start_sec: number;
  end_sec: number;
}
/** One rubric criterion (1–10; null until scored). The backend owns the list. */
export interface MockRubricItem {
  key: string;
  label: string;
  hint: string;
  score: number | null;
}
export type MockRubricScores = Record<string, number>;
export interface MockSessionDetail {
  id: string;
  interview: { id: string; name: string; drive_id: string | null; time_limit_sec: number };
  student: { id: string; name: string; roll: string; institute: string; course: string; branch: string };
  status: string;
  attempt_no: number;
  /** single_video = one continuous recording + segments; per_question = an older app build's clips (answers). */
  mode: "single_video" | "per_question";
  question_count: number;
  video_url: string | null;
  video_kind: string | null;
  duration_sec: number | null;
  segments: MockSegment[];
  rubric: MockRubricItem[];
  feedback: string | null;
  av_limited: boolean;
  overall_score: number | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  answers: MockSessionAnswer[];
}

/** Resolve a `/api/pr/media/...` path against the PlaceReady backend origin for use in <video src>. */
export function prMediaSrc(u?: string | null): string | undefined {
  if (!u) return undefined;
  if (/^https?:\/\//i.test(u)) return u;
  const base = (import.meta.env.VITE_PR_API_BASE_URL as string) || (import.meta.env.VITE_API_BASE_URL as string) || "";
  try {
    return new URL(base, window.location.origin).origin + u;
  } catch {
    return u;
  }
}

// ============================ Admin Governance (Phase 7) ============================

export interface FeatureFlags {
  voice_practice_enabled: boolean;
  ai_assessments_enabled: boolean;
  auto_jd_extract_enabled: boolean;
  notifications_send_enabled: boolean;
}
export interface SystemConfigData {
  feature_flags: FeatureFlags;
  retention: Record<string, string>;
  hosting: string;
}
export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  is_active?: boolean;
  designation?: string | null;
  institutes?: string[];
}
export interface AuditRow {
  id: string;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  target: string | null;
  target_type: string | null;
  reason: string | null;
  tier: string;
  meta: unknown;
  created_at: string;
}
export interface DeletionRow {
  id: string;
  student_id: string;
  student_label: string | null;
  reason: string;
  status: "requested" | "approved" | "rejected" | "executed";
  requested_at: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  executed_at: string | null;
}
export interface AdminDashboardData {
  kpis: { platform_users: number; pending_deletions: number; audit_events: number; fixed_roles: number };
  users_by_role: Record<string, number>;
  health: { database: string; service: string };
  recent_activity: AuditRow[];
}

export const configService = {
  get: () => apiClient.get<SystemConfigData>("/pr/config").then((r) => unwrap(r, "Failed to load configuration")),
  update: (feature_flags: Partial<FeatureFlags>) =>
    apiClient.put<SystemConfigData>("/pr/config", { feature_flags }).then((r) => unwrap(r, "Failed to update configuration")),
};

// ============================ SR 48: AI Round Approvals (Super Admin) ============================

export interface AiApprovalRow {
  drive_id: string;
  drive_name: string;
  company: string;
  student_id: string;
  name: string;
  enrollment: string;
  branch: string | null;
  stage_key: string;
  cleared_before: number;
  total_before: number;
  last_gate: { key: string; score: number | null } | null;
  registered_at: string;
  approved_by: string | null;
  approved_at: string | null;
  stage_status: string | null;
}

export interface AiApprovalList extends PrPaginated<AiApprovalRow> {
  counts: { pending: number; approved: number };
  drives: { id: string; name: string; company: string }[];
}

export type AiApprovalKey = Pick<AiApprovalRow, "drive_id" | "student_id" | "stage_key">;

/** Display labels for an AI round's stage status (AI Round Approvals page + Excel). */
export const AI_STAGE_STATUS_LABEL: Record<string, string> = {
  notStarted: "Not started",
  active: "In progress",
  passed: "Passed",
  completed: "Completed",
  failed: "Failed",
  pending_review: "Awaiting review",
};

export const aiApprovalService = {
  list: (params: { status: "pending" | "approved"; drive_id?: string; search?: string; page?: number; limit?: number }) =>
    apiClient.get<AiApprovalList>(`/pr/ai-approvals${toQuery(params)}`).then((r) => unwrap(r, "Failed to load AI round approvals")),
  approve: (items: AiApprovalKey[], reason?: string) =>
    apiClient.post<{ approved: number }>("/pr/ai-approvals/approve", { items, reason }).then((r) => unwrap(r, "Failed to approve")),
  revoke: (item: AiApprovalKey) =>
    apiClient.post<{ success: boolean; revoked: number }>("/pr/ai-approvals/revoke", item).then((r) => unwrap(r, "Failed to undo approval")),
};

export const adminService = {
  getDashboard: () => apiClient.get<AdminDashboardData>("/pr/admin/dashboard").then((r) => unwrap(r, "Failed to load dashboard")),
  getUsers: (params: { page?: number; limit?: number; role?: string; search?: string } = {}) =>
    apiClient.get<{ data: AdminUserRow[]; pagination: PrPagination | null }>(`/pr/admin/users${toQuery(params)}`).then((r) => unwrap(r, "Failed to load users")),
  getAudit: (params: { page?: number; limit?: number; search?: string; tier?: string } = {}) =>
    apiClient.get<PrPaginated<AuditRow>>(`/pr/admin/audit${toQuery(params)}`).then((r) => unwrap(r, "Failed to load audit log")),
  listDeletions: (params: { status?: string } = {}) =>
    apiClient.get<{ data: DeletionRow[] }>(`/pr/admin/deletion-requests${toQuery(params)}`).then((r) => unwrap(r, "Failed to load deletion requests").data),
  approveDeletion: (id: string, note?: string) =>
    apiClient.post<{ id: string; status: string }>(`/pr/admin/deletion-requests/${id}/approve`, { note }).then((r) => unwrap(r, "Failed to approve request")),
  rejectDeletion: (id: string, note?: string) =>
    apiClient.post<{ id: string; status: string }>(`/pr/admin/deletion-requests/${id}/reject`, { note }).then((r) => unwrap(r, "Failed to reject request")),
  executeDeletion: (id: string) =>
    apiClient.post<{ id: string; status: string }>(`/pr/admin/deletion-requests/${id}/execute`, {}).then((r) => unwrap(r, "Failed to execute deletion")),
};

export interface MockReviewQueueItem {
  id: string;
  interview_id: string;
  interview_name: string;
  practice: boolean;
  student_id: string;
  student_name: string;
  student_roll: string;
  branch: string;
  status: string;
  attempt_no: number;
  answer_count: number;
  has_video: boolean;
  question_count: number;
  overall_score: number | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
}

export const mockService = {
  listInterviews: (type?: MockInterviewType) =>
    apiClient.get<{ data: MockInterview[] }>(`/pr/mock-interviews${type ? `?type=${type}` : ""}`).then((r) => unwrap(r, "Failed to load interviews").data),
  createInterview: (body: { name: string; type?: MockInterviewType; drive_id?: string; bank_id?: string; num_questions?: number; questions?: string[]; time_limit_sec?: number; module_key?: string }) =>
    apiClient.post<{ id: string }>("/pr/mock-interviews", body).then((r) => unwrap(r, "Failed to create interview")),
  updateInterview: (id: string, body: { name?: string; status?: "Draft" | "Published" | "Closed"; time_limit_sec?: number; module_key?: string }) =>
    apiClient.put<{ id: string }>(`/pr/mock-interviews/${id}`, body).then((r) => unwrap(r, "Failed to update interview")),
  listSessions: (interviewId: string) =>
    apiClient.get<MockSessionList>(`/pr/mock-interviews/${interviewId}/sessions`).then((r) => unwrap(r, "Failed to load sessions")),
  getSession: (sid: string) =>
    apiClient.get<MockSessionDetail>(`/pr/mock-interviews/sessions/${sid}`).then((r) => unwrap(r, "Failed to load session")),
  addComment: (sid: string, body: { answer_id?: string; body: string }) =>
    apiClient.post<MockSessionComment>(`/pr/mock-interviews/sessions/${sid}/comments`, body).then((r) => unwrap(r, "Failed to post comment")),
  deleteComment: (sid: string, cid: string) =>
    apiClient.delete<{ success: boolean }>(`/pr/mock-interviews/sessions/${sid}/comments/${cid}`).then((r) => unwrap(r, "Failed to remove comment")),
  /** Sessions awaiting review (or reviewed) across all interviews — faculty see their students only. */
  reviewQueue: (status: "submitted" | "reviewed" | "all" = "submitted") =>
    apiClient.get<{ data: MockReviewQueueItem[] }>(`/pr/mock-interviews/review-queue?status=${status}`).then((r) => unwrap(r, "Failed to load the review queue").data),
  reviewSession: (sid: string, body: { rubric: MockRubricScores; feedback?: string; av_limited?: boolean }) =>
    apiClient.post<{ id: string; overall_score: number; readiness_updated: boolean }>(`/pr/mock-interviews/sessions/${sid}/review`, body).then((r) => unwrap(r, "Failed to submit review")),
};

// ============================ Notifications (Batch J — SR 28/36) ============================

/** Where a notification leads. */
export interface PrNotificationData {
  route?: "drive" | "drive_report" | "drives" | "mock" | "mock_review" | "grading" | "interviews" | "deletion" | "inbox";
  drive_id?: string;
  session_id?: string;
  student_id?: string;
  stage?: string;
  sou_event_id?: string;
  nudge_id?: string;
}
export interface PrNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: PrNotificationData;
  read: boolean;
  created_at: string;
}
export interface PrNotificationPage {
  data: PrNotification[];
  unread_count: number;
  pagination: { page: number; limit: number; total: number; total_pages: number };
}

export const notificationService = {
  /** The signed-in user's notifications (newest first) + unread count. */
  mine: (params: { page?: number; limit?: number; unread_only?: boolean } = {}) =>
    apiClient
      .get<PrNotificationPage>(`/pr/notifications/mine${toQuery({ page: params.page, limit: params.limit, unread_only: params.unread_only })}`)
      .then((r) => unwrap(r, "Failed to load notifications")),
  markRead: (id: string) =>
    apiClient.post<{ success: boolean }>(`/pr/notifications/mine/${id}/read`, {}).then((r) => unwrap(r, "Failed to update notification")),
  markAllRead: () =>
    apiClient.post<{ updated: number }>("/pr/notifications/mine/read-all", {}).then((r) => unwrap(r, "Failed to update notifications")),
};
