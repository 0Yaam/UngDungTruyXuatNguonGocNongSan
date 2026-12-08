import 'package:app/core/theme.dart';
import 'package:flutter/material.dart';

class BlockchainBadge extends StatelessWidget {
  const BlockchainBadge({super.key, required this.status, this.txHash});

  final String status;
  final String? txHash;

  @override
  Widget build(BuildContext context) {
    final config = switch (status) {
      'confirmed' => (
        icon: Icons.verified_rounded,
        label: 'Đã xác nhận',
        fg: AppColors.pine,
        bg: AppColors.moss,
      ),
      'failed' => (
        icon: Icons.error_outline_rounded,
        label: 'Thất bại',
        fg: AppColors.danger,
        bg: AppColors.dangerBg,
      ),
      'skipped' => (
        icon: Icons.inventory_2_outlined,
        label: 'Lưu nội bộ',
        fg: AppColors.muted,
        bg: AppColors.surfaceSubtle,
      ),
      _ => (
        icon: Icons.schedule_rounded,
        label: 'Đang chờ',
        fg: AppColors.warning,
        bg: AppColors.warningBg,
      ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: config.bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: config.fg.withValues(alpha: 0.2)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(config.icon, size: 14, color: config.fg),
          const SizedBox(width: 5),
          Text(
            config.label,
            style: TextStyle(
              color: config.fg,
              fontWeight: FontWeight.w800,
              fontSize: 11.5,
            ),
          ),
          if (txHash != null && txHash!.isNotEmpty) ...[
            const SizedBox(width: 7),
            Container(
              width: 1,
              height: 11,
              color: config.fg.withValues(alpha: 0.28),
            ),
            const SizedBox(width: 7),
            Text(
              _minify(txHash!),
              style: TextStyle(
                color: config.fg,
                fontSize: 10.5,
                fontWeight: FontWeight.w700,
                fontFamily: 'monospace',
              ),
            ),
          ],
        ],
      ),
    );
  }

  String _minify(String value) {
    if (value.length <= 14) return value;
    return '${value.substring(0, 6)}...${value.substring(value.length - 4)}';
  }
}
