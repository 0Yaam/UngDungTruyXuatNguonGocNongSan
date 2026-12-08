import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

String _resolveBaseUrl() {
  const configured = String.fromEnvironment('API_BASE_URL');
  if (configured.isNotEmpty) {
    return configured;
  }

  if (kIsWeb) {
    return 'http://localhost:5000/api/v1';
  }

  if (Platform.isAndroid) {
    return 'http://10.0.2.2:5000/api/v1';
  }

  if (Platform.isIOS || Platform.isMacOS || Platform.isWindows) {
    return 'http://localhost:5000/api/v1';
  }

  return 'http://localhost:5000/api/v1';
}

final String kBaseUrl = _resolveBaseUrl();

String resolveMediaUrl(String? rawPath, {String? baseUrl}) {
  final trimmed = (rawPath ?? '').trim();
  if (trimmed.isEmpty) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  final activeBase = Uri.parse(baseUrl ?? kBaseUrl);
  final originUri = activeBase.replace(path: '/', query: '', fragment: '');

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    final parsed = Uri.tryParse(trimmed);
    if (parsed != null &&
        (parsed.host == 'localhost' || parsed.host == '127.0.0.1') &&
        activeBase.host != 'localhost' &&
        activeBase.host != '127.0.0.1') {
      final isApiMedia = parsed.path.startsWith('/uploads/') ||
          parsed.path.startsWith('/api/');
      final resolvedPort = isApiMedia
          ? (activeBase.hasPort ? activeBase.port : null)
          : (parsed.hasPort
                ? parsed.port
                : (activeBase.hasPort ? activeBase.port : null));
      return parsed
          .replace(
            scheme: activeBase.scheme,
            host: activeBase.host,
            port: resolvedPort,
          )
          .toString();
    }
    return trimmed;
  }

  final normalized = trimmed.startsWith('/') ? trimmed : '/$trimmed';
  return originUri.resolve(normalized).toString();
}

class ApiClient {
  ApiClient._();
  static final instance = ApiClient._();

  String? _token;
  VoidCallback? onUnauthorized;

  late final Dio dio = Dio(
    BaseOptions(
      baseUrl: kBaseUrl,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 20),
      headers: {'Content-Type': 'application/json'},
    ),
  )..interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (_token != null && _token!.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $_token';
          }
          handler.next(options);
        },
        onError: (error, handler) {
          if (error.response?.statusCode == 401 &&
              _token != null &&
              _token!.isNotEmpty) {
            final path = error.requestOptions.path;
            if (!path.contains('/auth/login') &&
                !path.contains('/auth/register')) {
              _token = null;
              onUnauthorized?.call();
            }
          }
          handler.next(error);
        },
      ),
    );

  void setToken(String? token) => _token = token;
}


Uri phoneCameraWebSocketUri({
  required String mode,
  required String key,
}) {
  final base = Uri.parse(kBaseUrl);
  final wsScheme = base.scheme == 'https' ? 'wss' : 'ws';
  return base.replace(
    scheme: wsScheme,
    path: '/api/v1/phone-cameras',
    queryParameters: {
      'mode': mode,
      'key': key.trim().toUpperCase(),
    },
  );
}
