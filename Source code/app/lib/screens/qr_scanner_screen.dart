import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    facing: CameraFacing.back,
    torchEnabled: false,
  );

  bool _navigated = false;
  bool _torchEnabled = false;
  bool _manualInputOpen = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _navigateToTrace(String batchId) async {
    if (_navigated || batchId.isEmpty) return;
    _navigated = true;
    try {
      await _controller.stop();
    } catch (_) {}
    if (!mounted) return;
    Navigator.pushReplacementNamed(
      context,
      '${AppRouter.trace}?batchId=${Uri.encodeQueryComponent(batchId)}',
    );
  }

  void _onDetect(BarcodeCapture capture) {
    if (_navigated || _manualInputOpen) return;

    final barcode = capture.barcodes.isEmpty ? null : capture.barcodes.first;
    final rawValue = barcode?.rawValue?.trim();
    if (rawValue == null || rawValue.isEmpty) return;

    final batchId = _extractBatchId(rawValue);
    if (batchId.isEmpty) return;

    _navigateToTrace(batchId);
  }

  Future<void> _openManualInput() async {
    if (_manualInputOpen || _navigated) return;
    _manualInputOpen = true;
    final String? submitted;
    try {
      submitted = await showDialog<String>(
        context: context,
        builder: (_) => const _ManualCodeDialog(),
      );
    } finally {
      _manualInputOpen = false;
    }
    if (!mounted || submitted == null || submitted.trim().isEmpty) return;
    final batchId = _extractBatchId(submitted.trim());
    if (batchId.isEmpty) return;
    await _navigateToTrace(batchId);
  }

  String _extractBatchId(String raw) {
    final trimmed = raw.trim();
    final keyMatch = RegExp(
      r'(?:batchId|productId)=([A-Za-z0-9_-]+)',
    ).firstMatch(trimmed);
    if (keyMatch != null) {
      return keyMatch.group(1) ?? trimmed;
    }

    final uri = Uri.tryParse(trimmed);
    if (uri == null) return trimmed;

    if (uri.queryParameters['batchId']?.isNotEmpty == true) {
      return uri.queryParameters['batchId']!;
    }

    if (uri.queryParameters['productId']?.isNotEmpty == true) {
      return uri.queryParameters['productId']!;
    }

    if (uri.fragment.isNotEmpty &&
        (uri.fragment.startsWith('/') ||
            uri.fragment.contains('trace') ||
            uri.fragment.contains('batchId') ||
            uri.fragment.contains('productId'))) {
      final fragmentUri = Uri.tryParse(uri.fragment);
      if (fragmentUri != null) {
        if (fragmentUri.queryParameters['batchId']?.isNotEmpty == true) {
          return fragmentUri.queryParameters['batchId']!;
        }
        if (fragmentUri.queryParameters['productId']?.isNotEmpty == true) {
          return fragmentUri.queryParameters['productId']!;
        }
        final fragSegments =
            fragmentUri.pathSegments.where((s) => s.isNotEmpty).toList();
        if (fragSegments.isNotEmpty) {
          return fragSegments.last;
        }
      }
    }

    final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
    if (segments.isNotEmpty) {
      return segments.last;
    }

    return trimmed;
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: kDarkSystemOverlay,
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(
          fit: StackFit.expand,
          children: [
            MobileScanner(
              controller: _controller,
              onDetect: _onDetect,
              errorBuilder: (context, error, _) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.videocam_off_rounded,
                        color: Colors.white70,
                        size: 52,
                      ),
                      const SizedBox(height: 12),
                      const Text(
                        'Không thể mở camera quét mã QR.\nVui lòng cấp quyền camera hoặc nhập mã thủ công.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.white, height: 1.5),
                      ),
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: _openManualInput,
                        icon: const Icon(Icons.keyboard_rounded),
                        label: const Text('Nhập mã thủ công'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Colors.black.withValues(alpha: 0.65),
                      Colors.transparent,
                      Colors.black.withValues(alpha: 0.72),
                    ],
                    stops: const [0, 0.35, 1],
                  ),
                ),
              ),
            ),
            SafeArea(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final compactHeight = constraints.maxHeight < 460;
                  final frameSize = (constraints.maxHeight -
                          (compactHeight ? 168 : 240))
                      .clamp(120.0, 252.0);
                  return Padding(
                    padding: EdgeInsets.fromLTRB(
                      18,
                      compactHeight ? 8 : 12,
                      18,
                      compactHeight ? 12 : 22,
                    ),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            _ScannerIconButton(
                              icon: Icons.arrow_back_rounded,
                              tooltip: 'Quay lại',
                              onTap: () => Navigator.pop(context),
                            ),
                            const SizedBox(width: 12),
                            const Expanded(
                              child: Text(
                                'Quét mã QR truy xuất',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 19,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            _ScannerIconButton(
                              icon: _torchEnabled
                                  ? Icons.flash_on_rounded
                                  : Icons.flash_off_rounded,
                              tooltip: _torchEnabled
                                  ? 'Tắt đèn flash'
                                  : 'Bật đèn flash',
                              onTap: () async {
                                final messenger = ScaffoldMessenger.of(context);
                                try {
                                  await _controller.toggleTorch();
                                  if (!mounted) return;
                                  setState(
                                    () => _torchEnabled = !_torchEnabled,
                                  );
                                } catch (_) {
                                  if (!mounted) return;
                                  messenger.showSnackBar(
                                    const SnackBar(
                                      content: Text(
                                        'Thiết bị không hỗ trợ đèn flash.',
                                      ),
                                    ),
                                  );
                                }
                              },
                            ),
                          ],
                        ),
                        if (!compactHeight) ...[
                          const SizedBox(height: 16),
                          const Text(
                            'Đưa mã QR trên bao bì nông sản vào trong khung hình',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 14,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ],
                        const Spacer(),
                        Container(
                          width: frameSize,
                          height: frameSize,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(24),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.55),
                              width: 1.5,
                            ),
                          ),
                          child: const Stack(
                            children: [
                              Positioned(
                                top: 12,
                                left: 12,
                                child: _CornerMarker(
                                  alignment: Alignment.topLeft,
                                ),
                              ),
                              Positioned(
                                top: 12,
                                right: 12,
                                child: _CornerMarker(
                                  alignment: Alignment.topRight,
                                ),
                              ),
                              Positioned(
                                bottom: 12,
                                left: 12,
                                child: _CornerMarker(
                                  alignment: Alignment.bottomLeft,
                                ),
                              ),
                              Positioned(
                                bottom: 12,
                                right: 12,
                                child: _CornerMarker(
                                  alignment: Alignment.bottomRight,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const Spacer(),
                        SizedBox(
                          width: double.infinity,
                          height: 50,
                          child: FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.white,
                              foregroundColor: AppColors.forest,
                            ),
                            onPressed: _openManualInput,
                            icon: const Icon(Icons.keyboard_rounded),
                            label: const Text('Nhập mã lô thủ công'),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ScannerIconButton extends StatelessWidget {
  const _ScannerIconButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.white.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: SizedBox(
            width: 46,
            height: 46,
            child: Icon(icon, color: Colors.white),
          ),
        ),
      ),
    );
  }
}

class _CornerMarker extends StatelessWidget {
  const _CornerMarker({required this.alignment});

  final Alignment alignment;

  @override
  Widget build(BuildContext context) {
    final isTop = alignment.y < 0;
    final isLeft = alignment.x < 0;

    return SizedBox(
      width: 28,
      height: 28,
      child: CustomPaint(
        painter: _CornerPainter(isTop: isTop, isLeft: isLeft),
      ),
    );
  }
}

class _CornerPainter extends CustomPainter {
  const _CornerPainter({required this.isTop, required this.isLeft});

  final bool isTop;
  final bool isLeft;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = const Color(0xFF4ADE80)
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round;

    final startX = isLeft ? 0.0 : size.width;
    final endX = isLeft ? size.width * 0.72 : size.width * 0.28;
    final startY = isTop ? 0.0 : size.height;
    final endY = isTop ? size.height * 0.72 : size.height * 0.28;

    canvas.drawLine(Offset(startX, startY), Offset(endX, startY), paint);
    canvas.drawLine(Offset(startX, startY), Offset(startX, endY), paint);
  }

  @override
  bool shouldRepaint(covariant _CornerPainter oldDelegate) {
    return oldDelegate.isTop != isTop || oldDelegate.isLeft != isLeft;
  }
}

class _ManualCodeDialog extends StatefulWidget {
  const _ManualCodeDialog();

  @override
  State<_ManualCodeDialog> createState() => _ManualCodeDialogState();
}

class _ManualCodeDialogState extends State<_ManualCodeDialog> {
  final _controller = TextEditingController();
  String? _errorText;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final value = _controller.text.trim();
    if (value.isEmpty) {
      setState(() => _errorText = 'Vui lòng nhập mã lô hoặc đường dẫn QR');
      return;
    }
    Navigator.pop(context, value);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Nhập mã truy xuất'),
      content: TextField(
        controller: _controller,
        autofocus: true,
        textInputAction: TextInputAction.search,
        onChanged: (_) {
          if (_errorText != null) setState(() => _errorText = null);
        },
        decoration: InputDecoration(
          labelText: 'Mã lô hoặc đường dẫn QR',
          hintText: 'VD: DL-CUCHI-2610-05',
          errorText: _errorText,
        ),
        onSubmitted: (_) => _submit(),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Hủy'),
        ),
        FilledButton(
          onPressed: _submit,
          child: const Text('Tra cứu'),
        ),
      ],
    );
  }
}
