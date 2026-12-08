import 'package:app/core/theme.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

class LiveStreamEmbed extends StatelessWidget {
  const LiveStreamEmbed({super.key, required this.url});

  final String url;

  @override
  Widget build(BuildContext context) {
    return _UnsupportedStream(url: url);
  }
}

class _UnsupportedStream extends StatelessWidget {
  const _UnsupportedStream({required this.url});

  final String url;

  Future<void> _openExternal(BuildContext context) async {
    final uri = Uri.tryParse(url.trim());
    if (uri == null || !{'http', 'https'}.contains(uri.scheme.toLowerCase())) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Liên kết luồng phát không hợp lệ.')),
        );
      }
      return;
    }
    final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Không thể mở liên kết luồng phát.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFF141E18),
      alignment: Alignment.center,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.live_tv_rounded, color: Colors.white70, size: 32),
            const SizedBox(height: 8),
            const Text(
              'Luồng video nhúng ngoài ứng dụng',
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: Colors.white,
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.pine,
                minimumSize: const Size(0, 40),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 8,
                ),
              ),
              onPressed: () => _openExternal(context),
              icon: const Icon(Icons.open_in_new_rounded, size: 17),
              label: const Text('Mở liên kết ngoài'),
            ),
          ],
        ),
      ),
    );
  }
}
