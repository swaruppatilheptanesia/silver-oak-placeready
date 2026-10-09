import { Router } from 'express';
import * as authController from './auth.controller';
import { validate } from '../../middleware/validate';
import { authenticate } from '../../middleware/auth';
import {
  changePasswordSchema,
  completeStudentSignupSchema,
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  resetPasswordSchema,
  requestStudentSignupOtpSchema,
  verifyStudentSignupOtpSchema,
} from './auth.schema';

const router = Router();

// Public routes (the global rate-limit in app.ts already applies — no separate authLimiter).
router.post('/login', validate(loginSchema), authController.login);
router.post('/refresh', validate(refreshSchema), authController.refresh);
router.post('/student-signup/request-otp', validate(requestStudentSignupOtpSchema), authController.requestStudentSignupOtp);
router.post('/student-signup/verify-otp', validate(verifyStudentSignupOtpSchema), authController.verifyStudentSignupOtp);
router.post('/student-signup/complete', validate(completeStudentSignupSchema), authController.completeStudentSignup);
router.post('/forgot-password', validate(forgotPasswordSchema), authController.requestPasswordReset);
router.post('/reset-password', validate(resetPasswordSchema), authController.resetPassword);

// Protected routes
router.post('/logout', authenticate, authController.logout);
router.put('/me/password', authenticate, validate(changePasswordSchema), authController.changePassword);
router.get('/me', authenticate, authController.getMe);

export default router;
