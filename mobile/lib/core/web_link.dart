import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

/// Open the student web app (SR 17 — coding tests run on the web only). The URL comes from the backend
/// (`web_url` on web-only stages); when it isn't configured, tell the student who to ask.
Future<void> openStudentWeb(BuildContext context, String? url) async {
  final messenger = ScaffoldMessenger.of(context);
  final raw = url?.trim() ?? '';
  final uri = raw.isEmpty ? null : Uri.tryParse(raw);
  if (uri == null) {
    messenger.showSnackBar(const SnackBar(
      content: Text('This test is taken on the web. Ask your TPO for the web test link.'),
      duration: Duration(seconds: 3),
    ));
    return;
  }
  try {
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok) messenger.showSnackBar(const SnackBar(content: Text("Couldn't open the web app."), duration: Duration(seconds: 2)));
  } catch (_) {
    messenger.showSnackBar(const SnackBar(content: Text("Couldn't open the web app."), duration: Duration(seconds: 2)));
  }
}
