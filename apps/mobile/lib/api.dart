import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

const baseUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:3000/api/v1');
const storage = FlutterSecureStorage();
const timeout = Duration(seconds: 20);

class ApiError implements Exception {
  ApiError(this.message);
  final String message;
  @override
  String toString() => message;
}

Future<void> saveTokens(Map<String, dynamic> t) async {
  await storage.write(key: 'access', value: t['accessToken'] as String);
  await storage.write(key: 'refresh', value: t['refreshToken'] as String);
}

Future<void>? _refreshing;

/// Un seul renouvellement à la fois : rejouer un jeton révoque la session.
Future<void> _refresh() => _refreshing ??= () async {
      final res = await http.post(Uri.parse('$baseUrl/auth/refresh'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({'refreshToken': await storage.read(key: 'refresh')})).timeout(timeout);
      if (res.statusCode == 401) {
        await storage.delete(key: 'access');
        await storage.delete(key: 'refresh');
        throw ApiError('Session expirée. Reconnectez-vous.');
      }
      if (res.statusCode != 200) throw ApiError('Serveur indisponible.');
      await saveTokens(jsonDecode(res.body)['data'] as Map<String, dynamic>);
    }()
        .whenComplete(() => _refreshing = null);

Future<dynamic> _send(Future<http.BaseRequest> Function() build, [bool retry = true]) async {
  final request = await build();
  final token = await storage.read(key: 'access');
  if (token != null) request.headers['Authorization'] = 'Bearer $token';
  final res = await http.Response.fromStream(await request.send().timeout(timeout));
  if (res.statusCode == 401 && retry && token != null) {
    await _refresh();
    return _send(build, false);
  }
  final json = res.body.isEmpty ? null : jsonDecode(res.body);
  if (res.statusCode >= 400) {
    final m = json?['message'];
    throw ApiError(m is List ? m.join(', ') : '${m ?? 'Erreur serveur'}');
  }
  return json?['data'];
}

Future<dynamic> api(String path, {Map<String, dynamic>? body, String? key}) => _send(() async {
      final r = http.Request(body == null ? 'GET' : 'POST', Uri.parse('$baseUrl$path'));
      r.headers['Content-Type'] = 'application/json';
      if (key != null) r.headers['Idempotency-Key'] = key;
      if (body != null) r.body = jsonEncode(body);
      return r;
    });

Future<void> uploadPhoto(String reportId, String path) => _send(() async {
      return http.MultipartRequest('POST', Uri.parse('$baseUrl/reports/$reportId/photos'))
        ..files.add(await http.MultipartFile.fromPath('photo', path));
    });

/// Renvoie un signalement resté en attente. La clé d'idempotence évite les doublons.
Future<String?> flushPending() async {
  final raw = await storage.read(key: 'pending');
  if (raw == null) return null;
  final p = jsonDecode(raw) as Map<String, dynamic>;
  final report = await api('/reports', key: p['key'] as String, body: p['body'] as Map<String, dynamic>);
  await storage.delete(key: 'pending');
  await storage.delete(key: 'draft');
  final photo = p['photo'] as String?;
  if (photo != null) {
    try {
      await uploadPhoto(report['id'] as String, photo);
    } catch (_) {
      return 'Signalement reçu : ${report['reference']}. La photo n’a pas été envoyée.';
    }
  }
  return 'Signalement reçu : ${report['reference']}';
}
