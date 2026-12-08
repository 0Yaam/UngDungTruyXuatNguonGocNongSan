import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: kLightSystemOverlay,
      child: Scaffold(
        backgroundColor: const Color(0xFFFFFCF4),
        body: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxHeight < 700;
            final contentWidth = constraints.maxWidth.clamp(0.0, 520.0);
            final titleSize = constraints.maxWidth < 360 ? 28.0 : 32.0;

            return Stack(
              children: [
                Positioned.fill(
                  child: Image.asset(
                    'assets/images/welcome-hero.png',
                    fit: BoxFit.cover,
                    alignment: const Alignment(0, 0.38),
                  ),
                ),
                Positioned.fill(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Colors.white.withValues(alpha: 0.25),
                          Colors.white.withValues(alpha: 0.04),
                          Colors.white.withValues(alpha: 0.88),
                        ],
                        stops: const [0, 0.52, 0.78],
                      ),
                    ),
                  ),
                ),
                Column(
                  children: [
                    Expanded(
                      child: SafeArea(
                        bottom: false,
                        child: SingleChildScrollView(
                          child: Align(
                            alignment: Alignment.topCenter,
                            child: SizedBox(
                              width: contentWidth,
                              child: Padding(
                                padding: EdgeInsets.fromLTRB(
                                  24,
                                  compact ? 18 : 34,
                                  24,
                                  12,
                                ),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const _LogoMark(),
                                    const SizedBox(height: 8),
                                    const Text(
                                      'AgriTrace',
                                      style: TextStyle(
                                        color: Color(0xFF14532D),
                                        fontSize: 22,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                    SizedBox(height: compact ? 10 : 16),
                                    Text(
                                      'Truy xuất\nnguồn gốc nông sản',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                        color: const Color(0xFF14532D),
                                        fontSize: titleSize,
                                        fontWeight: FontWeight.w900,
                                        height: 1.14,
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                    const Text(
                                      'Minh bạch từ nông trại đến bàn ăn',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                        color: Color(0xFF4B5E52),
                                        fontSize: 14.5,
                                        fontWeight: FontWeight.w600,
                                        height: 1.35,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    Container(
                      width: double.infinity,
                      constraints: BoxConstraints(
                        maxHeight: constraints.maxHeight * 0.52,
                      ),
                      decoration: const BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.vertical(
                          top: Radius.circular(28),
                        ),
                        boxShadow: [
                          BoxShadow(
                            color: Color(0x1C143F1E),
                            blurRadius: 24,
                            offset: Offset(0, -8),
                          ),
                        ],
                      ),
                      child: SafeArea(
                        top: false,
                        child: SingleChildScrollView(
                          padding: EdgeInsets.fromLTRB(
                            22,
                            compact ? 18 : 22,
                            22,
                            compact ? 14 : 18,
                          ),
                          child: Center(
                            child: SizedBox(
                              width: contentWidth,
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  SizedBox(
                                    width: double.infinity,
                                    height: 52,
                                    child: FilledButton.icon(
                                      onPressed: () => Navigator.pushNamed(
                                        context,
                                        AppRouter.login,
                                      ),
                                      icon: const Icon(
                                        Icons.login_rounded,
                                        size: 20,
                                      ),
                                      label: const Text('Đăng nhập'),
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  SizedBox(
                                    width: double.infinity,
                                    height: 50,
                                    child: OutlinedButton.icon(
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: AppColors.pine,
                                        side: const BorderSide(
                                          color: AppColors.pine,
                                          width: 1.4,
                                        ),
                                      ),
                                      onPressed: () => Navigator.pushNamed(
                                        context,
                                        AppRouter.register,
                                      ),
                                      icon: const Icon(
                                        Icons.person_add_alt_1_outlined,
                                        size: 20,
                                      ),
                                      label: const Text('Tạo tài khoản mới'),
                                    ),
                                  ),
                                  const SizedBox(height: 12),
                                  const _DividerLabel(),
                                  const SizedBox(height: 12),
                                  SizedBox(
                                    width: double.infinity,
                                    height: 48,
                                    child: ElevatedButton.icon(
                                      onPressed: () => Navigator.pushNamed(
                                        context,
                                        AppRouter.scanner,
                                      ),
                                      icon: const Icon(
                                        Icons.qr_code_scanner_rounded,
                                        size: 20,
                                      ),
                                      label: const Text(
                                        'Quét QR truy xuất không cần tài khoản',
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  SizedBox(
                                    width: double.infinity,
                                    height: 46,
                                    child: TextButton.icon(
                                      onPressed: () => Navigator.pushNamed(
                                        context,
                                        AppRouter.phoneCamera,
                                      ),
                                      icon: const Icon(
                                        Icons.videocam_outlined,
                                        size: 20,
                                      ),
                                      label: const Text('Điện thoại làm camera'),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _LogoMark extends StatelessWidget {
  const _LogoMark();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 68,
      height: 50,
      child: CustomPaint(painter: _LogoMarkPainter()),
    );
  }
}

class _LogoMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final green = Paint()..color = const Color(0xFF17671E);
    final lightGreen = Paint()..color = const Color(0xFF4DA43A);
    final sun = Paint()..color = const Color(0xFFFFC300);

    canvas.drawCircle(Offset(size.width * 0.28, size.height * 0.56), 12.5, sun);

    final field = Path()
      ..moveTo(size.width * 0.22, size.height * 0.64)
      ..quadraticBezierTo(
        size.width * 0.48,
        size.height * 0.38,
        size.width * 0.88,
        size.height * 0.54,
      )
      ..lineTo(size.width * 0.74, size.height * 0.82)
      ..quadraticBezierTo(
        size.width * 0.48,
        size.height * 0.88,
        size.width * 0.18,
        size.height * 0.72,
      )
      ..close();
    canvas.drawPath(field, green);

    final stripe = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 3.5
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(size.width * 0.34, size.height * 0.68),
      Offset(size.width * 0.76, size.height * 0.58),
      stripe,
    );
    canvas.drawLine(
      Offset(size.width * 0.48, size.height * 0.80),
      Offset(size.width * 0.64, size.height * 0.52),
      stripe,
    );

    final stem = Paint()
      ..color = const Color(0xFF17671E)
      ..strokeWidth = 3.5
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(size.width * 0.55, size.height * 0.45),
      Offset(size.width * 0.55, size.height * 0.14),
      stem,
    );

    final leftLeaf = Path()
      ..moveTo(size.width * 0.55, size.height * 0.25)
      ..quadraticBezierTo(
        size.width * 0.34,
        size.height * 0.04,
        size.width * 0.32,
        size.height * 0.28,
      )
      ..quadraticBezierTo(
        size.width * 0.45,
        size.height * 0.32,
        size.width * 0.55,
        size.height * 0.25,
      );
    final rightLeaf = Path()
      ..moveTo(size.width * 0.57, size.height * 0.22)
      ..quadraticBezierTo(
        size.width * 0.82,
        size.height * 0.02,
        size.width * 0.78,
        size.height * 0.30,
      )
      ..quadraticBezierTo(
        size.width * 0.66,
        size.height * 0.34,
        size.width * 0.57,
        size.height * 0.22,
      );
    canvas.drawPath(leftLeaf, lightGreen);
    canvas.drawPath(rightLeaf, lightGreen);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _DividerLabel extends StatelessWidget {
  const _DividerLabel();

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        return Row(
          children: [
            const Expanded(child: Divider(color: AppColors.border, thickness: 1)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: (constraints.maxWidth - 48).clamp(80.0, 260.0),
                ),
                child: const Text(
                  'hoặc tiếp tục nhanh',
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: AppColors.muted,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
            const Expanded(child: Divider(color: AppColors.border, thickness: 1)),
          ],
        );
      },
    );
  }
}
