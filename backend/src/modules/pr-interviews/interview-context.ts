/**
 * Candidate context for AI interviews (SR 1, 2, 7): the drive's JD and the student's resume.
 *
 * Resume choice (SR 7), resolved at interview START so later changes to the student's default don't
 * matter:
 *   1. the resume attached to the student's SOU application for one of the drive's postings
 *      (drive.sou_event_id → event.posting_ids ∪ posting_id), most recent application first;
 *   2. otherwise the student's default resume;
 *   3. otherwise none — the interview runs on the JD + configured questions alone.
 * SOU resumes keep their id when updated (SR 8), so the application's link always points at the student's
 * current file for that resume.
 *
 * Best-effort throughout: any SOU / download / PDF failure resolves to `source: 'none'` with a reason, and
 * never blocks the interview.
 */
import { PDFParse } from 'pdf-parse';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { souFetchFile, souGetAdminStudent, souGetAdminStudents, souGetEvent } from '../../shared/utils/sou-client';

export const RESUME_CHAR_BUDGET = 12_000;

export type ResumeSource = 'application' | 'default' | 'none';

/** What the interview used — recorded on the session's config snapshot. */
export type ResumeMeta = { source: ResumeSource; id: string | null; name: string | null; chars: number; reason?: string };

type SouResume = { id: string; name?: string | null; file_url?: string | null; is_default?: boolean };
type SouApplication = { applied_at?: string; posting?: { id?: string | null } | null; resume?: SouResume | null };
type SouStudentDetail = { student_id?: string; resumes?: SouResume[]; applications?: SouApplication[] };

/** SOU student detail for a PlaceReady student — by id, falling back to the enrollment number. */
async function loadSouStudent(studentId: string): Promise<SouStudentDetail | null> {
  try {
    return (await souGetAdminStudent(studentId)) as SouStudentDetail;
  } catch (err) {
    const local = await prisma.student.findFirst({ where: { id: studentId }, select: { enrollment_number: true } });
    if (!local?.enrollment_number) throw err;
    const list = (await souGetAdminStudents({ search: local.enrollment_number, limit: 5 })) as {
      data?: { student_id?: string; id?: string; enrollment_number?: string }[];
    };
    const hit = (list.data ?? []).find((s) => s.enrollment_number === local.enrollment_number);
    const souId = hit?.student_id ?? hit?.id;
    return souId ? ((await souGetAdminStudent(souId)) as SouStudentDetail) : null;
  }
}

/** The drive's SOU posting ids (from its linked campus-drive event). */
async function drivePostingIds(souEventId: string | null): Promise<Set<string>> {
  if (!souEventId) return new Set();
  const event = (await souGetEvent(souEventId)) as { posting_id?: string | null; posting_ids?: string[] | null };
  return new Set([...(event.posting_ids ?? []), ...(event.posting_id ? [event.posting_id] : [])].filter(Boolean));
}

async function pdfText(buf: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    return (await parser.getText()).text ?? '';
  } finally {
    await parser.destroy();
  }
}

/** Collapse whitespace and trim to the budget. */
function compact(text: string, budget: number): string {
  const clean = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length > budget ? `${clean.slice(0, budget)}\n[…truncated]` : clean;
}

/**
 * Pick + read the candidate's resume for this drive (see the module comment for the order).
 * Never throws.
 */
export async function resolveCandidateResume(
  drive: { id: string; sou_event_id: string | null },
  studentId: string,
): Promise<{ meta: ResumeMeta; text: string }> {
  const none = (reason: string) => ({ meta: { source: 'none' as const, id: null, name: null, chars: 0, reason }, text: '' });
  let picked: { source: ResumeSource; resume: SouResume } | null = null;
  try {
    const student = await loadSouStudent(studentId);
    if (!student) return none('Student not found in SOU');

    const postings = await drivePostingIds(drive.sou_event_id).catch((err) => {
      logger.warn({ err, driveId: drive.id }, 'Interview resume: could not read the drive event postings');
      return new Set<string>();
    });
    const application = (student.applications ?? [])
      .filter((a) => a.posting?.id && postings.has(a.posting.id) && a.resume?.file_url)
      .sort((a, b) => (b.applied_at ?? '').localeCompare(a.applied_at ?? ''))[0];
    if (application?.resume) {
      // The application only carries id/name/file_url; the resume list has the current file for that id.
      const current = (student.resumes ?? []).find((r) => r.id === application.resume!.id);
      picked = { source: 'application', resume: current ?? application.resume };
    } else {
      const def = (student.resumes ?? []).find((r) => r.is_default && r.file_url);
      if (def) picked = { source: 'default', resume: def };
    }
    if (!picked?.resume.file_url) return none('No resume on the application and no default resume');

    const text = compact(await pdfText(await souFetchFile(picked.resume.file_url)), RESUME_CHAR_BUDGET);
    const meta = { source: picked.source, id: picked.resume.id, name: picked.resume.name ?? null, chars: text.length };
    return text ? { meta, text } : { meta: { ...meta, reason: 'No readable text in the resume PDF' }, text: '' };
  } catch (err) {
    logger.warn({ err, driveId: drive.id, studentId }, 'Interview resume: lookup failed — continuing without a resume');
    return picked
      ? { meta: { source: picked.source, id: picked.resume.id, name: picked.resume.name ?? null, chars: 0, reason: 'Resume could not be read' }, text: '' }
      : none('Resume lookup failed');
  }
}

const JD_FIELDS: [key: string, label: string][] = [
  ['role', 'Role'],
  ['company', 'Company'],
  ['skills', 'Required skills'],
  ['competencies', 'Competencies'],
  ['eligibility', 'Eligibility'],
  ['location', 'Location'],
  ['ctc', 'CTC'],
];

/** The drive's JD (PrDrive.jd) as labelled lines; '' when nothing is filled in. */
export function jdText(jd: unknown): string {
  const j = jd && typeof jd === 'object' ? (jd as Record<string, unknown>) : {};
  return JD_FIELDS.map(([key, label]) => {
    const v = typeof j[key] === 'string' ? (j[key] as string).trim() : '';
    return v ? `${label}: ${v}` : '';
  })
    .filter(Boolean)
    .join('\n');
}
