// PlaceReady has no Prisma `UserRole` enum (its schema holds only pr_ models), so the 7 SOU roles
// are defined here as a string union. Role values arrive as claims inside SOU-issued JWTs; this
// service only reads them. Keep in sync with the SOU backend's Prisma `UserRole` enum.
export type UserRole =
  | 'student'
  | 'recruiter'
  | 'faculty_coordinator'
  | 'tpo_employee'
  | 'tpo_admin'
  | 'management'
  | 'super_admin';
