import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Persists the JWT access + refresh tokens in the platform keystore/keychain.
class TokenStore {
  static const _access = 'pr_access_token';
  static const _refresh = 'pr_refresh_token';
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  Future<String?> getAccess() => _storage.read(key: _access);
  Future<String?> getRefresh() => _storage.read(key: _refresh);

  Future<void> setTokens(String access, String refresh) async {
    await _storage.write(key: _access, value: access);
    await _storage.write(key: _refresh, value: refresh);
  }

  Future<void> clear() async {
    await _storage.delete(key: _access);
    await _storage.delete(key: _refresh);
  }
}
