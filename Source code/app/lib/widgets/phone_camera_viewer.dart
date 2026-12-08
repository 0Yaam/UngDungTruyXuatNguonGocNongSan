import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:app/core/api_client.dart';
import 'package:app/models/live_camera.dart';
import 'package:flutter/material.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

class PhoneCameraViewer extends StatefulWidget {
  const PhoneCameraViewer({super.key, required this.camera});
  final LiveCamera camera;

  @override
  State<PhoneCameraViewer> createState() => _PhoneCameraViewerState();
}

class _PhoneCameraViewerState extends State<PhoneCameraViewer> {
  WebSocketChannel? _channel;
  StreamSubscription? _subscription;
  Uint8List? _frame;
  bool _online = false;
  String? _error;
  String _disease = '';
  double? _confidence;
  Timer? _reconnectTimer;
  int _reconnectAttempt = 0;
  int _connectEpoch = 0;

  @override
  void initState() {
    super.initState();
    _connect();
  }

  @override
  void didUpdateWidget(covariant PhoneCameraViewer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.camera.pairingCode != widget.camera.pairingCode) {
      _frame = null;
      _disease = '';
      _confidence = null;
      _online = false;
      _reconnectAttempt = 0;
      _connect();
    }
  }

  Future<void> _closeCurrentSocket() async {
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    await _subscription?.cancel();
    _subscription = null;
    try {
      await _channel?.sink.close();
    } catch (_) {}
    _channel = null;
  }

  Future<void> _connect() async {
    final epoch = ++_connectEpoch;
    await _closeCurrentSocket();
    if (!mounted || epoch != _connectEpoch) return;
    final key = widget.camera.pairingCode;
    if (key.isEmpty) {
      setState(() => _error = 'Mã ghép camera không hợp lệ');
      return;
    }
    try {
      final channel = WebSocketChannel.connect(
        phoneCameraWebSocketUri(mode: 'view', key: key),
      );
      await channel.ready;
      if (!mounted || epoch != _connectEpoch) {
        await channel.sink.close();
        return;
      }
      _channel = channel;
      _reconnectAttempt = 0;
      _subscription = channel.stream.listen(
        _onMessage,
        onError: (_) {
          if (epoch == _connectEpoch) {
            _scheduleReconnect('Không thể kết nối luồng camera.');
          }
        },
        onDone: () {
          if (epoch != _connectEpoch) return;
          if (channel.closeCode == 4004) {
            if (mounted) {
              setState(() {
                _online = false;
                _error = 'Camera đã bị tắt hoặc không còn tồn tại.';
              });
            }
            return;
          }
          _scheduleReconnect('Camera đã ngắt kết nối.');
        },
      );
      if (mounted && epoch == _connectEpoch) setState(() => _error = null);
    } catch (_) {
      if (epoch == _connectEpoch) {
        _scheduleReconnect('Không thể kết nối tới máy chủ phát trực tiếp.');
      }
    }
  }

  void _onMessage(dynamic message) {
    if (message is List<int>) {
      if (mounted) {
        setState(() {
          _frame = Uint8List.fromList(message);
          _online = true;
          _error = null;
        });
      }
      return;
    }
    if (message is! String) return;
    try {
      final data = jsonDecode(message);
      if (data is! Map<String, dynamic>) return;
      final type = data['type'];
      if (type == 'viewer_ready') {
        if (mounted) setState(() => _online = data['online'] == true);
      } else if (type == 'camera_online') {
        if (mounted) setState(() => _online = true);
      } else if (type == 'camera_offline') {
        if (mounted) setState(() => _online = false);
      } else if (type == 'ai_result') {
        final candidates = data['candidates'];
        if (candidates is List && candidates.isNotEmpty) {
          final top = Map<String, dynamic>.from(candidates.first as Map);
          if (mounted) {
            setState(() {
              _disease = (top['disease_name'] ?? '').toString();
              _confidence = (top['confidence'] as num?)?.toDouble();
            });
          }
        }
      } else if (type == 'ai_error' || type == 'error') {
        if (mounted) setState(() => _error = data['message']?.toString());
      }
    } catch (_) {}
  }

  void _scheduleReconnect(String error) {
    if (!mounted) return;
    setState(() {
      _online = false;
      _error = error;
    });
    _reconnectTimer?.cancel();
    const delays = [2, 4, 8, 15];
    final seconds =
        delays[_reconnectAttempt.clamp(0, delays.length - 1).toInt()];
    _reconnectAttempt++;
    _reconnectTimer = Timer(Duration(seconds: seconds), _connect);
  }

  @override
  void dispose() {
    _connectEpoch++;
    _reconnectTimer?.cancel();
    _subscription?.cancel();
    _channel?.sink.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        Container(
          color: const Color(0xFF141E18),
          alignment: Alignment.center,
          padding: const EdgeInsets.all(14),
          child: _frame == null
              ? SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        _online
                            ? Icons.videocam_rounded
                            : Icons.videocam_off_rounded,
                        color: Colors.white54,
                        size: 38,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        _online
                            ? 'Đang chờ hình ảnh từ camera...'
                            : 'Camera điện thoại đang ngoại tuyến',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: Colors.white70,
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          _error!,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white54,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ],
                  ),
                )
              : Image.memory(
                  _frame!,
                  fit: BoxFit.contain,
                  gaplessPlayback: true,
                ),
        ),
        Positioned(
          top: 10,
          left: 10,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: _online ? Colors.red : Colors.black54,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              _online ? 'LIVE' : 'OFFLINE',
              style: const TextStyle(
                color: Colors.white,
                fontWeight: FontWeight.w800,
                fontSize: 11,
              ),
            ),
          ),
        ),
        if (_disease.isNotEmpty)
          Positioned(
            left: 10,
            right: 10,
            bottom: 10,
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.70),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                _confidence == null
                    ? _disease
                    : '$_disease • Độ tin cậy mô hình '
                      '${(_confidence! * 100).toStringAsFixed(1)}%',
                style: const TextStyle(
                  color: Colors.white,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
      ],
    );
  }
}
