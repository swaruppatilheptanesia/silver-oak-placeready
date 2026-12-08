import { souGetEvents, souGetAdminStudents, souGetEvent, souGetMasters } from '../../shared/utils/sou-client';

/**
 * PlaceReady-owned backends for the two reads the TPO Drives page needs. With independent PlaceReady
 * auth the web client can no longer talk to SOU directly, so both are proxied from the SOU backend via
 * the service account (tpo_admin bearer):
 *  - events  → campus-drive picker;
 *  - students → the drive audience pool (the authoritative student roster lives in SOU/CRM, not the
 *    local PlaceReady `Student` table, which only holds mobile-app signups). Assigned students are later
 *    hydrated from SOU by id in pr-drive.service `fetchStudents`.
 */

type EventsQuery = { page?: number; limit?: number; search?: string; type?: string; posting_type_master_id?: string };

/**
 * Campus-drive events, proxied from the SOU backend with the service-account token. SOU already
 * returns `{ data, pagination }` in the shape the web `SouEvent`/`PrPaginated` types expect, so the
 * upstream response is passed through unchanged.
 */
export async function listEvents(query: EventsQuery): Promise<unknown> {
  const params: Record<string, string | number | undefined> = {};
  if (query.page) params.page = query.page;
  if (query.limit) params.limit = query.limit;
  if (query.search) params.search = query.search;
  if (query.type) params.type = query.type;
  // SR 45: SOU filters events by the linked posting's posting-type master.
  if (query.posting_type_master_id) params.posting_type_master_id = query.posting_type_master_id;
  return souGetEvents(params);
}

/**
 * Active SOU posting types (Masters → posting_type) for the Create Drive "Posting Type / Program"
 * filter (SR 45). Returns `[{ id, value }]` sorted by value.
 */
export async function listPostingTypes(): Promise<{ id: string; value: string }[]> {
  const resp = (await souGetMasters({ category: 'posting_type' })) as { data?: { id: string; value: string; category?: string }[] } | null;
  return (resp?.data ?? [])
    .filter((m) => !m.category || m.category === 'posting_type')
    .map((m) => ({ id: m.id, value: m.value }))
    .sort((a, b) => a.value.localeCompare(b.value));
}

type StudentsQuery = { page?: number; limit?: number; search?: string };

/**
 * Drive student-assignment pool, proxied from SOU's admin students roster (`GET /admin/students`). SOU
 * returns `{ data: SouStudent[], pagination }` already matching the web `SouStudent`/`PrPaginated`
 * shape, so the response is passed through unchanged.
 */
export async function listStudents(query: StudentsQuery): Promise<unknown> {
  const params: Record<string, string | number | undefined> = {};
  params.page = query.page ?? 1;
  params.limit = query.limit ?? 50;
  if (query.search) params.search = query.search;
  return souGetAdminStudents(params);
}

/** A student assigned to a SOU event, as the event detail embeds it. */
interface SouAssignedStudent {
  student?: {
    id?: string | null;
    full_name?: string | null;
    enrollment_number?: string | null;
    department?: string | null;
    branch?: string | null;
  } | null;
}

/**
 * The students ENROLLED/registered to a specific SOU campus drive (event) — its `assigned_students`,
 * mapped to the web `SouStudent` shape. Best-effort: a missing event or empty assignment → `{ data: [] }`.
 * This is the drive audience pool (scoped to the chosen campus drive), not the global roster.
 */
export async function listEventStudents(eventId: string) {
  let assigned: SouAssignedStudent[] = [];
  try {
    const event = (await souGetEvent(eventId)) as { assigned_students?: SouAssignedStudent[] | null };
    assigned = event.assigned_students ?? [];
  } catch {
    assigned = [];
  }

  const data = assigned
    .map((a) => a.student)
    .filter((s): s is NonNullable<SouAssignedStudent['student']> => !!s && !!s.id)
    .map((s) => ({
      student_id: s.id as string,
      id: s.id as string,
      full_name: s.full_name ?? 'Unknown',
      enrollment_number: s.enrollment_number ?? '',
      branch: s.branch ?? null,
      department: s.department ?? null,
      institute_name: null,
      course_name: null,
      batch_year: null,
      academicProfile: null,
    }));

  return {
    data,
    pagination: { page: 1, limit: data.length || 1, total: data.length, total_pages: 1, has_next: false, has_prev: false },
  };
}
