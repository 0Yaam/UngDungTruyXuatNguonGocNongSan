import 'package:app/core/theme.dart';
import 'package:flutter/material.dart';

/// Clean, crisp page surface matching the agricultural design system.
/// Preserves the legacy widget name for zero breaking imports while avoiding
/// muddy pastel radial blobs and excessive repaint overhead.
class GlassPageBackground extends StatelessWidget {
  const GlassPageBackground({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: AppColors.canvas,
      child: child,
    );
  }
}

/// Crisp, high-contrast elevated surface card without GPU-heavy BackdropFilter blur.
class GlassPanel extends StatelessWidget {
  const GlassPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 16,
    this.blur = 0,
    this.borderColor,
    this.colors,
  });

  final Widget child;
  final EdgeInsets padding;
  final double radius;
  final double blur;
  final Color? borderColor;
  final List<Color>? colors;

  @override
  Widget build(BuildContext context) {
    final effectiveRadius = radius > 20 ? 16.0 : radius;
    final hasCustomTint = colors != null && colors!.isNotEmpty;
    final tint = hasCustomTint ? colors!.first : null;
    final isDangerTint = tint != null &&
        (tint.toARGB32() == 0xFFFFF1F2 ||
            (tint.r > 0.7 && tint.g < 0.45 && tint.b < 0.45));
    final backgroundColor = isDangerTint ? AppColors.dangerBg : AppColors.surface;
    final resolvedBorderColor =
        borderColor ?? (isDangerTint ? const Color(0xFFFCA5A5) : AppColors.border);

    final radiusGeo = BorderRadius.circular(effectiveRadius);

    return Container(
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: radiusGeo,
        border: Border.all(color: resolvedBorderColor),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0D123222),
            blurRadius: 12,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: Material(
        type: MaterialType.transparency,
        borderRadius: radiusGeo,
        clipBehavior: Clip.antiAlias,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}

/// Clean tinted icon badge without nested blur containers.
class GlassIconCapsule extends StatelessWidget {
  const GlassIconCapsule({
    super.key,
    required this.icon,
    this.size = 44,
    this.color = AppColors.ink,
  });

  final IconData icon;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.11),
        borderRadius: BorderRadius.circular((size * 0.32).clamp(10.0, 16.0)),
      ),
      child: Icon(icon, color: color, size: (size * 0.5).clamp(18.0, 28.0)),
    );
  }
}
