import 'package:flutter/foundation.dart';

import '../config.dart';
import '../models/auth_user.dart';
import 'api_client.dart';
import 'push_service.dart';
import 'token_store.dart';

enum AuthStatus { unknown, authenticated, unauthenticated }

/// App-wide auth state. Bootstraps from stored tokens, exposes login/logout.
class AuthController extends ChangeNotifier {
  final TokenStore _tokens = TokenStore();

  /// SOU auth/portal client (login, refresh, /auth/me, shared reads).
  late final ApiClient api;

  /// PlaceReady service client (/pr/* — drives, assessments, videos). Shares the token store with
  /// [api], so login on the SOU base authenticates PlaceReady requests too.
  late final ApiClient prApi;

  AuthStatus status = AuthStatus.unknown;
  AuthUser? user;
  String? lastError;

  AuthController() {
    api = ApiClient(tokens: _tokens, onSessionExpired: _onSessionExpired);
    prApi = ApiClient(tokens: _tokens, baseUrl: AppConfig.prBaseUrl, onSessionExpired: _onSessionExpired);
  }

  void _onSessionExpired() {
    user = null;
    status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  /// Called at startup: if a token survives, re-hydrate the user from /auth/me.
  Future<void> bootstrap() async {
    final token = await _tokens.getAccess();
    if (token == null) {
      status = AuthStatus.unauthenticated;
      notifyListeners();
      return;
    }
    try {
      final res = await api.dio.get('/auth/me');
      if (res.statusCode == 200 && res.data is Map) {
        user = AuthUser.fromJson(Map<String, dynamic>.from(res.data as Map));
        status = AuthStatus.authenticated;
      } else {
        await _tokens.clear();
        status = AuthStatus.unauthenticated;
      }
    } catch (_) {
      await _tokens.clear();
      status = AuthStatus.unauthenticated;
    }
    notifyListeners();
  }

  /// Returns true on success; sets [lastError] and returns false otherwise.
  Future<bool> login(String email, String password) async {
    lastError = null;
    try {
      final res = await api.dio.post('/auth/login', data: {
        'email': email.trim(),
        'password': password,
        'tenant_slug': AppConfig.tenantSlug,
      });
      if (res.statusCode == 200 && res.data is Map) {
        final data = Map<String, dynamic>.from(res.data as Map);
        await _tokens.setTokens(data['token'] as String, data['refresh_token'] as String);
        user = AuthUser.fromJson(Map<String, dynamic>.from(data['user'] as Map));
        status = AuthStatus.authenticated;
        notifyListeners();
        return true;
      }
      lastError = _extractError(res.data) ?? 'Login failed';
    } catch (e) {
      lastError = 'Network error — check your connection and the API address.';
    }
    notifyListeners();
    return false;
  }

  // ---------------------------------------------------------------------------
  // Student self-signup (enrollment → OTP → set password).
  //
  // All three steps are public (no bearer token) and run against the PlaceReady
  // auth base via [prApi]. On failure they throw a [SignupException] carrying the
  // backend's `{error:{message,code}}` so the UI can surface it inline.
  // ---------------------------------------------------------------------------

  /// Step 1 — look up the student in the CRM and email them a one-time code.
  /// Returns the signup token + masked contact details for the OTP step.
  Future<SignupOtpInfo> requestSignupOtp(String enrollmentNo) async {
    try {
      final res = await prApi.dio.post('/auth/student-signup/request-otp', data: {
        'enrollment_no': enrollmentNo.trim(),
        'tenant_slug': AppConfig.tenantSlug,
      });
      final body = _asMap(res.data);
      if (res.statusCode == 200 && body['signup_token'] is String) {
        return SignupOtpInfo(
          signupToken: body['signup_token'] as String,
          fullName: (body['full_name'] as String?) ?? '',
          maskedEmail: (body['masked_email'] as String?) ?? '',
          maskedMobile: (body['masked_mobile'] as String?) ?? '',
        );
      }
      throw SignupException(_extractError(body) ?? 'Could not start signup.', _extractCode(body));
    } on SignupException {
      rethrow;
    } catch (_) {
      throw SignupException('Network error — check your connection and the API address.', null);
    }
  }

  /// Step 2 — verify the emailed OTP. Returns the verified token for the final step.
  Future<String> verifySignupOtp(String signupToken, String otp) async {
    try {
      final res = await prApi.dio.post('/auth/student-signup/verify-otp', data: {
        'signup_token': signupToken,
        'otp': otp.trim(),
      });
      final body = _asMap(res.data);
      if (res.statusCode == 200 && body['verified_token'] is String) {
        return body['verified_token'] as String;
      }
      throw SignupException(_extractError(body) ?? 'Could not verify the OTP.', _extractCode(body));
    } on SignupException {
      rethrow;
    } catch (_) {
      throw SignupException('Network error — check your connection and the API address.', null);
    }
  }

  /// Step 3 — set the password, create the account, and land authenticated (stores
  /// tokens + sets the user exactly like [login]).
  Future<void> completeSignup(String verifiedToken, String password, String confirmPassword) async {
    try {
      final res = await prApi.dio.post('/auth/student-signup/complete', data: {
        'verified_token': verifiedToken,
        'password': password,
        'confirm_password': confirmPassword,
      });
      final body = _asMap(res.data);
      final code = res.statusCode ?? 0;
      if (code >= 200 && code < 300 && body['token'] is String && body['user'] is Map) {
        await _tokens.setTokens(body['token'] as String, body['refresh_token'] as String);
        user = AuthUser.fromJson(Map<String, dynamic>.from(body['user'] as Map));
        status = AuthStatus.authenticated;
        notifyListeners();
        return;
      }
      throw SignupException(_extractError(body) ?? 'Could not complete signup.', _extractCode(body));
    } on SignupException {
      rethrow;
    } catch (_) {
      throw SignupException('Network error — check your connection and the API address.', null);
    }
  }

  Future<void> logout() async {
    await PushService.instance.detach(); // stop push to this phone while the token is still valid
    final rt = await _tokens.getRefresh();
    try {
      await api.dio.post('/auth/logout', data: rt != null ? {'refresh_token': rt} : {});
    } catch (_) {
      // best-effort
    }
    await _tokens.clear();
    user = null;
    status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  String? _extractError(dynamic body) {
    if (body is Map) {
      final err = body['error'];
      if (err is Map && err['message'] is String) return err['message'] as String;
      if (body['message'] is String) return body['message'] as String;
    }
    return null;
  }

  String? _extractCode(dynamic body) {
    if (body is Map) {
      final err = body['error'];
      if (err is Map && err['code'] is String) return err['code'] as String;
      if (body['code'] is String) return body['code'] as String;
    }
    return null;
  }

  Map<String, dynamic> _asMap(dynamic body) =>
      body is Map ? Map<String, dynamic>.from(body) : const {};
}

/// Result of the signup request-OTP step: the token to carry forward + masked contact details.
class SignupOtpInfo {
  final String signupToken;
  final String fullName;
  final String maskedEmail;
  final String maskedMobile;
  const SignupOtpInfo({
    required this.signupToken,
    required this.fullName,
    required this.maskedEmail,
    required this.maskedMobile,
  });
}

/// A failed signup step, carrying the backend's human-readable message + optional error code.
class SignupException implements Exception {
  final String message;
  final String? code;
  SignupException(this.message, this.code);
  @override
  String toString() => message;
}
