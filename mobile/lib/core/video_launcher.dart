import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

/// Open a practice-video URL in the device browser / YouTube app (external).
/// PlaceReady videos are hosted elsewhere (YouTube etc.), so playback is delegated to the OS rather
/// than an in-app player. Shows a SnackBar if the URL is missing or can't be opened.
Future<void> openVideo(BuildContext context, String? url) async {
  final messenger = ScaffoldMessenger.of(context);
  final raw = url?.trim() ?? '';
  final uri = raw.isEmpty ? null : Uri.tryParse(raw);
  if (uri == null) {
    messenger.showSnackBar(const SnackBar(content: Text('This video has no link yet.'), duration: Duration(seconds: 2)));
    return;
  }
  try {
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok) {
      messenger.showSnackBar(const SnackBar(content: Text("Couldn't open this video."), duration: Duration(seconds: 2)));
    }
  } catch (_) {
    messenger.showSnackBar(const SnackBar(content: Text("Couldn't open this video."), duration: Duration(seconds: 2)));
  }
}
