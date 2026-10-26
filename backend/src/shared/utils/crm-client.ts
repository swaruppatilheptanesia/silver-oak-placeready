import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { BusinessRuleError, NotFoundError } from '../errors';

/**
 * Direct CRM (ERP) client. PlaceReady calls the MicroWeb CRM directly with the server-held `Api-Key`
 * header (no bearer, no SOU proxy): the student-detail lookup used at signup, and the
 * Institute → Course → Branch cascade used by the admin audience pickers. Mirrors the SOU backend's
 * `auth.service.fetchStudentFromCrm` + `policy.service.fetchCrmList`.
 */

// ---------------------------------------------------------------------------
// Student detail (GetStudentDetailByEnrollmentNo)
// ---------------------------------------------------------------------------

export type CrmStudentDetail = {
  fullName?: string | null;
  temporaryEnrolmentNo?: string | null;
  enrollmentNo?: string | null;
  birthDate?: string | null;
  gender?: string | null;
  category?: string | null;
  aadhaarNumber?: string | null;
  studentMobileNo?: string | null;
  officialEmail?: string | null;
  personalEmail?: string | null;
  parentName?: string | null;
  parentContactNo?: string | null;
  currentAddress?: string | null;
  permanentAddress?: string | null;
  bloodGroup?: string | null;
  photoUrl?: string | null;
  instituteName?: string | null;
  courseShortName?: string | null;
  courseFullName?: string | null;
  branchName?: string | null;
  programName?: string | null;
  admissionYear?: number | string | null;
  currentSemester?: string | null;
  // Current CRM field names for the academic scores…
  spi?: number | string | null;
  cpi?: number | string | null;
  cgpa?: number | string | null;
  result_Semester?: number | string | null;
  result_Status?: string | null;
  // …and the legacy names the CRM used before (kept as a fallback).
  currentSemesterSPI?: number | string | null;
  currentSemesterCPI?: number | string | null;
  currentSemesterCGPA?: number | string | null;
  currentBacklog?: number | string | null;
  totalBacklog?: number | string | null;
  examFormStatus?: string | null;
  overallAttendancePercentage?: number | string | null;
  board10?: string | null;
  passingYear10?: number | string | null;
  percentage10?: number | string | null;
  board12OrDiploma?: string | null;
  passingYear12OrDiploma?: number | string | null;
  percentage12OrDiploma?: number | string | null;
  passOutDate?: string | null;
};

// ---------------------------------------------------------------------------
// Value helpers (moved from SOU auth.service — shared by the signup mapping)
// ---------------------------------------------------------------------------

export function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function cleanEmail(value: unknown): string | null {
  return cleanString(value)?.toLowerCase() ?? null;
}

export function getPreferredStudentEmail(student: CrmStudentDetail): string | null {
  return cleanEmail(student.officialEmail) ?? cleanEmail(student.personalEmail);
}

export function getStudentFullName(student: CrmStudentDetail): string {
  return cleanString(student.fullName) ?? 'Student';
}

export function parseNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** A positive score, else null (CRM sends null / 0 / '' when a score isn't published). */
function positiveScore(...values: unknown[]): number | null {
  for (const v of values) {
    const n = parseNumber(v);
    if (n !== null && n > 0) return n;
  }
  return null;
}

/**
 * The student's SPI / CPI / CGPA from a CRM detail. The CRM renamed these fields (currentSemesterSPI/CPI/
 * CGPA → spi/cpi/cgpa); new names first, legacy names as a fallback. Mirrors SOU auth.service `crmScores`.
 */
export function crmScores(student: CrmStudentDetail): { spi: number | null; cpi: number | null; cgpa: number | null } {
  return {
    spi: positiveScore(student.spi, student.currentSemesterSPI),
    cpi: positiveScore(student.cpi, student.currentSemesterCPI),
    cgpa: positiveScore(student.cgpa, student.currentSemesterCGPA),
  };
}

export function parseInteger(value: unknown): number | null {
  const parsed = parseNumber(value);
  return parsed == null ? null : Math.trunc(parsed);
}

export function parseDate(value: unknown): Date | null {
  const raw = cleanString(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function extractStartYear(enrollmentNo: string, yearOfStudy: number | null): number {
  const prefix = enrollmentNo.match(/^(\d{2})/)?.[1];
  if (prefix) {
    const year = 2000 + Number(prefix);
    const currentYear = new Date().getFullYear();
    if (year >= 2000 && year <= currentYear + 1) {
      return year;
    }
  }

  if (yearOfStudy && yearOfStudy > 0) {
    return new Date().getFullYear() - yearOfStudy + 1;
  }

  return new Date().getFullYear();
}

function deriveCourseDuration(student: CrmStudentDetail): number | null {
  const course = `${student.courseShortName ?? ''} ${student.courseFullName ?? ''} ${student.programName ?? ''}`.toUpperCase();
  if (!course.trim()) return null;
  if (/\b(B\.?TECH|B\.?E\.?|BACHELOR OF TECHNOLOGY|BACHELOR OF ENGINEERING)\b/.test(course)) return 4;
  if (/\b(BCA|BBA|BCOM|B\.?COM|BSC|B\.?SC|BA|B\.?A\.?)\b/.test(course)) return 3;
  if (/\b(DIPLOMA)\b/.test(course)) return 3;
  if (/\b(M\.?TECH|M\.?E\.?|MBA|MCA|MASTER)\b/.test(course)) return 2;
  return null;
}

export function deriveBatch(enrollmentNo: string, student: CrmStudentDetail): string {
  const yearOfStudy = parseInteger(student.admissionYear);
  const startYear = extractStartYear(enrollmentNo, yearOfStudy);
  const duration = deriveCourseDuration(student);
  if (!duration) return String(startYear);
  return `${startYear}-${String(startYear + duration).slice(-2)}`;
}

export function deriveDepartment(student: CrmStudentDetail): string {
  return cleanString(student.courseShortName) ?? cleanString(student.courseFullName) ?? 'Unassigned';
}

// Real per-student branch from ERP. Deliberately returns null when the ERP has no `branchName`.
export function deriveBranch(student: CrmStudentDetail): string | null {
  return cleanString(student.branchName) ?? null;
}

/** Look up one student's full CRM/ERP record by enrollment number. */
export async function fetchStudentFromCrm(enrollmentNo: string): Promise<CrmStudentDetail> {
  if (!env.crmApiKey) {
    throw new BusinessRuleError('CRM API key is not configured', 'CRM_CONFIG_MISSING');
  }

  const url = new URL(env.crmStudentDetailUrl);
  url.searchParams.set('EnrollmentNo', enrollmentNo);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        'Api-Key': env.crmApiKey,
      },
    });
  } catch (err) {
    logger.error({ err, enrollmentNo }, 'CRM student lookup request failed');
    throw new BusinessRuleError('Unable to reach student CRM service', 'CRM_LOOKUP_FAILED');
  }

  if (!response.ok) {
    logger.warn({ status: response.status, enrollmentNo }, 'CRM student lookup returned non-OK response');
    throw new BusinessRuleError('Unable to fetch student details from CRM', 'CRM_LOOKUP_FAILED');
  }

  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload) || payload.length === 0) {
    throw new NotFoundError('Student', 'CRM_STUDENT_NOT_FOUND');
  }

  const student = payload[0] as CrmStudentDetail;
  const crmEnrollmentNo = cleanString(student.enrollmentNo);
  if (crmEnrollmentNo && crmEnrollmentNo !== enrollmentNo) {
    throw new BusinessRuleError('CRM returned a different enrollment number', 'CRM_ENROLLMENT_MISMATCH');
  }

  return student;
}

// ---------------------------------------------------------------------------
// Institute → Course → Branch cascade (direct CRM, server key)
// ---------------------------------------------------------------------------

export interface CrmOption {
  id: number;
  name: string;
}

async function fetchCrmList<T>(url: string): Promise<T[]> {
  if (!env.crmApiKey) {
    throw new BusinessRuleError('CRM API key is not configured', 'CRM_CONFIG_MISSING');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        'Api-Key': env.crmApiKey,
      },
    });
  } catch {
    throw new BusinessRuleError('Unable to reach CRM service', 'CRM_LOOKUP_FAILED');
  }

  if (!response.ok) {
    throw new BusinessRuleError('Unable to fetch CRM audience options', 'CRM_LOOKUP_FAILED');
  }

  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload)) {
    throw new BusinessRuleError('CRM returned an invalid audience response', 'CRM_INVALID_RESPONSE');
  }

  return payload as T[];
}

function makeUrl(baseUrl: string, query: Record<string, string | number>): string {
  const url = new URL(baseUrl);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function pickNumber(value: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const parsed = Number(value[key]);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.NaN;
}

function pickText(value: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
}

function toOptions(rows: Array<Record<string, unknown>>, idKeys: string[], nameKeys: string[]): CrmOption[] {
  return rows
    .map((item) => ({ id: pickNumber(item, idKeys), name: pickText(item, nameKeys) }))
    .filter((option) => Number.isFinite(option.id) && Boolean(option.name));
}

export async function crmGetInstitutes(): Promise<CrmOption[]> {
  const rows = await fetchCrmList<Record<string, unknown>>(env.crmInstituteListUrl);
  return toOptions(rows, ['instituteId', 'InstituteId'], ['instituteName', 'InstituteName']);
}

export async function crmGetCourses(instituteId: string | number): Promise<CrmOption[]> {
  const rows = await fetchCrmList<Record<string, unknown>>(
    makeUrl(env.crmCourseListUrl, { InstituteId: instituteId }),
  );
  return toOptions(rows, ['CourseId', 'courseId'], ['CourseName', 'courseName']);
}

export async function crmGetBranches(courseId: string | number): Promise<CrmOption[]> {
  const rows = await fetchCrmList<Record<string, unknown>>(
    makeUrl(env.crmBranchListUrl, { CourseId: courseId }),
  );
  return toOptions(rows, ['BranchId', 'branchId'], ['BranchName', 'branchName']);
}
