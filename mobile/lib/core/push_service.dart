import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:dio/dio.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'pr_service.dart';

/// Mobile push (Batch J — SR 28/36) over Firebase Cloud Messaging.
///
/// Works only once the Firebase config files are in the app (android/app/google-services.json,
/// ios/Runner/GoogleService-Info.plist). Without them [init] fails quietly, [available] stays false and the
/// app runs on the in-app inbox alone. Never throws.
class PushService {
  PushService._();
  static final PushService instance = PushService._();

  static const _channel = AndroidNotificationChannel(
    'placeready_default',
    'PlaceReady updates',
    description: 'Drives, unlocked stages, results and feedback',
    importance: Importance.high,
  );

  final _local = FlutterLocalNotificationsPlugin();
  bool available = false;
  String? _token;
  PrService? _pr;
  StreamSubscription<String>? _tokenSub;
  StreamSubscription<RemoteMessage>? _messageSub;
  StreamSubscription<RemoteMessage>? _openSub;

  /// Called by the inbox when a notification is tapped (deep-link data) / when one arrives in the foreground.
  void Function(Map<String, dynamic> data)? onOpen;
  VoidCallback? onMessage;

  /// Start Firebase. Call once from main() before runApp.
  Future<void> init() async {
    if (kIsWeb) return;
    try {
      await Firebase.initializeApp();
      await _local.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
          ),
        ),
        onDidReceiveNotificationResponse: (r) => _openPayload(r.payload),
      );
      await _local
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(_channel);
      // iOS shows the system banner itself while the app is open; Android needs a local notification.
      await FirebaseMessaging.instance.setForegroundNotificationPresentationOptions(alert: true, badge: true, sound: true);
      available = true;
    } catch (e) {
      debugPrint('Push disabled — Firebase is not configured for this build ($e)');
    }
  }

  /// After sign-in: ask permission, register this phone's token, and listen for messages.
  Future<void> attach(Dio prDio) async {
    if (!available) return;
    _pr = PrService(prDio);
    try {
      final settings = await FirebaseMessaging.instance.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      await _local
          .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
          ?.requestNotificationsPermission();

      // The backend sends with FCM HTTP v1 `message.token`, which takes this registration token. The newer
      // register()/onRegistered API yields an installation id (FID) instead, so the token API stays for now.
      // ignore: deprecated_member_use
      _token = await FirebaseMessaging.instance.getToken();
      if (_token != null) await _register(_token!);
      // ignore: deprecated_member_use
      _tokenSub ??= FirebaseMessaging.instance.onTokenRefresh.listen((t) {
        _token = t;
        _register(t);
      });

      _messageSub ??= FirebaseMessaging.onMessage.listen((m) {
        onMessage?.call();
        if (!Platform.isAndroid) return;
        final n = m.notification;
        if (n == null) return;
        _local.show(
          id: m.hashCode,
          title: n.title,
          body: n.body,
          notificationDetails: NotificationDetails(
            android: AndroidNotificationDetails(
              _channel.id,
              _channel.name,
              channelDescription: _channel.description,
              importance: Importance.high,
              priority: Priority.high,
            ),
          ),
          payload: jsonEncode(m.data),
        );
      });
      _openSub ??= FirebaseMessaging.onMessageOpenedApp.listen((m) => onOpen?.call(m.data));
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) onOpen?.call(initial.data);
    } catch (e) {
      debugPrint('Push registration failed: $e');
    }
  }

  /// On logout: stop push to this phone for the signed-out user.
  Future<void> detach() async {
    final token = _token;
    final pr = _pr;
    _pr = null;
    if (!available || token == null || pr == null) return;
    try {
      await pr.unregisterDevice(token);
    } catch (_) {
      // best-effort
    }
  }

  Future<void> _register(String token) async {
    try {
      await _pr?.registerDevice(token, Platform.isIOS ? 'ios' : 'android');
    } catch (e) {
      debugPrint('Push token registration failed: $e');
    }
  }

  void _openPayload(String? payload) {
    if (payload == null || payload.isEmpty) return;
    try {
      onOpen?.call(Map<String, dynamic>.from(jsonDecode(payload) as Map));
    } catch (_) {
      onOpen?.call(const {});
    }
  }
}
