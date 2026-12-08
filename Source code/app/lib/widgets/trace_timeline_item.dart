import 'package:app/core/theme.dart';
import 'package:app/models/trace_event.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/blockchain_badge.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:video_player/video_player.dart';

class TraceTimelineItem extends StatefulWidget {
  const TraceTimelineItem({
    super.key,
    required this.event,
    required this.dateText,
    required this.isLast,
    this.onVerify,
    this.verifying = false,
    this.verifyResult,
  });

  final TraceEvent event;
  final String dateText;
  final bool isLast;
  final VoidCallback? onVerify;
  final bool verifying;
  final Map<String, dynamic>? verifyResult;

  @override
  State<TraceTimelineItem> createState() => _TraceTimelineItemState();
}

class _TraceTimelineItemState extends State<TraceTimelineItem> {
  bool _expanded = false;

  void _copy(String label, String value) {
    Clipboard.setData(ClipboardData(text: value));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Đã sao chép $label')),
    );
  }

  void _openImage(String imageUrl) {
    final maxImageHeight = (MediaQuery.sizeOf(context).height * 0.65)
        .clamp(180.0, 560.0);
    showDialog<void>(
      context: context,
      builder: (dialogContext) => Dialog(
        insetPadding: const EdgeInsets.all(16),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Ảnh minh chứng',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Đóng',
                    onPressed: () => Navigator.of(dialogContext).pop(),
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
              ConstrainedBox(
                constraints: BoxConstraints(maxHeight: maxImageHeight),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: InteractiveViewer(
                    minScale: 0.8,
                    maxScale: 4,
                    child: Image.network(
                      imageUrl,
                      fit: BoxFit.contain,
                      loadingBuilder: (_, child, progress) => progress == null
                          ? child
                          : const SizedBox(
                              height: 200,
                              child: Center(child: CircularProgressIndicator()),
                            ),
                      errorBuilder: (_, _, _) => Container(
                        height: 200,
                        color: AppColors.surfaceSubtle,
                        alignment: Alignment.center,
                        child: const Icon(Icons.broken_image_outlined),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openVideo(String videoUrl) {
    showDialog<void>(
      context: context,
      builder: (_) => _EventVideoDialog(videoUrl: videoUrl),
    );
  }

  @override
  Widget build(BuildContext context) {
    final accent = _accentForEvent(widget.event.eventType);
    final detailsEntries = readableTraceDetails(widget.event.details);
    final verifyStatus = widget.verifyResult?['verified'];

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 24,
            child: Column(
              children: [
                const SizedBox(height: 16),
                Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(
                    color: accent,
                    shape: BoxShape.circle,
                    border: Border.all(color: Colors.white, width: 2.5),
                    boxShadow: [
                      BoxShadow(
                        color: accent.withValues(alpha: 0.3),
                        blurRadius: 6,
                      ),
                    ],
                  ),
                ),
                if (!widget.isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.only(top: 4),
                      color: AppColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: widget.isLast ? 0 : 12),
              child: AnimatedSize(
                duration: const Duration(milliseconds: 200),
                curve: Curves.easeOutCubic,
                alignment: Alignment.topCenter,
                child: Material(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(14),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => setState(() => _expanded = !_expanded),
                    child: Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: _expanded
                              ? accent.withValues(alpha: 0.45)
                              : AppColors.border,
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.center,
                            children: [
                              Container(
                                width: 32,
                                height: 32,
                                decoration: BoxDecoration(
                                  color: accent.withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(9),
                                ),
                                child: Icon(
                                  _iconForEvent(widget.event.eventType),
                                  color: accent,
                                  size: 18,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      widget.event.eventLabel,
                                      style: TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w800,
                                        color: accent,
                                      ),
                                    ),
                                    Text(
                                      widget.dateText,
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w600,
                                        color: AppColors.muted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                _expanded
                                    ? Icons.keyboard_arrow_up_rounded
                                    : Icons.keyboard_arrow_down_rounded,
                                color: AppColors.muted,
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Text(
                            widget.event.description.isEmpty
                                ? 'Sự kiện không có mô tả'
                                : widget.event.description,
                            maxLines: _expanded ? null : 3,
                            overflow: _expanded
                                ? TextOverflow.visible
                                : TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 14.5,
                              height: 1.45,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                            ),
                          ),
                          if (widget.event.recordedByName.isNotEmpty) ...[
                            const SizedBox(height: 6),
                            Text(
                              'Ghi bởi ${widget.event.recordedByName}',
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: AppColors.muted,
                              ),
                            ),
                          ],
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              BlockchainBadge(
                                status: widget.event.onChainStatus,
                                txHash: widget.event.txHash,
                              ),
                              if (detailsEntries.isNotEmpty)
                                _MiniBadge(
                                  label: '${detailsEntries.length} chi tiết',
                                  background: AppColors.surfaceSubtle,
                                  foreground: AppColors.ink,
                                ),
                              if (widget.event.images.isNotEmpty ||
                                  widget.event.videos.isNotEmpty)
                                _MiniBadge(
                                  label:
                                      '${widget.event.images.length + widget.event.videos.length} minh chứng',
                                  background: AppColors.moss,
                                  foreground: AppColors.pine,
                                ),
                              if (widget.event.blockNumber != null)
                                _MiniBadge(
                                  label: 'Block #${widget.event.blockNumber}',
                                  background: const Color(0xFFF3EEFF),
                                  foreground: const Color(0xFF5B3DB5),
                                ),
                            ],
                          ),
                          if (_expanded) ...[
                            const Padding(
                              padding: EdgeInsets.symmetric(vertical: 12),
                              child: Divider(height: 1),
                            ),
                            if (detailsEntries.isNotEmpty) ...[
                              const _SectionTitle('Thông tin chi tiết'),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: detailsEntries
                                    .map(
                                      (entry) => _MiniBadge(
                                        label: '${entry.$1}: ${entry.$2}',
                                        background: AppColors.surfaceSubtle,
                                        foreground: AppColors.ink,
                                      ),
                                    )
                                    .toList(),
                              ),
                              const SizedBox(height: 12),
                            ],
                            if (widget.event.images.isNotEmpty) ...[
                              const _SectionTitle('Hình ảnh đính kèm'),
                              const SizedBox(height: 8),
                              SizedBox(
                                height: 84,
                                child: ListView.separated(
                                  scrollDirection: Axis.horizontal,
                                  itemBuilder: (context, index) {
                                    final image = widget.event.images[index];
                                    return InkWell(
                                      borderRadius: BorderRadius.circular(12),
                                      onTap: () => _openImage(image),
                                      child: ClipRRect(
                                        borderRadius: BorderRadius.circular(12),
                                        child: Image.network(
                                          image,
                                          width: 104,
                                          height: 84,
                                          fit: BoxFit.cover,
                                          cacheWidth: 312,
                                          loadingBuilder: (_, child, progress) =>
                                              progress == null
                                              ? child
                                              : Container(
                                                  width: 104,
                                                  height: 84,
                                                  color: AppColors.moss,
                                                  alignment: Alignment.center,
                                                  child: const Icon(
                                                    Icons.image_outlined,
                                                    color: AppColors.pine,
                                                  ),
                                                ),
                                          errorBuilder: (_, _, _) => Container(
                                            width: 104,
                                            height: 84,
                                            color: AppColors.surfaceSubtle,
                                            alignment: Alignment.center,
                                            child: const Icon(
                                              Icons.broken_image_rounded,
                                              color: AppColors.muted,
                                            ),
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                  separatorBuilder: (_, _) =>
                                      const SizedBox(width: 8),
                                  itemCount: widget.event.images.length,
                                ),
                              ),
                              const SizedBox(height: 12),
                            ],
                            if (widget.event.videos.isNotEmpty) ...[
                              const _SectionTitle('Video minh chứng'),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: widget.event.videos
                                    .asMap()
                                    .entries
                                    .map(
                                      (entry) => OutlinedButton.icon(
                                        onPressed: () =>
                                            _openVideo(entry.value),
                                        icon: const Icon(
                                          Icons.play_circle_outline_rounded,
                                          size: 18,
                                        ),
                                        label: Text('Video ${entry.key + 1}'),
                                      ),
                                    )
                                    .toList(),
                              ),
                              const SizedBox(height: 12),
                            ],
                            if (widget.event.dataHash != null ||
                                widget.event.txHash != null ||
                                widget.event.blockNumber != null) ...[
                              const _SectionTitle('Dấu vết blockchain'),
                              const SizedBox(height: 8),
                              if (widget.event.dataHash != null &&
                                  widget.event.dataHash!.isNotEmpty)
                                _InfoLine(
                                  label: 'Data Hash',
                                  value: widget.event.dataHash!,
                                  mono: true,
                                  onCopy: () => _copy(
                                    'Data Hash',
                                    widget.event.dataHash!,
                                  ),
                                ),
                              if (widget.event.txHash != null &&
                                  widget.event.txHash!.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                _InfoLine(
                                  label: 'Tx Hash',
                                  value: widget.event.txHash!,
                                  mono: true,
                                  onCopy: () =>
                                      _copy('Tx Hash', widget.event.txHash!),
                                ),
                              ],
                              const SizedBox(height: 12),
                            ],
                            if (widget.onVerify != null) ...[
                              Wrap(
                                spacing: 10,
                                runSpacing: 8,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  FilledButton.icon(
                                    onPressed: widget.verifying
                                        ? null
                                        : widget.onVerify,
                                    icon: widget.verifying
                                        ? const SizedBox(
                                            width: 15,
                                            height: 15,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                              color: Colors.white,
                                            ),
                                          )
                                        : const Icon(
                                            Icons.verified_outlined,
                                            size: 18,
                                          ),
                                    label: Text(
                                      widget.verifying
                                          ? 'Đang kiểm tra...'
                                          : 'Xác minh blockchain',
                                    ),
                                  ),
                                  if (verifyStatus != null)
                                    _VerifyResultChip(
                                      verified: verifyStatus == true,
                                      isError:
                                          widget.verifyResult?['error'] == true,
                                    ),
                                ],
                              ),
                            ],
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  static Color _accentForEvent(String type) {
    switch (type) {
      case 'SEEDING':
        return const Color(0xFF1F7A3E);
      case 'FERTILIZING':
        return const Color(0xFFB45309);
      case 'WATERING':
        return const Color(0xFF0369A1);
      case 'PEST_CONTROL':
      case 'PESTICIDE':
        return const Color(0xFFC2410C);
      case 'HARVESTING':
        return const Color(0xFF6D28D9);
      case 'PROCESSING':
        return const Color(0xFF1D4ED8);
      case 'PACKAGING':
        return const Color(0xFFBE185D);
      case 'SHIPPING':
        return const Color(0xFF0F766E);
      case 'QUALITY_CHECK':
        return const Color(0xFF0284C7);
      default:
        return AppColors.pine;
    }
  }

  static IconData _iconForEvent(String type) {
    switch (type) {
      case 'SEEDING':
        return Icons.spa_rounded;
      case 'FERTILIZING':
        return Icons.science_outlined;
      case 'WATERING':
        return Icons.water_drop_outlined;
      case 'PEST_CONTROL':
      case 'PESTICIDE':
        return Icons.shield_outlined;
      case 'HARVESTING':
        return Icons.agriculture_rounded;
      case 'PROCESSING':
        return Icons.precision_manufacturing_outlined;
      case 'PACKAGING':
        return Icons.inventory_2_outlined;
      case 'SHIPPING':
        return Icons.local_shipping_outlined;
      case 'QUALITY_CHECK':
        return Icons.fact_check_outlined;
      default:
        return Icons.timeline_rounded;
    }
  }
}

class _VerifyResultChip extends StatelessWidget {
  const _VerifyResultChip({required this.verified, required this.isError});

  final bool verified;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final bg = verified
        ? const Color(0xFFDCFCE7)
        : isError
        ? AppColors.warningBg
        : AppColors.dangerBg;
    final fg = verified
        ? const Color(0xFF166534)
        : isError
        ? AppColors.warning
        : AppColors.danger;
    final text = verified
        ? 'Dữ liệu khớp với blockchain'
        : isError
        ? 'Không thể kết nối blockchain để kiểm tra'
        : 'Dữ liệu không khớp với blockchain';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w700,
          color: fg,
        ),
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.label);

  final String label;

  @override
  Widget build(BuildContext context) {
    return Text(
      label,
      style: const TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w800,
        color: AppColors.muted,
      ),
    );
  }
}

class _MiniBadge extends StatelessWidget {
  const _MiniBadge({
    required this.label,
    required this.background,
    required this.foreground,
  });

  final String label;
  final Color background;
  final Color foreground;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: foreground,
          fontSize: 11.5,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _InfoLine extends StatelessWidget {
  const _InfoLine({
    required this.label,
    required this.value,
    this.mono = false,
    this.onCopy,
  });

  final String label;
  final String value;
  final bool mono;
  final VoidCallback? onCopy;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      decoration: BoxDecoration(
        color: AppColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: AppColors.muted,
                  ),
                ),
                const SizedBox(height: 2),
                SelectableText(
                  value,
                  style: TextStyle(
                    fontSize: mono ? 11 : 13,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                    fontFamily: mono ? 'monospace' : null,
                  ),
                ),
              ],
            ),
          ),
          if (onCopy != null)
            IconButton(
              tooltip: 'Sao chép $label',
              onPressed: onCopy,
              icon: const Icon(Icons.copy_rounded, size: 18),
              color: AppColors.muted,
            ),
        ],
      ),
    );
  }
}

class _EventVideoDialog extends StatefulWidget {
  const _EventVideoDialog({required this.videoUrl});

  final String videoUrl;

  @override
  State<_EventVideoDialog> createState() => _EventVideoDialogState();
}

class _EventVideoDialogState extends State<_EventVideoDialog> {
  VideoPlayerController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final uri = Uri.tryParse(widget.videoUrl);
    if (uri == null || !uri.hasScheme) {
      if (mounted) setState(() => _error = 'Đường dẫn video không hợp lệ.');
      return;
    }
    final controller = VideoPlayerController.networkUrl(uri);
    try {
      await controller.initialize();
      await controller.setLooping(true);
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() => _controller = controller);
      await controller.play();
    } catch (_) {
      if (_controller == controller) {
        _controller = null;
      }
      await controller.dispose();
      if (mounted) {
        setState(() {
          _controller = null;
          _error = 'Không thể phát video này.';
        });
      }
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final maxVideoHeight = (MediaQuery.sizeOf(context).height * 0.5)
        .clamp(160.0, 420.0);
    return Dialog(
      insetPadding: const EdgeInsets.all(16),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(14),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Video minh chứng',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Đóng',
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  _error!,
                  style: const TextStyle(color: AppColors.danger),
                ),
              )
            else if (_controller == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 24),
                child: CircularProgressIndicator(),
              )
            else
              ValueListenableBuilder<VideoPlayerValue>(
                valueListenable: _controller!,
                builder: (context, value, _) => Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ConstrainedBox(
                      constraints: BoxConstraints(maxHeight: maxVideoHeight),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: AspectRatio(
                          aspectRatio: value.aspectRatio == 0
                              ? 16 / 9
                              : value.aspectRatio,
                          child: VideoPlayer(_controller!),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    VideoProgressIndicator(
                      _controller!,
                      allowScrubbing: true,
                      colors: const VideoProgressColors(
                        playedColor: AppColors.pine,
                        bufferedColor: AppColors.leaf,
                      ),
                    ),
                    const SizedBox(height: 8),
                    FilledButton.icon(
                      onPressed: () async {
                        final controller = _controller;
                        if (controller == null) return;
                        if (controller.value.isPlaying) {
                          await controller.pause();
                        } else {
                          await controller.play();
                        }
                      },
                      icon: Icon(
                        value.isPlaying
                            ? Icons.pause_rounded
                            : Icons.play_arrow_rounded,
                      ),
                      label: Text(value.isPlaying ? 'Tạm dừng' : 'Phát'),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
