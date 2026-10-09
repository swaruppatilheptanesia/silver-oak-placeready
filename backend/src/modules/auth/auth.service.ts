import crypto from 'crypto';
import { prisma } from '../../config/database';
import { comparePassword, hashPassword } from '../../shared/utils/password';
import {
  generateAccessToken,
  generateRefreshToken,
  getRefreshTokenExpiry,
} from '../../shared/utils/jwt';
import { AuthenticationError, BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors';
import { logger } from '../../config/logger';
import { mailEnabled, sendEmail } from '../../shared/utils/email';
import { buildPermissionsForRole } from '../../shared/permissions';
import { env } from '../../config/env';
import { UserRole } from '../../shared/types/roles';
import {
  type CrmStudentDetail,
  cleanString,
  deriveBatch,
  deriveBranch,
  deriveDepartment,
  fetchStudentFromCrm,
  getPreferredStudentEmail,
  getStudentFullName,
  parseDate,
  parseInteger,
  parseNumber,
} from '../../shared/utils/crm-client';
import type {
  CompleteStudentSignupInput,
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RefreshInput,
  ResetPasswordInput,
  RequestStudentSignupOtpInput,
  VerifyStudentSignupOtpInput,
} from './auth.schema';

type SignupSession = {
  enrollmentNo: string;
  tenantId: string;
  tenantSlug: string;
  crmStudent: CrmStudentDetail;
  otp: string;
  attempts: number;
  expiresAt: number;
  verifiedToken?: string;
};

type PasswordResetSession = {
  userId: string;
  expiresAt: number;
};

const signupSessions = new Map<string, SignupSession>();
const verifiedSignupTokens = new Map<string, string>();
const passwordResetSessions = new Map<string, PasswordResetSession>();
const TOKEN_BYTES = 32;

// Max wrong OTP entries before the signup session is invalidated (basic brute-force protection).
const OTP_MAX_ATTEMPTS = 5;

function cleanupSignupSessions() {
  const now = Date.now();
  for (const [signupToken, session] of signupSessions.entries()) {
    if (session.expiresAt > now) continue;
    signupSessions.delete(signupToken);
    if (session.verifiedToken) {
      verifiedSignupTokens.delete(session.verifiedToken);
    }
  }
}

function cleanupPasswordResetSessions() {
  const now = Date.now();
  for (const [resetToken, session] of passwordResetSessions.entries()) {
    if (session.expiresAt > now) continue;
    passwordResetSessions.delete(resetToken);
  }
}

function createOpaqueToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('base64url');
}

/** A cryptographically-random 6-digit OTP (000000-999999, uniformly distributed incl. leading zeros). */
function generateOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Masks an email for display: keeps the first 2 local chars, e.g. `jo***@silveroakuni.ac.in`. */
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(3, local.length - head.length))}@${domain}`;
}

function maskMobile(mobile: string | null): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, '');
  if (digits.length <= 4) return mobile;
  return `${'X'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function buildSignupOtpEmail(fullName: string, otp: string, validityMinutes: number) {
  const greeting = fullName ? `Hi ${fullName},` : 'Hi,';
  return {
    subject: 'Your Silver Oak PlaceReady registration OTP',
    htmlBody: `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; line-height: 1.6;">
        <p>${greeting}</p>
        <p>Use the following One-Time Password (OTP) to verify your email and complete your PlaceReady
        registration:</p>
        <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px; margin: 16px 0;">${otp}</p>
        <p>This OTP is valid for ${validityMinutes} minute${validityMinutes === 1 ? '' : 's'}. Please do not
        share it with anyone.</p>
        <p>If you did not request this, you can safely ignore this email.</p>
        <p style="margin-top: 24px; color: #6b7280;">— Silver Oak University Training &amp; Placement Cell</p>
      </div>`,
  };
}

function getSignupTtlMs() {
  return Math.max(1, env.studentSignupSessionTtlMinutes) * 60 * 1000;
}

function getPasswordResetTtlMs() {
  return Math.max(1, env.studentSignupSessionTtlMinutes) * 60 * 1000;
}

async function getTenantBySlug(tenantSlug?: string) {
  const slug = tenantSlug || env.defaultTenantSlug;
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant || !tenant.is_active) {
    throw new AuthenticationError('Invalid tenant', 'TENANT_INVALID');
  }
  return tenant;
}

function getSignupSession(signupToken: string): SignupSession {
  cleanupSignupSessions();
  const session = signupSessions.get(signupToken);
  if (!session || session.expiresAt < Date.now()) {
    throw new AuthenticationError('Signup session expired', 'SIGNUP_SESSION_EXPIRED');
  }
  return session;
}

function getVerifiedSignupSession(verifiedToken: string): { signupToken: string; session: SignupSession } {
  cleanupSignupSessions();
  const signupToken = verifiedSignupTokens.get(verifiedToken);
  if (!signupToken) {
    throw new AuthenticationError('OTP verification expired', 'SIGNUP_VERIFICATION_EXPIRED');
  }

  const session = getSignupSession(signupToken);
  if (session.verifiedToken !== verifiedToken) {
    throw new AuthenticationError('OTP verification expired', 'SIGNUP_VERIFICATION_EXPIRED');
  }

  return { signupToken, session };
}

function getPasswordResetSession(resetToken: string): PasswordResetSession {
  cleanupPasswordResetSessions();
  const session = passwordResetSessions.get(resetToken);
  if (!session || session.expiresAt < Date.now()) {
    throw new AuthenticationError('Password reset token expired', 'PASSWORD_RESET_TOKEN_EXPIRED');
  }
  return session;
}

async function assertStudentCanSignup(tenantId: string, enrollmentNo: string, email: string) {
  const [existingStudent, existingUser] = await Promise.all([
    prisma.student.findFirst({ where: { tenant_id: tenantId, enrollment_number: enrollmentNo } }),
    prisma.user.findFirst({ where: { tenant_id: tenantId, email } }),
  ]);

  if (existingStudent) {
    throw new ConflictError('Student account already exists for this enrollment number', 'STUDENT_ALREADY_REGISTERED');
  }

  if (existingUser) {
    throw new ConflictError('Email already in use', 'EMAIL_EXISTS');
  }
}

export async function requestStudentSignupOtp(input: RequestStudentSignupOtpInput) {
  const enrollmentNo = input.enrollment_no;
  const tenant = await getTenantBySlug(input.tenant_slug);
  const crmStudent = await fetchStudentFromCrm(enrollmentNo);
  const email = getPreferredStudentEmail(crmStudent);
  const mobile = cleanString(crmStudent.studentMobileNo);

  if (!email) {
    throw new BusinessRuleError('Student CRM record does not include an email address', 'STUDENT_EMAIL_MISSING');
  }

  if (!mobile) {
    throw new BusinessRuleError('Student CRM record does not include a mobile number', 'STUDENT_MOBILE_MISSING');
  }

  await assertStudentCanSignup(tenant.id, enrollmentNo, email);

  const fullName = getStudentFullName(crmStudent);
  const validityMinutes = Math.max(1, env.studentSignupSessionTtlMinutes);

  // OTP delivery is token-gated:
  //  - mail configured        → generate a real OTP and email it (production behaviour); a send failure
  //                             fails the request (never pretend an undelivered OTP was sent).
  //  - not configured + dev   → fall back to the static OTP and skip email so local dev/tests still work.
  //  - not configured + prod  → refuse (never silently accept the static OTP in production).
  let otp: string;
  if (mailEnabled()) {
    otp = generateOtp();
    const { subject, htmlBody } = buildSignupOtpEmail(fullName, otp, validityMinutes);
    try {
      await sendEmail({ to: email, toName: fullName || undefined, subject, htmlBody });
    } catch (err) {
      logger.error({ err, enrollmentNo }, 'Failed to send student signup OTP email');
      throw new BusinessRuleError(
        'We could not send the OTP email right now. Please try again in a moment.',
        'OTP_EMAIL_FAILED',
      );
    }
  } else if (!env.isProduction) {
    otp = env.studentSignupOtp;
    logger.warn(
      { enrollmentNo, otp },
      'MAIL_ZEPTO_TOKEN not set — using static dev OTP and skipping email (dev only)',
    );
  } else {
    logger.error('MAIL_ZEPTO_TOKEN is not configured; refusing to issue a signup OTP in production');
    throw new BusinessRuleError(
      'OTP delivery is not configured. Please contact the placement cell.',
      'OTP_EMAIL_NOT_CONFIGURED',
    );
  }

  const signupToken = createOpaqueToken();
  signupSessions.set(signupToken, {
    enrollmentNo,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    crmStudent,
    otp,
    attempts: 0,
    expiresAt: Date.now() + getSignupTtlMs(),
  });

  logger.info({ enrollmentNo, email: maskEmail(email) }, 'Student signup OTP issued');

  return {
    signup_token: signupToken,
    enrollment_no: enrollmentNo,
    full_name: fullName,
    masked_email: maskEmail(email),
    masked_mobile: maskMobile(mobile),
    message: 'OTP sent successfully',
  };
}

export async function verifyStudentSignupOtp(input: VerifyStudentSignupOtpInput) {
  const session = getSignupSession(input.signup_token);
  if (input.otp !== session.otp) {
    session.attempts += 1;
    if (session.attempts >= OTP_MAX_ATTEMPTS) {
      // Too many wrong tries — invalidate the session so a fresh OTP must be requested.
      signupSessions.delete(input.signup_token);
      if (session.verifiedToken) {
        verifiedSignupTokens.delete(session.verifiedToken);
      }
      throw new AuthenticationError(
        'Too many incorrect attempts. Please request a new OTP.',
        'OTP_ATTEMPTS_EXCEEDED',
      );
    }
    throw new AuthenticationError('Invalid OTP', 'INVALID_OTP');
  }

  if (session.verifiedToken) {
    verifiedSignupTokens.delete(session.verifiedToken);
  }

  const verifiedToken = createOpaqueToken();
  session.verifiedToken = verifiedToken;
  verifiedSignupTokens.set(verifiedToken, input.signup_token);

  return {
    verified_token: verifiedToken,
    enrollment_no: session.enrollmentNo,
    message: 'OTP verified successfully',
  };
}

export async function completeStudentSignup(input: CompleteStudentSignupInput) {
  const { signupToken, session } = getVerifiedSignupSession(input.verified_token);
  const student = session.crmStudent;
  const email = getPreferredStudentEmail(student);

  if (!email) {
    throw new BusinessRuleError('Student CRM record does not include an email address', 'STUDENT_EMAIL_MISSING');
  }

  await assertStudentCanSignup(session.tenantId, session.enrollmentNo, email);

  const password_hash = await hashPassword(input.password);
  const department = deriveDepartment(student);
  const batch = deriveBatch(session.enrollmentNo, student);
  const mobile = cleanString(student.studentMobileNo);
  const branch = deriveBranch(student);

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        tenant_id: session.tenantId,
        email,
        password_hash,
        role: 'student',
        name: getStudentFullName(student),
        phone: mobile,
        department,
      },
    });

    await tx.student.create({
      data: {
        user_id: user.id,
        tenant_id: session.tenantId,
        enrollment_number: session.enrollmentNo,
        roll_number: cleanString(student.temporaryEnrolmentNo),
        temporary_enrolment_no: cleanString(student.temporaryEnrolmentNo),
        full_name: getStudentFullName(student),
        email,
        mobile,
        date_of_birth: parseDate(student.birthDate),
        gender: cleanString(student.gender),
        category: cleanString(student.category),
        aadhaar_number: cleanString(student.aadhaarNumber),
        department,
        batch,
        course: cleanString(student.courseFullName) ?? cleanString(student.courseShortName),
        branch,
        institute: cleanString(student.instituteName),
        parent_name: cleanString(student.parentName),
        parent_contact_no: cleanString(student.parentContactNo),
        blood_group: cleanString(student.bloodGroup),
        program_name: cleanString(student.programName),
        admission_year: parseInteger(student.admissionYear),
        current_semester: cleanString(student.currentSemester),
        current_semester_spi: parseNumber(student.currentSemesterSPI),
        current_semester_cpi: parseNumber(student.currentSemesterCPI),
        current_semester_cgpa: parseNumber(student.currentSemesterCGPA),
        exam_form_status: cleanString(student.examFormStatus),
        overall_attendance_percentage: parseNumber(student.overallAttendancePercentage),
        board10: cleanString(student.board10),
        passing_year10: parseInteger(student.passingYear10),
        board12_or_diploma: cleanString(student.board12OrDiploma),
        passing_year12_or_diploma: parseInteger(student.passingYear12OrDiploma),
        pass_out_date: cleanString(student.passOutDate),
        residential_address: cleanString(student.currentAddress),
        permanent_address: cleanString(student.permanentAddress),
        profile_photo_url: cleanString(student.photoUrl),
        verification_status: 'pending',
      },
    });
  });

  signupSessions.delete(signupToken);
  verifiedSignupTokens.delete(input.verified_token);

  return login({
    email,
    password: input.password,
    tenant_slug: session.tenantSlug,
  });
}

export async function requestPasswordReset(input: ForgotPasswordInput) {
  const whereClause: Record<string, unknown> = {
    email: input.email.toLowerCase(),
  };

  if (input.tenant_slug) {
    const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenant_slug } });
    if (!tenant) {
      throw new NotFoundError('User', 'PASSWORD_RESET_USER_NOT_FOUND');
    }
    whereClause.tenant_id = tenant.id;
  }

  const user = await prisma.user.findFirst({
    where: whereClause,
    select: { id: true, email: true, is_active: true },
  });

  if (!user || !user.is_active) {
    throw new NotFoundError('User', 'PASSWORD_RESET_USER_NOT_FOUND');
  }

  const resetToken = createOpaqueToken();
  passwordResetSessions.set(resetToken, {
    userId: user.id,
    expiresAt: Date.now() + getPasswordResetTtlMs(),
  });

  logger.info({ email: user.email }, 'Password reset requested');

  return {
    message: 'Reset link sent',
    reset_token: resetToken,
    expires_in_minutes: env.studentSignupSessionTtlMinutes,
  };
}

export async function resetPassword(input: ResetPasswordInput) {
  const session = getPasswordResetSession(input.token);
  const passwordHash = await hashPassword(input.new_password);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: session.userId },
      data: { password_hash: passwordHash },
    });

    await tx.refreshToken.deleteMany({
      where: { user_id: session.userId },
    });
  });

  passwordResetSessions.delete(input.token);

  return {
    message: 'Password reset successful',
  };
}

export async function login(input: LoginInput) {
  const { email, password, tenant_slug } = input;

  const whereClause: Record<string, unknown> = { email: email.toLowerCase() };
  if (tenant_slug) {
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenant_slug } });
    if (!tenant || !tenant.is_active) {
      throw new AuthenticationError('Invalid credentials', 'INVALID_CREDENTIALS');
    }
    whereClause.tenant_id = tenant.id;
  }

  const user = await prisma.user.findFirst({
    where: whereClause,
    include: { tenant: { select: { slug: true, name: true, is_active: true } } },
  });

  if (!user || !user.is_active) {
    throw new AuthenticationError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.tenant.is_active) {
    throw new AuthenticationError('Tenant is inactive', 'TENANT_INACTIVE');
  }

  const passwordValid = await comparePassword(password, user.password_hash);
  if (!passwordValid) {
    throw new AuthenticationError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const accessToken = generateAccessToken({
    user_id: user.id,
    tenant_id: user.tenant_id,
    role: user.role as UserRole,
    email: user.email,
    department: user.department,
  });

  const refreshToken = generateRefreshToken({ user_id: user.id });

  await prisma.refreshToken.create({
    data: {
      user_id: user.id,
      token: refreshToken,
      expires_at: getRefreshTokenExpiry(),
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { last_login_at: new Date() },
  });

  return {
    token: accessToken,
    refresh_token: refreshToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      tenant_id: user.tenant_id,
      permissions: buildPermissionsForRole(user.role),
    },
  };
}

export async function refreshTokens(input: RefreshInput) {
  const { refresh_token } = input;

  const storedToken = await prisma.refreshToken.findUnique({
    where: { token: refresh_token },
    include: { user: { select: { id: true, tenant_id: true, role: true, email: true, department: true, is_active: true } } },
  });

  if (!storedToken || storedToken.revoked || storedToken.expires_at < new Date()) {
    // If token was already used (revoked), revoke ALL tokens for this user (token reuse detection)
    if (storedToken?.revoked) {
      await prisma.refreshToken.updateMany({
        where: { user_id: storedToken.user_id },
        data: { revoked: true },
      });
      logger.warn({ user_id: storedToken.user_id }, 'Refresh token reuse detected - all tokens revoked');
    }
    throw new AuthenticationError('Invalid or expired refresh token', 'REFRESH_TOKEN_INVALID');
  }

  if (!storedToken.user.is_active) {
    throw new AuthenticationError('User account is deactivated', 'TOKEN_INVALID');
  }

  // Revoke old refresh token (rotation)
  await prisma.refreshToken.update({
    where: { id: storedToken.id },
    data: { revoked: true },
  });

  const newAccessToken = generateAccessToken({
    user_id: storedToken.user.id,
    tenant_id: storedToken.user.tenant_id,
    role: storedToken.user.role as UserRole,
    email: storedToken.user.email,
    department: storedToken.user.department,
  });

  const newRefreshToken = generateRefreshToken({ user_id: storedToken.user.id });

  await prisma.refreshToken.create({
    data: {
      user_id: storedToken.user.id,
      token: newRefreshToken,
      expires_at: getRefreshTokenExpiry(),
    },
  });

  return {
    token: newAccessToken,
    refresh_token: newRefreshToken,
  };
}

export async function logout(userId: string, refreshToken?: string) {
  if (refreshToken) {
    await prisma.refreshToken.updateMany({
      where: { user_id: userId, token: refreshToken },
      data: { revoked: true },
    });
  } else {
    await prisma.refreshToken.updateMany({
      where: { user_id: userId },
      data: { revoked: true },
    });
  }

  return { message: 'Logged out successfully' };
}

export async function changePassword(userId: string, input: ChangePasswordInput) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      tenant_id: true,
      role: true,
      email: true,
      password_hash: true,
      is_active: true,
    },
  });

  if (!user || !user.is_active) {
    throw new AuthenticationError('User not found', 'TOKEN_INVALID');
  }

  const currentPasswordValid = await comparePassword(input.current_password, user.password_hash);
  if (!currentPasswordValid) {
    throw new AuthenticationError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  }

  const password_hash = await hashPassword(input.new_password);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { password_hash },
    }),
    prisma.refreshToken.updateMany({
      where: { user_id: user.id },
      data: { revoked: true },
    }),
  ]);

  return { message: 'Password updated successfully' };
}

const meSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  phone: true,
  department: true,
  institutes: true,
  courses: true,
  branches: true,
  designation: true,
  crm_employee_code: true,
  tenant_id: true,
  last_login_at: true,
  created_at: true,
  tenant: { select: { slug: true, name: true, short_name: true, logo_url: true } },
} as const;

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: meSelect,
  });

  if (!user) {
    throw new AuthenticationError('User not found', 'TOKEN_INVALID');
  }

  return {
    ...user,
    permissions: buildPermissionsForRole(user.role),
  };
}
