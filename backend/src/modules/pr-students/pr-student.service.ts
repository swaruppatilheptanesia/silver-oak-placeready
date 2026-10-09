import { prisma } from '../../config/database';

/**
 * The calling student's own profile, shaped like SOU's `/students/me` so the mobile Profile screen
 * (`data.student` / `data.academic.cgpa` / `data.skills`) works unchanged after the repoint. Sourced
 * from the local `Student` row (populated from the CRM at signup).
 */
export async function getMyProfile(studentId: string) {
  const s = await prisma.student.findUnique({ where: { id: studentId } });
  if (!s) return { student: {}, academic: {}, skills: [] as string[] };
  return {
    student: {
      full_name: s.full_name,
      enrollment_number: s.enrollment_number,
      roll_number: s.roll_number,
      batch: s.batch,
      institute: s.institute,
      course: s.course,
      branch: s.branch,
      department: s.department,
      email: s.email,
      mobile: s.mobile,
    },
    academic: { cgpa: s.current_semester_cgpa ?? s.current_semester_cpi ?? null },
    skills: s.skills ?? [],
  };
}
