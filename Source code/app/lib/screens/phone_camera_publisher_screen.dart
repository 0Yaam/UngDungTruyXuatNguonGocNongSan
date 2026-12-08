import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:app/core/api_client.dart';
import 'package:app/core/theme.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as imglib;
import 'package:web_socket_channel/web_socket_channel.dart';

class PhoneCameraPublisherScreen extends StatefulWidget {
  const PhoneCameraPublisherScreen({super.key});

  @override
  State<PhoneCameraPublisherScreen> createState() =>
      _PhoneCameraPublisherScreenState();
}

class _PhoneCameraPublisherScreenState extends State<PhoneCameraPublisherScreen>
    with WidgetsBindingObserver {
  final _codeController = TextEditingController();
  CameraController? _camera;
  WebSocketChannel? _channel;
  StreamSubscription? _subscription;

  bool _starting = false;
  bool _streaming = false;
  bool _encoding = false;
  int _startEpoch = 0;
  int _sensorOrientation = 0;
  int _fps = 3;
  DateTime _lastFrameAt = DateTime.fromMillisecondsSinceEpoch(0);
  String _status = 'Nhập mã ghép từ màn Quản lý camera để bắt đầu phát.';
  String? _error;
  String _disease = '';
  double? _confidence;
  String _aiStatus = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _stop();
    _codeController.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused) {
      _stop();
    }
  }

  Future<void> _start() async {
    if (_starting || _streaming) return;
    final code = _codeController.text.trim().toUpperCase();
    if (code.length < 4) {
      setState(() => _error = 'Mã ghép camera cần ít nhất 4 ký tự.');
      return;
    }

    FocusScope.of(context).unfocus();
    final epoch = ++_startEpoch;
    setState(() {
      _starting = true;
      _error = null;
      _status = 'Đang kết nối máy chủ...';
    });

    CameraController? controller;
    WebSocketChannel? channel;
    try {
      if (kIsWeb) {
        throw Exception(
          'Chế độ phát camera điện thoại chỉ hỗ trợ trên ứng dụng di động.',
        );
      }
      final cameras = await availableCameras();
      if (!mounted || epoch != _startEpoch) return;
      if (cameras.isEmpty) throw Exception('Thiết bị không có camera.');
      final back = cameras.where(
        (item) => item.lensDirection == CameraLensDirection.back,
      );
      final selected = back.isNotEmpty ? back.first : cameras.first;
      _sensorOrientation = Platform.isAndroid ? selected.sensorOrientation : 0;

      controller = CameraController(
        selected,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: Platform.isAndroid
            ? ImageFormatGroup.yuv420
            : ImageFormatGroup.bgra8888,
      );
      await controller.initialize();
      if (!mounted || epoch != _startEpoch) {
        await controller.dispose();
        return;
      }

      channel = WebSocketChannel.connect(
        phoneCameraWebSocketUri(mode: 'publish', key: code),
      );
      await channel.ready;
      if (!mounted || epoch != _startEpoch) {
        await controller.dispose();
        await channel.sink.close();
        return;
      }

      _camera = controller;
      _channel = channel;
      _subscription = channel.stream.listen(
        _handleServerMessage,
        onError: (Object error) {
          unawaited(_stop());
          if (!mounted) return;
          setState(() {
            _error = _friendlyStreamError(error);
            _status = 'Ngoại tuyến';
          });
        },
        onDone: () {
          unawaited(_stop());
          if (!mounted) return;
          setState(() {
            _streaming = false;
            _status = 'Camera đã ngắt kết nối';
          });
        },
      );

      await controller.startImageStream(_onCameraFrame);
      if (!mounted || epoch != _startEpoch) {
        await _stop();
        return;
      }
      setState(() {
        _streaming = true;
        _starting = false;
        _status = 'ĐANG PHÁT • $_fps FPS';
      });
    } catch (error) {
      if (_camera == null) {
        await controller?.dispose();
      }
      if (_channel == null) {
        try {
          await channel?.sink.close();
        } catch (_) {}
      }
      await _stop();
      if (!mounted || epoch != _startEpoch) return;
      setState(() {
        _starting = false;
        _error = _friendlyStreamError(error);
        _status = 'Không thể kết nối';
      });
    }
  }

  Future<void> _stop() async {
    _startEpoch++;
    final camera = _camera;
    _camera = null;
    _streaming = false;
    _starting = false;
    try {
      if (camera?.value.isStreamingImages == true) {
        await camera!.stopImageStream();
      }
    } catch (_) {}
    await camera?.dispose();
    await _subscription?.cancel();
    _subscription = null;
    try {
      await _channel?.sink.close();
    } catch (_) {}
    _channel = null;
    if (mounted) setState(() {});
  }

  void _handleServerMessage(dynamic message) {
    if (message is! String) return;
    try {
      final data = jsonDecode(message);
      if (data is! Map<String, dynamic>) return;
      if (data['type'] == 'paired') {
        if (!mounted) return;
        setState(() {
          _status = 'ĐANG PHÁT • $_fps FPS • ${data['cameraName'] ?? ''}';
        });
      } else if (data['type'] == 'ai_result') {
        final candidates = data['candidates'];
        if (candidates is List && candidates.isNotEmpty) {
          final first = Map<String, dynamic>.from(candidates.first as Map);
          if (!mounted) return;
          setState(() {
            _disease = (first['disease_name'] ?? '').toString();
            _confidence = (first['confidence'] as num?)?.toDouble();
            _aiStatus = (data['status'] ?? '').toString();
          });
        }
      } else if (data['type'] == 'ai_error') {
        if (!mounted) return;
        setState(() => _aiStatus = (data['message'] ?? 'Lỗi AI').toString());
      }
    } catch (_) {}
  }

  void _onCameraFrame(CameraImage frame) {
    if (!_streaming || _encoding || _channel == null) return;
    final now = DateTime.now();
    final intervalMs = (1000 / _fps).round();
    if (now.difference(_lastFrameAt).inMilliseconds < intervalMs) return;
    _lastFrameAt = now;
    _encoding = true;

    final payload = RawPhoneFramePayload.fromCameraImage(
      frame,
      rotationDegrees: _sensorOrientation,
    );
    if (payload == null) {
      _encoding = false;
      return;
    }

    compute(encodePhoneFrameToJpeg, payload).then((bytes) {
      if (bytes != null && _streaming) _channel?.sink.add(bytes);
    }).catchError((_) {}).whenComplete(() {
      _encoding = false;
    });
  }

  String _friendlyStreamError(Object error) {
    if (error is CameraException) {
      final code = error.code.toLowerCase();
      if (code.contains('denied') || code.contains('access')) {
        return 'Chưa có quyền truy cập camera. Vui lòng cấp quyền camera trong cài đặt thiết bị.';
      }
      return 'Không thể khởi tạo camera trên thiết bị này.';
    }
    final raw = error.toString().replaceFirst('Exception: ', '');
    if (raw.contains('WebSocket') ||
        raw.contains('SocketException') ||
        raw.contains('Connection refused')) {
      return 'Không thể kết nối tới máy chủ phát trực tiếp. Vui lòng kiểm tra mạng và mã ghép.';
    }
    return raw;
  }

  @override
  Widget build(BuildContext context) {
    final camera = _camera;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Điện thoại làm camera'),
        actions: [
          if (_streaming)
            TextButton(
              onPressed: _stop,
              style: TextButton.styleFrom(foregroundColor: AppColors.danger),
              child: const Text('Dừng'),
            ),
        ],
      ),
      body: GlassPageBackground(
        child: SafeArea(
          top: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            children: [
              GlassPanel(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TextField(
                      controller: _codeController,
                      enabled: !_streaming && !_starting,
                      textCapitalization: TextCapitalization.characters,
                      textInputAction: TextInputAction.done,
                      onSubmitted: (_) => _start(),
                      decoration: const InputDecoration(
                        labelText: 'Mã ghép camera',
                        hintText: 'Ví dụ: A7K9M2QP',
                        prefixIcon: Icon(Icons.link_rounded),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        const Text(
                          'Tốc độ khung hình:',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: AppColors.muted,
                          ),
                        ),
                        for (final fps in const [1, 3, 5])
                          ChoiceChip(
                            label: Text('$fps FPS'),
                            selected: _fps == fps,
                            onSelected: (_streaming || _starting)
                                ? null
                                : (_) => setState(() => _fps = fps),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              AspectRatio(
                aspectRatio: camera?.value.isInitialized == true
                    ? camera!.value.aspectRatio
                    : 4 / 3,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: Container(
                    color: const Color(0xFF101814),
                    child: camera?.value.isInitialized == true
                        ? CameraPreview(camera!)
                        : const Center(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.videocam_outlined,
                                  color: Colors.white54,
                                  size: 52,
                                ),
                                SizedBox(height: 8),
                                Text(
                                  'Chưa bật camera',
                                  style: TextStyle(
                                    color: Colors.white70,
                                    fontSize: 13.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              GlassPanel(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 10,
                          height: 10,
                          decoration: BoxDecoration(
                            color: _streaming
                                ? AppColors.pine
                                : AppColors.muted,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _status,
                            style: TextStyle(
                              color: _streaming
                                  ? AppColors.forest
                                  : AppColors.ink,
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (_disease.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      const Divider(height: 1),
                      const SizedBox(height: 10),
                      Text(
                        _disease,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      if (_confidence != null)
                        Text(
                          'Độ tin cậy: ${(_confidence! * 100).toStringAsFixed(1)}%',
                          style: const TextStyle(
                            color: AppColors.forest,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      if (_aiStatus.isNotEmpty)
                        Text(
                          _aiStatus,
                          style: const TextStyle(color: AppColors.muted),
                        ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 10),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.dangerBg,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _error!,
                          style: const TextStyle(
                            color: AppColors.danger,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  style: _streaming
                      ? FilledButton.styleFrom(
                          backgroundColor: AppColors.danger,
                        )
                      : null,
                  onPressed: _starting
                      ? null
                      : _streaming
                          ? _stop
                          : _start,
                  icon: _starting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : Icon(
                          _streaming
                              ? Icons.stop_rounded
                              : Icons.videocam_rounded,
                        ),
                  label: Text(
                    _starting
                        ? 'Đang kết nối...'
                        : _streaming
                            ? 'Dừng phát camera'
                            : 'Bắt đầu phát camera',
                  ),
                ),
              ),
              const SizedBox(height: 10),
              const Text(
                'Điện thoại chỉ đóng vai trò camera phát trực tiếp, không cần đăng nhập tài khoản.',
                textAlign: TextAlign.center,
                style: TextStyle(color: AppColors.muted, fontSize: 12.5),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

@visibleForTesting
class RawPhoneFramePayload {
  const RawPhoneFramePayload({
    required this.width,
    required this.height,
    required this.isBgra,
    required this.yBytes,
    required this.yRowStride,
    this.uBytes,
    this.vBytes,
    this.uvRowStride = 0,
    this.uvPixelStride = 1,
    this.rotationDegrees = 0,
  });

  final int width;
  final int height;
  final bool isBgra;
  final Uint8List yBytes;
  final int yRowStride;
  final Uint8List? uBytes;
  final Uint8List? vBytes;
  final int uvRowStride;
  final int uvPixelStride;
  final int rotationDegrees;

  static RawPhoneFramePayload? fromCameraImage(
    CameraImage image, {
    int rotationDegrees = 0,
  }) {
    if (image.planes.isEmpty || image.width <= 0 || image.height <= 0) {
      return null;
    }
    if (image.format.group == ImageFormatGroup.bgra8888) {
      final plane = image.planes.first;
      return RawPhoneFramePayload(
        width: image.width,
        height: image.height,
        isBgra: true,
        yBytes: Uint8List.fromList(plane.bytes),
        yRowStride: plane.bytesPerRow,
        rotationDegrees: rotationDegrees,
      );
    }
    if (image.planes.length < 3) return null;
    return RawPhoneFramePayload(
      width: image.width,
      height: image.height,
      isBgra: false,
      yBytes: Uint8List.fromList(image.planes[0].bytes),
      yRowStride: image.planes[0].bytesPerRow,
      uBytes: Uint8List.fromList(image.planes[1].bytes),
      vBytes: Uint8List.fromList(image.planes[2].bytes),
      uvRowStride: image.planes[1].bytesPerRow,
      uvPixelStride: image.planes[1].bytesPerPixel ?? 1,
      rotationDegrees: rotationDegrees,
    );
  }
}

@visibleForTesting
Uint8List? encodePhoneFrameToJpeg(RawPhoneFramePayload frame) {
  if (frame.width <= 0 || frame.height <= 0 || frame.yBytes.isEmpty) {
    return null;
  }
  imglib.Image rgb;
  if (frame.isBgra) {
    final minRowBytes = frame.width * 4;
    if (frame.yRowStride < minRowBytes) return null;
    final requiredBytes = (frame.height - 1) * frame.yRowStride + minRowBytes;
    if (frame.yBytes.length < requiredBytes) return null;
    rgb = imglib.Image.fromBytes(
      width: frame.width,
      height: frame.height,
      bytes: frame.yBytes.buffer,
      bytesOffset: frame.yBytes.offsetInBytes,
      numChannels: 4,
      rowStride: frame.yRowStride,
      order: imglib.ChannelOrder.bgra,
    );
  } else {
    final uBytes = frame.uBytes;
    final vBytes = frame.vBytes;
    if (uBytes == null ||
        vBytes == null ||
        uBytes.isEmpty ||
        vBytes.isEmpty ||
        frame.yRowStride <= 0 ||
        frame.uvRowStride < 0 ||
        (frame.height > 1 && frame.uvRowStride == 0) ||
        frame.uvPixelStride <= 0) {
      return null;
    }
    rgb = imglib.Image(width: frame.width, height: frame.height);
    for (var y = 0; y < frame.height; y++) {
      final yRow = frame.yRowStride * y;
      final uvRow = frame.uvRowStride * (y >> 1);
      for (var x = 0; x < frame.width; x++) {
        final yIdx = yRow + x;
        final uvIndex = uvRow + (x >> 1) * frame.uvPixelStride;
        if (yIdx < 0 ||
            uvIndex < 0 ||
            yIdx >= frame.yBytes.length ||
            uvIndex >= uBytes.length ||
            uvIndex >= vBytes.length) {
          continue;
        }
        final yf = frame.yBytes[yIdx].toDouble();
        final uf = uBytes[uvIndex].toDouble() - 128.0;
        final vf = vBytes[uvIndex].toDouble() - 128.0;
        final r = (yf + 1.402 * vf).round().clamp(0, 255);
        final g = (yf - 0.344136 * uf - 0.714136 * vf).round().clamp(0, 255);
        final b = (yf + 1.772 * uf).round().clamp(0, 255);
        rgb.setPixelRgb(x, y, r, g, b);
      }
    }
  }

  final normalizedRotation = ((frame.rotationDegrees % 360) + 360) % 360;
  if (normalizedRotation == 90 ||
      normalizedRotation == 180 ||
      normalizedRotation == 270) {
    rgb = imglib.copyRotate(rgb, angle: normalizedRotation);
  }

  if (rgb.width > 640) {
    final h = (rgb.height * 640 / rgb.width).round();
    rgb = imglib.copyResize(
      rgb,
      width: 640,
      height: math.max(1, h),
      interpolation: imglib.Interpolation.linear,
    );
  }
  return Uint8List.fromList(imglib.encodeJpg(rgb, quality: 68));
}
