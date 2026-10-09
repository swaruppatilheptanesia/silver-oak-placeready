import 'dart:async';
import 'package:dio/dio.dart';

import '../config.dart';
import 'token_store.dart';

/// Dio-based API client. Attaches the bearer token, and on a 401 performs a
/// single-flight refresh (mirrors the web apiClient) before retrying once.
/// If the refresh fails it clears tokens and calls [onSessionExpired].
class ApiClient {
  final TokenStore tokens;
  final void Function()? onSessionExpired;

  /// The origin+prefix this client targets. Defaults to the SOU auth base; pass
  /// [AppConfig.prBaseUrl] for a PlaceReady client. Both share one [TokenStore], so the same bearer
  /// token authenticates against either service. Token refresh always targets the SOU auth base.
  final String baseUrl;
  late final Dio dio;

  Future<bool>? _refreshing;

  ApiClient({required this.tokens, this.onSessionExpired, String? baseUrl})
      : baseUrl = baseUrl ?? AppConfig.apiBaseUrl {
    dio = Dio(
      BaseOptions(
        baseUrl: this.baseUrl,
        connectTimeout: const Duration(seconds: 20),
        receiveTimeout: const Duration(seconds: 30),
        headers: {'Content-Type': 'application/json'},
        // We handle non-2xx ourselves rather than throwing on every 4xx.
        validateStatus: (s) => s != null && s < 500,
      ),
    );

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await tokens.getAccess();
          if (token != null) options.headers['Authorization'] = 'Bearer $token';
          handler.next(options);
        },
        onResponse: (response, handler) async {
          final path = response.requestOptions.path;
          final isAuthEndpoint = path.contains('/auth/login') || path.contains('/auth/refresh');
          if (response.statusCode == 401 &&
              !isAuthEndpoint &&
              response.requestOptions.extra['__retried'] != true) {
            final ok = await _refreshWithLock();
            if (ok) {
              final opts = response.requestOptions;
              opts.extra['__retried'] = true;
              final newToken = await tokens.getAccess();
              if (newToken != null) opts.headers['Authorization'] = 'Bearer $newToken';
              try {
                final retried = await dio.fetch(opts);
                return handler.resolve(retried);
              } catch (_) {
                // fall through to returning the original 401
              }
            } else {
              await tokens.clear();
              onSessionExpired?.call();
            }
          }
          handler.next(response);
        },
      ),
    );
  }

  Future<bool> _refreshWithLock() {
    return _refreshing ??= _attemptRefresh().whenComplete(() => _refreshing = null);
  }

  Future<bool> _attemptRefresh() async {
    final rt = await tokens.getRefresh();
    if (rt == null) return false;
    try {
      final res = await Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl)).post(
        '/auth/refresh',
        data: {'refresh_token': rt},
      );
      if (res.statusCode == 200 && res.data is Map) {
        await tokens.setTokens(res.data['token'] as String, res.data['refresh_token'] as String);
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }
}
