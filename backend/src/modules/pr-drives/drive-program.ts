import { souGetEvent, souGetPosting } from '../../shared/utils/sou-client';
import { logger } from '../../config/logger';

/** What we read off the SOU event + posting to place a drive in a program. */
interface SouEventRef {
  posting_id?: string | null;
  posting_ids?: string[] | null;
}
interface SouPostingProgramRef {
  academic_year?: string | null;
  posting_type_master_id?: string | null;
  posting_type_master?: { id?: string | null; value?: string | null } | null;
}

/** Program of a drive = the linked campus drive's posting (SR 47/50 report filters). */
export interface DriveProgram {
  academic_year: string | null;
  posting_type_id: string | null;
  posting_type: string | null;
}
export const EMPTY_DRIVE_PROGRAM: DriveProgram = { academic_year: null, posting_type_id: null, posting_type: null };

/**
 * Resolve a campus drive's academic year + posting type from SOU (event → posting). Best-effort:
 * any SOU failure (or an event with no posting) yields nulls — never blocks saving a drive.
 */
export async function resolveDriveProgram(souEventId: string | null | undefined): Promise<DriveProgram> {
  if (!souEventId) return EMPTY_DRIVE_PROGRAM;
  try {
    const event = (await souGetEvent(souEventId)) as SouEventRef;
    const postingId = event.posting_id ?? event.posting_ids?.[0] ?? null;
    if (!postingId) return EMPTY_DRIVE_PROGRAM;
    const posting = (await souGetPosting(postingId)) as SouPostingProgramRef;
    return {
      academic_year: posting.academic_year?.trim().slice(0, 20) || null,
      posting_type_id: posting.posting_type_master_id ?? posting.posting_type_master?.id ?? null,
      posting_type: posting.posting_type_master?.value?.trim().slice(0, 200) || null,
    };
  } catch (err) {
    logger.warn({ err, souEventId }, 'Drive program: SOU posting lookup failed');
    return EMPTY_DRIVE_PROGRAM;
  }
}
