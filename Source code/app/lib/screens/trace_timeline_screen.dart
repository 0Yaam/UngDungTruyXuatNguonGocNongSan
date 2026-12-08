import 'package:app/core/api_client.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/farming_area.dart';
import 'package:app/models/full_trace.dart';
import 'package:app/models/product.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/farming_area_map_card.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:app/widgets/live_camera_section.dart';
import 'package:app/widgets/trace_timeline_item.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

class TraceTimelineScreen extends ConsumerStatefulWidget {
  const TraceTimelineScreen({super.key, required this.productId});

  final String productId;

  @override
  ConsumerState<TraceTimelineScreen> createState() =>
      _TraceTimelineScreenState();
}

class _TraceTimelineScreenState extends ConsumerState<TraceTimelineScreen> {
  final Map<String, Map<String, dynamic>> _verifyResults = {};
  String? _verifyingEventId;

  Future<void> _verifyEvent(String eventId) async {
    if (_verifyingEventId != null) return;
    setState(() => _verifyingEventId = eventId);
    try {
      final result = await ref.read(traceServiceProvider).verifyEvent(eventId);
      if (!mounted) return;
      setState(() => _verifyResults[eventId] = result);
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _verifyResults[eventId] = {'verified': false, 'error': true},
      );
    } finally {
      if (mounted) {
        setState(() => _verifyingEventId = null);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cleanId = widget.productId.trim();
    if (cleanId.isEmpty) {
      return AnnotatedRegion<SystemUiOverlayStyle>(
        value: kLightSystemOverlay,
        child: Scaffold(
          backgroundColor: AppColors.canvas,
          appBar: AppBar(title: const Text('Truy xuất nguồn gốc')),
          body: const Center(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: _StatePanel(
                icon: Icons.qr_code_2_rounded,
                title: 'Thiếu mã truy xuất',
                message: 'Vui lòng quét mã QR hoặc nhập mã lô hợp lệ để tra cứu.',
              ),
            ),
          ),
        ),
      );
    }

    final traceAsync = ref.watch(fullTraceProvider(cleanId));
    final dateTimeFormat = DateFormat('dd/MM/yyyy HH:mm');
    final shortDateFormat = DateFormat('dd/MM/yyyy');

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: kLightSystemOverlay,
      child: Scaffold(
        backgroundColor: AppColors.canvas,
        body: SafeArea(
          child: traceAsync.when(
            loading: () => const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: _StatePanel(
                  icon: Icons.hourglass_bottom_rounded,
                  title: 'Đang tải dữ liệu truy xuất',
                  message:
                      'Hệ thống đang tổng hợp thông tin lô, vùng trồng và lịch sử sự kiện.',
                  showSpinner: true,
                ),
              ),
            ),
            error: (error, _) => Center(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _StatePanel(
                      icon: Icons.error_outline_rounded,
                      title: 'Không tải được thông tin',
                      message: error.toString().replaceFirst(
                        RegExp(r'^Exception:\s*'),
                        '',
                      ),
                    ),
                    const SizedBox(height: 16),
                    Wrap(
                      spacing: 12,
                      runSpacing: 10,
                      alignment: WrapAlignment.center,
                      children: [
                        if (Navigator.canPop(context))
                          OutlinedButton.icon(
                            onPressed: () => Navigator.of(context).pop(),
                            icon: const Icon(Icons.arrow_back_rounded),
                            label: const Text('Quay lại'),
                          ),
                        FilledButton.icon(
                          onPressed: () => ref.invalidate(
                            fullTraceProvider(cleanId),
                          ),
                          icon: const Icon(Icons.refresh_rounded),
                          label: const Text('Thử lại'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            data: (trace) => RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(fullTraceProvider(cleanId));
                try {
                  await ref.read(fullTraceProvider(cleanId).future);
                } catch (_) {}
              },
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
                children: [
                  if (trace.product.status == 'recalled') ...[
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: AppColors.dangerBg,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: AppColors.danger,
                          width: 1.4,
                        ),
                      ),
                      child: const Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            Icons.warning_amber_rounded,
                            color: AppColors.danger,
                            size: 26,
                          ),
                          SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'CẢNH BÁO THU HỒI SẢN PHẨM',
                                  style: TextStyle(
                                    color: AppColors.danger,
                                    fontWeight: FontWeight.w900,
                                    fontSize: 14,
                                  ),
                                ),
                                SizedBox(height: 4),
                                Text(
                                  'Lô nông sản này đã bị thu hồi. Không nên sử dụng và vui lòng liên hệ đơn vị phân phối.',
                                  style: TextStyle(
                                    color: Color(0xFF991B1B),
                                    fontSize: 13,
                                    height: 1.4,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  _buildHero(
                    context,
                    product: trace.product,
                    shortDateFormat: shortDateFormat,
                  ),
                  const SizedBox(height: 14),
                  _buildMetrics(trace),
                  if (trace.product.liveCameras.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    _SectionPanel(
                      icon: Icons.videocam_outlined,
                      title: 'Camera trực tiếp vùng sản xuất',
                      subtitle: 'Theo dõi thực tế khu vực canh tác và đóng gói',
                      child: LiveCameraSection(
                        cameras: trace.product.liveCameras,
                        showHeader: false,
                        embedded: true,
                      ),
                    ),
                  ],
                  if (trace.product.farmingArea != null) ...[
                    const SizedBox(height: 14),
                    _SectionPanel(
                      icon: Icons.landscape_outlined,
                      title: 'Vùng canh tác',
                      subtitle: trace.product.farmingArea!.name,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (trace.product.farmingArea!.areaSize != null)
                                _InfoChip(
                                  icon: Icons.square_foot_outlined,
                                  label:
                                      '${trace.product.farmingArea!.areaSize} ha',
                                  tone: AppColors.surfaceSubtle,
                                  textColor: AppColors.ink,
                                ),
                              if (trace.product.farmingArea!.status ==
                                  'inactive')
                                const _InfoChip(
                                  icon: Icons.pause_circle_outline_rounded,
                                  label: 'Tạm ngưng',
                                  tone: AppColors.warningBg,
                                  textColor: AppColors.warning,
                                ),
                              if (trace.product.farmingArea!.owner != null &&
                                  trace
                                      .product
                                      .farmingArea!
                                      .owner!
                                      .fullName
                                      .isNotEmpty)
                                _InfoChip(
                                  icon: Icons.person_outline_rounded,
                                  label: trace
                                      .product
                                      .farmingArea!
                                      .owner!
                                      .fullName,
                                  tone: AppColors.moss,
                                  textColor: AppColors.forest,
                                ),
                            ],
                          ),
                          if (trace.product.farmingArea!.address.isNotEmpty) ...[
                            const SizedBox(height: 10),
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Icon(
                                  Icons.place_outlined,
                                  size: 16,
                                  color: AppColors.muted,
                                ),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Text(
                                    trace.product.farmingArea!.address,
                                    style: Theme.of(context).textTheme.bodyMedium,
                                  ),
                                ),
                              ],
                            ),
                          ],
                          const SizedBox(height: 12),
                          FarmingAreaMapCard(
                            farmingArea: trace.product.farmingArea!,
                            height: 220,
                            embedded: true,
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (trace.product.farmingArea?.certifications.isNotEmpty ==
                      true) ...[
                    const SizedBox(height: 14),
                    _SectionPanel(
                      icon: Icons.workspace_premium_outlined,
                      title: 'Chứng nhận chất lượng',
                      subtitle:
                          '${trace.product.farmingArea!.certifications.length} chứng nhận gắn với vùng trồng',
                      child: Column(
                        children: trace.product.farmingArea!.certifications
                            .map(
                              (certification) => Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: SizedBox(
                                  width: double.infinity,
                                  child: _CertificationTile(
                                    certification: certification,
                                    shortDateFormat: shortDateFormat,
                                  ),
                                ),
                              ),
                            )
                            .toList(),
                      ),
                    ),
                  ],
                  if (trace.qualityInspections.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    _SectionPanel(
                      icon: Icons.science_outlined,
                      title: 'Kết quả kiểm nghiệm',
                      subtitle:
                          '${trace.qualityInspections.length} phiếu kiểm nghiệm độc lập',
                      child: Column(
                        children: trace.qualityInspections
                            .map(
                              (item) => Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: _InspectionTile(
                                  inspection: item,
                                  shortDateFormat: shortDateFormat,
                                ),
                              ),
                            )
                            .toList(),
                      ),
                    ),
                  ],
                  if (trace.onChain != null) ...[
                    const SizedBox(height: 14),
                    _SectionPanel(
                      icon: Icons.verified_user_outlined,
                      title: 'Xác thực blockchain',
                      subtitle:
                          '${trace.onChain!.actionCount} mốc sự kiện đã neo dữ liệu bất biến',
                      child: _InfoChip(
                        icon: Icons.account_balance_wallet_outlined,
                        label: 'Ví xác thực: ${_shortHash(trace.onChain!.owner)}',
                        tone: AppColors.moss,
                        textColor: AppColors.forest,
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  _SectionPanel(
                    icon: Icons.timeline_rounded,
                    title: 'Lịch sử truy xuất',
                    subtitle: 'Chạm vào từng mốc để xem chi tiết & xác minh',
                    child: trace.events.isEmpty
                        ? const _StatePanel(
                            icon: Icons.history_toggle_off_rounded,
                            title: 'Chưa có sự kiện nào',
                            message:
                                'Nhật ký truy xuất sẽ hiển thị khi có sự kiện được ghi nhận.',
                            compact: true,
                          )
                        : Column(
                            children: List.generate(trace.events.length, (
                              index,
                            ) {
                              final event = trace.events[index];
                              return TraceTimelineItem(
                                event: event,
                                dateText: dateTimeFormat.format(
                                  event.createdAt,
                                ),
                                isLast: index == trace.events.length - 1,
                                onVerify: event.onChainStatus == 'confirmed'
                                    ? () => _verifyEvent(event.id)
                                    : null,
                                verifying: _verifyingEventId == event.id,
                                verifyResult: _verifyResults[event.id],
                              );
                            }),
                          ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildHero(
    BuildContext context, {
    required Product product,
    required DateFormat shortDateFormat,
  }) {
    final image = product.images.isNotEmpty ? product.images.first : null;
    final isRecalled = product.status == 'recalled';
    final traceCode = (product.batchCode != null &&
            product.batchCode!.trim().isNotEmpty)
        ? product.batchCode!.trim()
        : product.batchId;

    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: isRecalled
              ? const [Color(0xFF7F1D1D), Color(0xFFB91C1C)]
              : const [Color(0xFF0E3F24), Color(0xFF1F7A3E)],
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x1E123222),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (Navigator.canPop(context))
                  _ActionCapsule(
                    icon: Icons.arrow_back_rounded,
                    tooltip: 'Quay lại',
                    onTap: () => Navigator.of(context).pop(),
                  ),
                const Spacer(),
                if (product.status != 'draft') ...[
                  _ActionCapsule(
                    icon: Icons.share_rounded,
                    tooltip: 'Chia sẻ',
                    onTap: () => _shareProduct(product),
                  ),
                  const SizedBox(width: 8),
                  _ActionCapsule(
                    icon: Icons.qr_code_rounded,
                    tooltip: 'Xem mã QR',
                    onTap: () =>
                        _showQRDialog(context, traceCode, product.name),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: SizedBox(
                    width: 88,
                    height: 88,
                    child: image != null
                        ? Image.network(
                            image,
                            fit: BoxFit.cover,
                            cacheWidth: 264,
                            loadingBuilder: (context, child, progress) =>
                                progress == null ? child : _heroPlaceholder(),
                            errorBuilder: (_, _, _) => _heroPlaceholder(),
                          )
                        : _heroPlaceholder(),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          _HeroPill(label: product.typeLabel),
                          if (product.category.isNotEmpty)
                            _HeroPill(label: product.category),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        product.name,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 21,
                          fontWeight: FontWeight.w900,
                          height: 1.18,
                        ),
                      ),
                      if (product.origin.trim().isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            const Icon(
                              Icons.place_outlined,
                              color: Color(0xFFD6EEDD),
                              size: 15,
                            ),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text(
                                product.origin.trim(),
                                style: const TextStyle(
                                  color: Color(0xFFEAF7EE),
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            if (product.description != null &&
                product.description!.trim().isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                product.description!.trim(),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: Color(0xFFE6F4EA),
                  fontSize: 13.5,
                  height: 1.48,
                ),
              ),
            ],
            const SizedBox(height: 14),
            Material(
              color: Colors.white.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(12),
              child: InkWell(
                onTap: () {
                  Clipboard.setData(ClipboardData(text: traceCode));
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Đã sao chép mã truy xuất')),
                  );
                },
                borderRadius: BorderRadius.circular(12),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  child: Row(
                    children: [
                      const Icon(
                        Icons.qr_code_2_rounded,
                        color: Colors.white,
                        size: 20,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              product.createdAt != null
                                  ? 'Mã truy xuất • Tạo ngày ${shortDateFormat.format(product.createdAt!)}'
                                  : 'Mã truy xuất',
                              style: const TextStyle(
                                color: Color(0xFFD6EEDD),
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              traceCode,
                              style: const TextStyle(
                                color: Colors.white,
                                fontFamily: 'monospace',
                                fontSize: 13.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(
                        Icons.copy_rounded,
                        color: Colors.white,
                        size: 18,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMetrics(FullTrace trace) {
    final confirmed = trace.events
        .where((event) => event.onChainStatus == 'confirmed')
        .length;
    final isRecalled = trace.product.status == 'recalled';

    return Row(
      children: [
        Expanded(
          child: _MetricTile(
            label: 'Sự kiện',
            value: '${trace.events.length}',
            icon: Icons.timeline_rounded,
            tone: const Color(0xFFEFF6FF),
            color: const Color(0xFF1D4ED8),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _MetricTile(
            label: 'Trên chuỗi',
            value: '$confirmed',
            icon: Icons.verified_rounded,
            tone: AppColors.moss,
            color: AppColors.pine,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _MetricTile(
            label: 'Trạng thái',
            value: trace.product.statusLabel,
            icon: isRecalled
                ? Icons.warning_amber_rounded
                : Icons.check_circle_outline_rounded,
            tone: isRecalled ? AppColors.dangerBg : AppColors.moss,
            color: isRecalled ? AppColors.danger : AppColors.forest,
          ),
        ),
      ],
    );
  }

  Widget _heroPlaceholder() => Container(
    color: Colors.white.withValues(alpha: 0.14),
    alignment: Alignment.center,
    child: const Icon(Icons.eco_rounded, color: Colors.white70, size: 36),
  );

  void _shareProduct(Product product) {
    final text =
        '''
Truy xuất nguồn gốc nông sản

Sản phẩm: ${product.name}
Mã lô: ${product.batchCode ?? product.batchId}
Xuất xứ: ${product.origin}
Danh mục: ${product.category}
''';

    Share.share(text, subject: 'Truy xuất ${product.name}');
  }

  void _showQRDialog(BuildContext context, String batchId, String productName) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => Dialog(
        insetPadding: const EdgeInsets.all(20),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360),
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  productName,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 14),
                SizedBox(
                  width: 200,
                  height: 200,
                  child: QrImageView(
                    data: batchId,
                    version: QrVersions.auto,
                    size: 200,
                    backgroundColor: Colors.white,
                  ),
                ),
                const SizedBox(height: 14),
                SelectableText(
                  batchId,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 14),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: () => Navigator.of(dialogContext).pop(),
                    child: const Text('Đóng'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  static String _shortHash(String value) {
    if (value.length <= 16) return value;
    return '${value.substring(0, 8)}...${value.substring(value.length - 6)}';
  }
}

class _SectionPanel extends StatelessWidget {
  const _SectionPanel({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.child,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              GlassIconCapsule(icon: icon, size: 40, color: AppColors.pine),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          child,
        ],
      ),
    );
  }
}

class _MetricTile extends StatelessWidget {
  const _MetricTile({
    required this.label,
    required this.value,
    required this.icon,
    required this.tone,
    required this.color,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color tone;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(
              color: tone,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(icon, size: 17, color: color),
          ),
          const SizedBox(height: 8),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              maxLines: 1,
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 11.5,
              color: AppColors.muted,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoChip extends StatelessWidget {
  const _InfoChip({
    required this.icon,
    required this.label,
    this.tone = AppColors.surfaceSubtle,
    this.textColor = AppColors.ink,
  });

  final IconData icon;
  final String label;
  final Color tone;
  final Color textColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: tone,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: textColor),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                color: textColor,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CertificationTile extends StatelessWidget {
  const _CertificationTile({
    required this.certification,
    required this.shortDateFormat,
  });

  final FarmingAreaCertification certification;
  final DateFormat shortDateFormat;

  Future<void> _openDocument(BuildContext context, String rawUrl) async {
    final resolved = resolveMediaUrl(rawUrl);
    final uri = Uri.tryParse(resolved);
    if (uri == null || !{'http', 'https'}.contains(uri.scheme.toLowerCase())) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Liên kết tài liệu không hợp lệ.')),
        );
      }
      return;
    }
    final launched = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!launched && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Không thể mở tài liệu chứng nhận.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = certification.effectiveStatus;
    final (tone, color, icon) = switch (status) {
      'valid' => (AppColors.moss, AppColors.forest, Icons.verified_outlined),
      'revoked' => (AppColors.dangerBg, AppColors.danger, Icons.block_rounded),
      _ => (AppColors.warningBg, AppColors.warning, Icons.schedule_outlined),
    };
    final docUrl = certification.documentUrl?.trim() ?? '';

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tone,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color.withValues(alpha: 0.22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 16, color: color),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${certification.type} • ${certification.statusLabel}',
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: color,
                    fontSize: 12.5,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            certification.name,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
          if (certification.certificateNumber != null &&
              certification.certificateNumber!.trim().isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              'Số: ${certification.certificateNumber}',
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
          ],
          if (certification.expiryDate != null) ...[
            const SizedBox(height: 2),
            Text(
              'Hạn dùng: ${shortDateFormat.format(certification.expiryDate!)}',
              style: const TextStyle(fontSize: 12, color: AppColors.muted),
            ),
          ],
          if (docUrl.isNotEmpty) ...[
            const SizedBox(height: 6),
            InkWell(
              onTap: () => _openDocument(context, docUrl),
              borderRadius: BorderRadius.circular(8),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.open_in_new_rounded, size: 14, color: color),
                    const SizedBox(width: 5),
                    Text(
                      'Xem tài liệu',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: color,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _InspectionTile extends StatelessWidget {
  const _InspectionTile({
    required this.inspection,
    required this.shortDateFormat,
  });

  final Map<String, dynamic> inspection;
  final DateFormat shortDateFormat;

  String _inspectionTypeLabel(String raw) => switch (raw.toUpperCase()) {
    'PESTICIDE_RESIDUE' => 'Dư lượng thuốc BVTV',
    'MICROBIOLOGY' => 'Vi sinh vật',
    'HEAVY_METAL' => 'Kim loại nặng',
    'NUTRITION' => 'Dinh dưỡng',
    'GENERAL' => 'Kiểm nghiệm tổng hợp',
    _ => '',
  };

  Future<void> _openDocument(BuildContext context, String rawUrl) async {
    final resolved = resolveMediaUrl(rawUrl);
    final uri = Uri.tryParse(resolved);
    if (uri == null || !{'http', 'https'}.contains(uri.scheme.toLowerCase())) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Liên kết phiếu kiểm nghiệm không hợp lệ.')),
        );
      }
      return;
    }
    final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Không thể mở tài liệu kiểm nghiệm.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = (inspection['result'] ?? 'pending').toString().toLowerCase();
    final (bg, fg, label) = switch (result) {
      'passed' => (AppColors.moss, AppColors.pine, 'Đạt yêu cầu'),
      'failed' => (AppColors.dangerBg, AppColors.danger, 'Không đạt'),
      _ => (AppColors.warningBg, AppColors.warning, 'Chờ kết quả'),
    };
    final sampleDate = inspection['sample_date'] != null
        ? DateTime.tryParse(inspection['sample_date'].toString())
        : null;
    final summary = (inspection['summary'] ?? '').toString().trim();
    final typeLabel = _inspectionTypeLabel(
      (inspection['inspection_type'] ?? '').toString(),
    );
    final docUrl = (inspection['document_url'] ?? '').toString().trim();

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  (inspection['report_number'] ?? 'Phiếu kiểm nghiệm')
                      .toString(),
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 14,
                    color: AppColors.ink,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  label,
                  style: TextStyle(
                    color: fg,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              (inspection['laboratory'] ?? 'Đơn vị kiểm nghiệm').toString(),
              if (typeLabel.isNotEmpty) typeLabel,
              if (sampleDate != null) shortDateFormat.format(sampleDate),
            ].join(' • '),
            style: const TextStyle(fontSize: 12.5, color: AppColors.muted),
          ),
          if (summary.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              summary,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.ink,
                height: 1.4,
              ),
            ),
          ],
          if (docUrl.isNotEmpty) ...[
            const SizedBox(height: 6),
            InkWell(
              onTap: () => _openDocument(context, docUrl),
              borderRadius: BorderRadius.circular(8),
              child: const Padding(
                padding: EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.open_in_new_rounded,
                      size: 14,
                      color: AppColors.pine,
                    ),
                    SizedBox(width: 5),
                    Text(
                      'Xem phiếu kiểm nghiệm',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: AppColors.pine,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _HeroPill extends StatelessWidget {
  const _HeroPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: const TextStyle(
          color: Colors.white,
          fontSize: 11.5,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _ActionCapsule extends StatelessWidget {
  const _ActionCapsule({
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
        color: Colors.white.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: SizedBox(
            width: 42,
            height: 42,
            child: Icon(icon, color: Colors.white, size: 21),
          ),
        ),
      ),
    );
  }
}

class _StatePanel extends StatelessWidget {
  const _StatePanel({
    required this.icon,
    required this.title,
    required this.message,
    this.compact = false,
    this.showSpinner = false,
  });

  final IconData icon;
  final String title;
  final String message;
  final bool compact;
  final bool showSpinner;

  @override
  Widget build(BuildContext context) {
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (showSpinner)
          const CircularProgressIndicator()
        else
          Icon(icon, size: 38, color: AppColors.pine),
        const SizedBox(height: 12),
        Text(
          title,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 6),
        Text(
          message,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.bodyMedium,
        ),
      ],
    );

    if (compact) return content;
    return GlassPanel(padding: const EdgeInsets.all(22), child: content);
  }
}
