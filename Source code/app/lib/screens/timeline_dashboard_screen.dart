import 'dart:convert';

import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/models/product.dart';
import 'package:app/providers/providers.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/live_camera_section.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:video_player/video_player.dart';

class TimelineDashboardScreen extends ConsumerStatefulWidget {
  const TimelineDashboardScreen({super.key, this.initialBatchId});

  final String? initialBatchId;

  @override
  ConsumerState<TimelineDashboardScreen> createState() =>
      _TimelineDashboardScreenState();
}

class _TimelineDashboardScreenState
    extends ConsumerState<TimelineDashboardScreen> {
  final TextEditingController _batchController = TextEditingController();
  String? _activeBatchId;

  @override
  void initState() {
    super.initState();
    _activeBatchId = widget.initialBatchId;
    if (_activeBatchId != null && _activeBatchId!.isNotEmpty) {
      _batchController.text = _activeBatchId!;
    }
  }

  @override
  void dispose() {
    _batchController.dispose();
    super.dispose();
  }

  void _loadBatch([String? resolvedIdentifier]) {
    final value = (resolvedIdentifier ?? _batchController.text).trim();
    if (value.isEmpty) return;
    FocusScope.of(context).unfocus();
    Navigator.pushNamed(
      context,
      '${AppRouter.trace}?productId=${Uri.encodeQueryComponent(value)}',
    );
  }

  @override
  Widget build(BuildContext context) {
    final activeBatchId = _activeBatchId;
    final hasBatch = activeBatchId != null && activeBatchId.isNotEmpty;
    final authData = ref.watch(authStateProvider);
    final role = (authData?['user']?['role'] ?? authData?['role'] ?? '')
        .toString()
        .toLowerCase();
    final canAddEvent = const {'admin', 'manager', 'farmer'}.contains(role);

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        automaticallyImplyLeading: Navigator.canPop(context),
        title: Text(hasBatch ? 'Dòng thời gian truy xuất' : 'Tra cứu nguồn gốc'),
        actions: [
          if (hasBatch) ...[
            if (canAddEvent)
              ref.watch(batchTimelineProvider(activeBatchId)).maybeWhen(
                data: (batch) =>
                    batch.status != 'completed' && batch.status != 'recalled'
                        ? IconButton(
                            tooltip: 'Thêm nhật ký',
                            onPressed: () => Navigator.pushNamed(
                              context,
                              '${AppRouter.addEvent}?batchId=${Uri.encodeQueryComponent(batch.batchId)}',
                            ),
                            icon: const Icon(Icons.add_circle_outline_rounded),
                          )
                        : const SizedBox.shrink(),
                orElse: () => const SizedBox.shrink(),
              ),
            IconButton(
              tooltip: 'Làm mới',
              onPressed: () =>
                  ref.invalidate(batchTimelineProvider(activeBatchId)),
              icon: const Icon(Icons.refresh_rounded),
            ),
          ],
        ],
      ),
      body: SafeArea(
        top: false,
        child: !hasBatch
            ? _LookupEmptyState(
                controller: _batchController,
                onSubmit: _loadBatch,
              )
            : ref.watch(batchTimelineProvider(activeBatchId)).when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                  error: (error, _) => _DashboardErrorState(
                    message:
                        'Không tải được thông tin truy xuất.\n${error.toString().replaceFirst(RegExp(r'^Exception:\s*'), '')}',
                    onRetry: () =>
                        ref.invalidate(batchTimelineProvider(activeBatchId)),
                  ),
                  data: (batch) => _TraceDashboard(
                    batch: batch,
                    canRetryBlockchain: canAddEvent,
                    onRefresh: () async {
                      ref.invalidate(batchTimelineProvider(activeBatchId));
                      try {
                        await ref.read(
                          batchTimelineProvider(activeBatchId).future,
                        );
                      } catch (_) {}
                    },
                  ),
                ),
      ),
    );
  }
}

class _TraceDashboard extends ConsumerStatefulWidget {
  const _TraceDashboard({
    required this.batch,
    required this.canRetryBlockchain,
    required this.onRefresh,
  });

  final Batch batch;
  final bool canRetryBlockchain;
  final Future<void> Function() onRefresh;

  @override
  ConsumerState<_TraceDashboard> createState() => _TraceDashboardState();
}

class _TraceDashboardState extends ConsumerState<_TraceDashboard> {
  final TextEditingController _searchController = TextEditingController();
  int _selectedTab = 1;
  String _query = '';
  String _typeFilter = 'ALL';
  String _statusFilter = 'ALL';
  bool _filtersExpanded = false;
  String? _selectedEventId;
  bool _retrying = false;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _retryBlockchain(BatchEvent event) async {
    if (_retrying) return;
    setState(() => _retrying = true);
    try {
      await ref.read(batchServiceProvider).retryBlockchainEvent(event.id);
      ref.invalidate(batchTimelineProvider(widget.batch.batchId));
      ref.invalidate(fullTraceProvider(widget.batch.batchId));
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã gửi lại sự kiện lên blockchain.')),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error.toString().replaceFirst(RegExp(r'^Exception:\s*'), ''),
          ),
          backgroundColor: AppColors.danger,
        ),
      );
    } finally {
      if (mounted) setState(() => _retrying = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final allEvents = [...widget.batch.events]
      ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
    final availableTypes =
        allEvents.map((event) => event.actionType).toSet().toList()..sort();
    final safeTypeFilter =
        _typeFilter == 'ALL' || availableTypes.contains(_typeFilter)
            ? _typeFilter
            : 'ALL';
    final hasActiveFilter =
        _query.trim().isNotEmpty ||
        safeTypeFilter != 'ALL' ||
        _statusFilter != 'ALL';
    final events = allEvents.where((event) {
      final matchesType =
          safeTypeFilter == 'ALL' || event.actionType == safeTypeFilter;
      final matchesStatus =
          _statusFilter == 'ALL' || event.onChainStatus == _statusFilter;
      final text = [
        actionTypeLabel(event.actionType),
        event.note,
        event.actor ?? '',
        readableTraceDetails(event.details)
            .map((entry) => '${entry.$1} ${entry.$2}')
            .join(' '),
      ].join(' ').toLowerCase();
      return matchesType &&
          matchesStatus &&
          (_query.trim().isEmpty ||
              text.contains(_query.trim().toLowerCase()));
    }).toList();
    final selectedEvent = _selectedEvent(events);

    return RefreshIndicator(
      onRefresh: widget.onRefresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          _ProductHeaderCard(batch: widget.batch),
          const SizedBox(height: 12),
          _TraceTabs(
            selectedIndex: _selectedTab,
            onChanged: (value) => setState(() => _selectedTab = value),
          ),
          const SizedBox(height: 12),
          if (_selectedTab == 0)
            _OverviewPanel(batch: widget.batch, events: allEvents)
          else if (_selectedTab == 2)
            widget.batch.liveCameras.isEmpty
                ? const _SoftCard(
                    padding: EdgeInsets.all(20),
                    child: Row(
                      children: [
                        Icon(Icons.videocam_off_outlined, color: AppColors.muted),
                        SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Lô nông sản này chưa gắn camera trực tiếp.',
                          ),
                        ),
                      ],
                    ),
                  )
                : LiveCameraSection(
                    cameras: widget.batch.liveCameras,
                    showHeader: false,
                  )
          else if (_selectedTab == 3)
            _EvidencePanel(events: allEvents)
          else ...[
            _FilterBar(
              controller: _searchController,
              expanded: _filtersExpanded || hasActiveFilter,
              hasActiveFilter: hasActiveFilter,
              availableTypes: availableTypes,
              typeFilter: safeTypeFilter,
              statusFilter: _statusFilter,
              onToggleExpand: () =>
                  setState(() => _filtersExpanded = !_filtersExpanded),
              onReset: () {
                _searchController.clear();
                setState(() {
                  _query = '';
                  _typeFilter = 'ALL';
                  _statusFilter = 'ALL';
                });
              },
              onQueryChanged: (value) => setState(() => _query = value),
              onTypeChanged: (value) => setState(() => _typeFilter = value),
              onStatusChanged: (value) => setState(() => _statusFilter = value),
            ),
            const SizedBox(height: 12),
            _HorizontalTimeline(
              events: events,
              selectedEventId: selectedEvent?.id,
              onSelected: (event) =>
                  setState(() => _selectedEventId = event.id),
            ),
            const SizedBox(height: 12),
            if (selectedEvent != null)
              _EventDetailCard(
                event: selectedEvent,
                canRetry:
                    widget.canRetryBlockchain &&
                    selectedEvent.actionType != 'STATUS_UPDATE' &&
                    (selectedEvent.onChainStatus == 'failed' ||
                        selectedEvent.onChainStatus == 'skipped'),
                retrying: _retrying,
                onRetry: () => _retryBlockchain(selectedEvent),
              ),
          ],
        ],
      ),
    );
  }

  BatchEvent? _selectedEvent(List<BatchEvent> events) {
    if (events.isEmpty) return null;
    for (final event in events) {
      if (event.id == _selectedEventId) return event;
    }
    return events.last;
  }
}

class _ProductHeaderCard extends StatelessWidget {
  const _ProductHeaderCard({required this.batch});

  final Batch batch;

  @override
  Widget build(BuildContext context) {
    final batchCode = batch.batchCode.isNotEmpty
        ? batch.batchCode
        : batch.batchId;
    final isRecalled = batch.status == 'recalled';
    final isDraft = batch.status == 'draft';

    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 360;
        return _SoftCard(
          padding: const EdgeInsets.all(12),
          color: isRecalled
              ? AppColors.dangerBg
              : isDraft
              ? const Color(0xFFFFFBEB)
              : AppColors.surface,
          borderColor: isRecalled
              ? const Color(0xFFFCA5A5)
              : isDraft
              ? const Color(0xFFFCD34D)
              : AppColors.border,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              _ProductImage(
                batch: batch,
                width: compact ? 74 : 84,
                height: compact ? 74 : 84,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      batch.productName.isEmpty
                          ? 'Lô nông sản'
                          : batch.productName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: AppColors.ink,
                        fontSize: compact ? 16 : 17.5,
                        fontWeight: FontWeight.w800,
                        height: 1.2,
                      ),
                    ),
                    const SizedBox(height: 5),
                    _MetaLine(
                      icon: Icons.qr_code_2_rounded,
                      label: batchCode,
                    ),
                    const SizedBox(height: 8),
                    _StatusChip(
                      label: productStatusLabel(batch.status),
                      color: isRecalled
                          ? AppColors.danger
                          : isDraft
                          ? AppColors.warning
                          : AppColors.pine,
                      icon: isRecalled
                          ? Icons.warning_amber_rounded
                          : isDraft
                          ? Icons.edit_note_rounded
                          : Icons.check_circle_outline_rounded,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (isDraft)
                _DraftQrPlaceholder(compact: compact)
              else
                _QrPreview(
                  batch: batch,
                  data: batch.batchId,
                  compact: compact,
                ),
            ],
          ),
        );
      },
    );
  }
}

class _ProductImage extends StatelessWidget {
  const _ProductImage({
    required this.batch,
    this.width = 84,
    this.height = 84,
  });

  final Batch batch;
  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    final url = batch.imageUrls.isNotEmpty ? batch.imageUrls.first : '';

    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: width,
        height: height,
        child: url.isEmpty
            ? const ColoredBox(
                color: AppColors.moss,
                child: Icon(Icons.spa_rounded, color: AppColors.pine, size: 32),
              )
            : ColoredBox(
                color: AppColors.moss,
                child: Image.network(
                  url,
                  fit: BoxFit.cover,
                  cacheWidth: (width * MediaQuery.devicePixelRatioOf(context))
                      .round()
                      .clamp(120, 360),
                  loadingBuilder: (_, child, progress) => progress == null
                      ? child
                      : const Center(
                          child: Icon(
                            Icons.spa_outlined,
                            color: AppColors.pine,
                            size: 26,
                          ),
                        ),
                  errorBuilder: (_, _, _) => const ColoredBox(
                    color: AppColors.moss,
                    child: Icon(
                      Icons.image_not_supported_outlined,
                      color: AppColors.pine,
                    ),
                  ),
                ),
              ),
      ),
    );
  }
}

class _DraftQrPlaceholder extends StatelessWidget {
  const _DraftQrPlaceholder({this.compact = false});

  final bool compact;

  @override
  Widget build(BuildContext context) {
    final boxSize = compact ? 66.0 : 74.0;
    return InkWell(
      onTap: () => showDialog<void>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Lô đang ở trạng thái bản nháp'),
          content: const Text(
            'Mã QR truy xuất công khai chỉ có hiệu lực sau khi lô được kích hoạt sang trạng thái Đang theo dõi.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Đã hiểu'),
            ),
          ],
        ),
      ),
      borderRadius: BorderRadius.circular(12),
      child: Container(
        width: boxSize,
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.warningBg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xFFF59E0B).withValues(alpha: 0.45)),
        ),
        child: const Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.qr_code_2_rounded, color: AppColors.warning, size: 24),
            SizedBox(height: 5),
            Text(
              'QR bản nháp',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: AppColors.warning,
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
                height: 1.2,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QrPreview extends StatelessWidget {
  const _QrPreview({
    required this.batch,
    required this.data,
    this.compact = false,
  });

  final Batch batch;
  final String data;
  final bool compact;

  Widget _buildQrImage({required double size}) {
    final qrUrl = batch.qrCodeUrl.trim();
    if (qrUrl.startsWith('data:image')) {
      try {
        final bytes = base64Decode(qrUrl.split(',').last);
        return Image.memory(bytes, width: size, height: size, fit: BoxFit.contain);
      } catch (_) {}
    } else if (qrUrl.isNotEmpty) {
      final resolvedUrl = resolveMediaUrl(qrUrl);
      return Image.network(
        resolvedUrl,
        width: size,
        height: size,
        fit: BoxFit.contain,
        errorBuilder: (_, _, _) =>
            QrImageView(data: data, size: size, padding: EdgeInsets.zero),
      );
    }
    return QrImageView(data: data, size: size, padding: EdgeInsets.zero);
  }

  void _showQrDialog(BuildContext context) {
    final code = batch.batchCode.isNotEmpty ? batch.batchCode : batch.batchId;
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
                  batch.productName.isEmpty
                      ? 'Mã QR lô hàng'
                      : batch.productName,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: SizedBox(
                    width: 200,
                    height: 200,
                    child: _buildQrImage(size: 200),
                  ),
                ),
                const SizedBox(height: 12),
                SelectableText(
                  code,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 4),
                SelectableText(
                  batch.batchId,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 11,
                    color: AppColors.muted,
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    TextButton(
                      onPressed: () {
                        Clipboard.setData(ClipboardData(text: code));
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Đã sao chép mã lô.')),
                        );
                      },
                      child: const Text('Sao chép mã'),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      onPressed: () => Navigator.of(dialogContext).pop(),
                      child: const Text('Đóng'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final boxSize = compact ? 64.0 : 72.0;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        InkWell(
          onTap: () => _showQrDialog(context),
          borderRadius: BorderRadius.circular(10),
          child: Container(
            width: boxSize,
            height: boxSize,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.border),
            ),
            child: _buildQrImage(size: boxSize - 10),
          ),
        ),
        const SizedBox(height: 6),
        SizedBox(
          width: boxSize,
          height: 30,
          child: FilledButton(
            onPressed: () => _showQrDialog(context),
            style: FilledButton.styleFrom(
              minimumSize: const Size(0, 30),
              padding: EdgeInsets.zero,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
            child: const Text('Xem QR', style: TextStyle(fontSize: 11.5)),
          ),
        ),
      ],
    );
  }
}

class _TraceTabs extends StatelessWidget {
  const _TraceTabs({required this.selectedIndex, required this.onChanged});

  final int selectedIndex;
  final ValueChanged<int> onChanged;

  static const _tabs = [
    (Icons.info_outline_rounded, 'Tổng quan'),
    (Icons.timeline_rounded, 'Timeline'),
    (Icons.videocam_outlined, 'Camera'),
    (Icons.photo_library_outlined, 'Minh chứng'),
  ];

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          for (var index = 0; index < _tabs.length; index++)
            Expanded(
              child: _TraceTabItem(
                icon: _tabs[index].$1,
                label: _tabs[index].$2,
                selected: selectedIndex == index,
                onTap: () => onChanged(index),
              ),
            ),
        ],
      ),
    );
  }
}

class _TraceTabItem extends StatelessWidget {
  const _TraceTabItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? AppColors.pine : Colors.transparent,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                icon,
                color: selected ? Colors.white : AppColors.muted,
                size: 19,
              ),
              const SizedBox(height: 3),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  label,
                  maxLines: 1,
                  style: TextStyle(
                    color: selected ? Colors.white : AppColors.muted,
                    fontSize: 11.5,
                    fontWeight: selected ? FontWeight.w800 : FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FilterBar extends StatelessWidget {
  const _FilterBar({
    required this.controller,
    required this.expanded,
    required this.hasActiveFilter,
    required this.availableTypes,
    required this.typeFilter,
    required this.statusFilter,
    required this.onToggleExpand,
    required this.onReset,
    required this.onQueryChanged,
    required this.onTypeChanged,
    required this.onStatusChanged,
  });

  final TextEditingController controller;
  final bool expanded;
  final bool hasActiveFilter;
  final List<String> availableTypes;
  final String typeFilter;
  final String statusFilter;
  final VoidCallback onToggleExpand;
  final VoidCallback onReset;
  final ValueChanged<String> onQueryChanged;
  final ValueChanged<String> onTypeChanged;
  final ValueChanged<String> onStatusChanged;

  @override
  Widget build(BuildContext context) {
    return _SoftCard(
      padding: const EdgeInsets.all(10),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  onChanged: onQueryChanged,
                  decoration: InputDecoration(
                    hintText: 'Tìm trong nhật ký...',
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 11,
                    ),
                    prefixIcon: const Icon(Icons.search_rounded, size: 20),
                    suffixIcon: controller.text.isEmpty
                        ? null
                        : IconButton(
                            onPressed: () {
                              controller.clear();
                              onQueryChanged('');
                            },
                            icon: const Icon(Icons.close_rounded, size: 18),
                          ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Material(
                color: hasActiveFilter ? AppColors.moss : AppColors.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: onToggleExpand,
                  child: SizedBox(
                    width: 44,
                    height: 44,
                    child: Icon(
                      expanded
                          ? Icons.filter_alt_rounded
                          : Icons.tune_rounded,
                      color: hasActiveFilter ? AppColors.pine : AppColors.ink,
                      size: 20,
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (expanded) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    key: ValueKey('type_$typeFilter'),
                    initialValue: typeFilter,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Công đoạn',
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                    ),
                    items: [
                      const DropdownMenuItem(
                        value: 'ALL',
                        child: Text('Tất cả', overflow: TextOverflow.ellipsis),
                      ),
                      ...availableTypes.map(
                        (type) => DropdownMenuItem(
                          value: type,
                          child: Text(
                            actionTypeLabel(type),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ],
                    onChanged: (value) {
                      if (value != null) onTypeChanged(value);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    key: ValueKey('status_$statusFilter'),
                    initialValue: statusFilter,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Blockchain',
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                    ),
                    items: const [
                      DropdownMenuItem(
                        value: 'ALL',
                        child: Text('Tất cả', overflow: TextOverflow.ellipsis),
                      ),
                      DropdownMenuItem(
                        value: 'confirmed',
                        child: Text('Đã xác nhận'),
                      ),
                      DropdownMenuItem(value: 'pending', child: Text('Đang chờ')),
                      DropdownMenuItem(value: 'failed', child: Text('Thất bại')),
                      DropdownMenuItem(
                        value: 'skipped',
                        child: Text('Lưu nội bộ'),
                      ),
                    ],
                    onChanged: (value) {
                      if (value != null) onStatusChanged(value);
                    },
                  ),
                ),
              ],
            ),
            if (hasActiveFilter)
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: onReset,
                  child: const Text('Xóa bộ lọc'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _HorizontalTimeline extends StatefulWidget {
  const _HorizontalTimeline({
    required this.events,
    required this.selectedEventId,
    required this.onSelected,
  });

  final List<BatchEvent> events;
  final String? selectedEventId;
  final ValueChanged<BatchEvent> onSelected;

  @override
  State<_HorizontalTimeline> createState() => _HorizontalTimelineState();
}

class _HorizontalTimelineState extends State<_HorizontalTimeline> {
  final ScrollController _controller = ScrollController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final visibleEvents = widget.events;

    return _SoftCard(
      padding: const EdgeInsets.fromLTRB(12, 14, 12, 10),
      child: visibleEvents.isEmpty
          ? const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('Không có nhật ký phù hợp với bộ lọc hiện tại.'),
            )
          : ScrollConfiguration(
              behavior: const MaterialScrollBehavior().copyWith(
                dragDevices: {
                  PointerDeviceKind.touch,
                  PointerDeviceKind.mouse,
                  PointerDeviceKind.trackpad,
                  PointerDeviceKind.stylus,
                },
              ),
              child: Scrollbar(
                controller: _controller,
                thumbVisibility: visibleEvents.length > 3,
                thickness: 3.5,
                radius: const Radius.circular(999),
                child: SingleChildScrollView(
                  controller: _controller,
                  scrollDirection: Axis.horizontal,
                  physics: const BouncingScrollPhysics(
                    parent: AlwaysScrollableScrollPhysics(),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        for (
                          var index = 0;
                          index < visibleEvents.length;
                          index++
                        ) ...[
                          _TimelineStep(
                            event: visibleEvents[index],
                            selected:
                                visibleEvents[index].id ==
                                widget.selectedEventId,
                            onTap: () => widget.onSelected(visibleEvents[index]),
                          ),
                          if (index < visibleEvents.length - 1)
                            Container(
                              width: 28,
                              height: 3,
                              margin: const EdgeInsets.only(top: 25),
                              decoration: BoxDecoration(
                                color: AppColors.pine.withValues(alpha: 0.35),
                                borderRadius: BorderRadius.circular(999),
                              ),
                            ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
    );
  }
}

class _TimelineStep extends StatelessWidget {
  const _TimelineStep({
    required this.event,
    required this.selected,
    required this.onTap,
  });

  final BatchEvent event;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? AppColors.pine : AppColors.muted;

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: SizedBox(
        width: 82,
        child: Column(
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: selected ? AppColors.pine : AppColors.moss,
                border: Border.all(
                  color: selected ? AppColors.forest : AppColors.pine.withValues(alpha: 0.3),
                  width: selected ? 2.2 : 1.2,
                ),
              ),
              child: Icon(
                _iconForAction(event.actionType),
                color: selected ? Colors.white : AppColors.pine,
                size: 24,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              actionTypeLabel(event.actionType),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: TextStyle(
                color: selected ? AppColors.pine : AppColors.ink,
                fontSize: 11.5,
                fontWeight: selected ? FontWeight.w800 : FontWeight.w700,
                height: 1.15,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              DateFormat('dd/MM\nHH:mm').format(event.createdAt),
              textAlign: TextAlign.center,
              style: TextStyle(
                color: color,
                fontSize: 10.5,
                height: 1.2,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _EventDetailCard extends StatelessWidget {
  const _EventDetailCard({
    required this.event,
    required this.canRetry,
    required this.retrying,
    required this.onRetry,
  });

  final BatchEvent event;
  final bool canRetry;
  final bool retrying;
  final VoidCallback onRetry;

  void _copy(BuildContext context, String label, String value) {
    Clipboard.setData(ClipboardData(text: value));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Đã sao chép $label')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final statusColor = _statusColor(event.onChainStatus);
    final details = readableTraceDetails(event.details);
    final hasChainTrace =
        (event.transactionHash?.isNotEmpty == true) ||
        (event.dataHash?.isNotEmpty == true) ||
        event.blockNumber != null;

    return _SoftCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _LargeIconBubble(
                icon: _iconForAction(event.actionType),
                color: _actionColor(event.actionType),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      actionTypeLabel(event.actionType),
                      style: const TextStyle(
                        color: AppColors.ink,
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      DateFormat('dd/MM/yyyy • HH:mm').format(event.createdAt),
                      style: const TextStyle(
                        color: AppColors.muted,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 8),
                    _StatusChip(
                      label: _statusText(event.onChainStatus),
                      color: statusColor,
                      icon: _statusIcon(event.onChainStatus),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (event.note.isNotEmpty) ...[
            const SizedBox(height: 14),
            const _SectionTitle('Ghi chú nhật ký'),
            const SizedBox(height: 6),
            Text(
              event.note,
              style: const TextStyle(
                color: AppColors.ink,
                fontSize: 14.5,
                height: 1.5,
              ),
            ),
          ],
          const SizedBox(height: 14),
          const Divider(height: 1),
          const SizedBox(height: 12),
          const _SectionTitle('Thông tin thực hiện'),
          const SizedBox(height: 8),
          _InfoRow(
            icon: Icons.person_outline_rounded,
            label: 'Người thực hiện',
            value: event.actor ?? 'Chưa cập nhật',
          ),
          const SizedBox(height: 6),
          _InfoRow(
            icon: Icons.category_outlined,
            label: 'Công đoạn',
            value: actionTypeLabel(event.actionType),
          ),
          const SizedBox(height: 6),
          _InfoRow(
            icon: Icons.verified_outlined,
            label: 'Blockchain',
            value: event.blockNumber != null
                ? '${_statusText(event.onChainStatus)} • Block #${event.blockNumber}'
                : _statusText(event.onChainStatus),
          ),
          if (canRetry) ...[
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: retrying ? null : onRetry,
              icon: retrying
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.sync_rounded, size: 18),
              label: Text(
                retrying ? 'Đang gửi lại...' : 'Ghi lại lên blockchain',
              ),
            ),
          ],
          if (details.isNotEmpty) ...[
            const SizedBox(height: 14),
            const _SectionTitle('Chi tiết công đoạn'),
            const SizedBox(height: 8),
            LayoutBuilder(
              builder: (context, constraints) {
                final itemWidth = (constraints.maxWidth - 10) / 2;
                return Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (final detail in details)
                      SizedBox(
                        width: itemWidth,
                        child: _DetailBox(
                          label: detail.$1,
                          value: detail.$2,
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
          if (event.imageUrls.isNotEmpty) ...[
            const SizedBox(height: 14),
            _ImageEvidenceSection(images: event.imageUrls),
          ],
          if (event.videoUrls.isNotEmpty) ...[
            const SizedBox(height: 14),
            _VideoEvidenceSection(videos: event.videoUrls),
          ],
          if (hasChainTrace) ...[
            const SizedBox(height: 12),
            Theme(
              data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(top: 6),
                title: const Text(
                  'Dấu vết kỹ thuật blockchain',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.muted,
                  ),
                ),
                children: [
                  if (event.transactionHash != null &&
                      event.transactionHash!.isNotEmpty)
                    _CopyableHashRow(
                      label: 'TxHash',
                      value: event.transactionHash!,
                      onCopy: () =>
                          _copy(context, 'TxHash', event.transactionHash!),
                    ),
                  if (event.dataHash != null && event.dataHash!.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    _CopyableHashRow(
                      label: 'DataHash',
                      value: event.dataHash!,
                      onCopy: () =>
                          _copy(context, 'DataHash', event.dataHash!),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CopyableHashRow extends StatelessWidget {
  const _CopyableHashRow({
    required this.label,
    required this.value,
    required this.onCopy,
  });

  final String label;
  final String value;
  final VoidCallback onCopy;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 6, 8),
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
                    color: AppColors.muted,
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 2),
                SelectableText(
                  value,
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 11,
                    color: AppColors.ink,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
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

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: const TextStyle(
        color: AppColors.ink,
        fontSize: 14.5,
        fontWeight: FontWeight.w800,
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({
    required this.icon,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, color: AppColors.pine, size: 17),
        const SizedBox(width: 8),
        SizedBox(
          width: 108,
          child: Text(
            label,
            style: const TextStyle(
              color: AppColors.muted,
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        Expanded(
          child: SelectableText(
            value,
            style: const TextStyle(
              color: AppColors.ink,
              fontSize: 13.5,
              height: 1.35,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}

class _ImageEvidenceSection extends StatelessWidget {
  const _ImageEvidenceSection({required this.images});

  final List<String> images;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const _SectionTitle('Ảnh minh chứng'),
        const SizedBox(height: 8),
        SizedBox(
          height: 98,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: images.length,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (context, index) {
              final imageUrl = images[index];

              return Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => showDialog<void>(
                    context: context,
                    barrierDismissible: true,
                    useSafeArea: true,
                    builder: (_) => _ImagePreviewDialog(imageUrl: imageUrl),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                      child: Image.network(
                        imageUrl,
                        width: 120,
                        height: 98,
                        fit: BoxFit.cover,
                        cacheWidth: 320,
                        loadingBuilder: (_, child, progress) => progress == null
                            ? child
                            : Container(
                                width: 120,
                                height: 98,
                                color: AppColors.moss,
                                child: const Icon(
                                  Icons.image_outlined,
                                  color: AppColors.pine,
                                ),
                              ),
                        errorBuilder: (_, _, _) => Container(
                          width: 120,
                          height: 98,
                          color: AppColors.surfaceSubtle,
                          child: const Icon(Icons.broken_image_outlined),
                        ),
                      ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _VideoEvidenceSection extends StatelessWidget {
  const _VideoEvidenceSection({required this.videos});

  final List<String> videos;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const _SectionTitle('Video minh chứng'),
        const SizedBox(height: 8),
        SizedBox(
          height: 60,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: videos.length,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (context, index) {
              final videoUrl = videos[index];
              final name = _mediaName(videoUrl);

              return Material(
                color: AppColors.moss,
                borderRadius: BorderRadius.circular(12),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => showDialog<void>(
                    context: context,
                    barrierDismissible: true,
                    useSafeArea: true,
                    builder: (_) => _VideoPlayerDialog(videoUrl: videoUrl),
                  ),
                  child: Container(
                    width: 204,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: AppColors.pine.withValues(alpha: 0.2),
                      ),
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 34,
                          height: 34,
                          decoration: const BoxDecoration(
                            color: AppColors.pine,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.play_arrow_rounded,
                            color: Colors.white,
                            size: 20,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            name,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.ink,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _ImagePreviewDialog extends StatelessWidget {
  const _ImagePreviewDialog({required this.imageUrl});

  final String imageUrl;

  @override
  Widget build(BuildContext context) {
    final maxImageHeight = (MediaQuery.sizeOf(context).height * 0.65)
        .clamp(180.0, 560.0);
    return Dialog(
      insetPadding: const EdgeInsets.all(16),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560),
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
                        color: AppColors.ink,
                        fontWeight: FontWeight.w800,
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
                              height: 220,
                              child: Center(child: CircularProgressIndicator()),
                            ),
                      errorBuilder: (_, _, _) => Container(
                        height: 220,
                        alignment: Alignment.center,
                        color: AppColors.surfaceSubtle,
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
}

class _VideoPlayerDialog extends StatefulWidget {
  const _VideoPlayerDialog({required this.videoUrl});

  final String videoUrl;

  @override
  State<_VideoPlayerDialog> createState() => _VideoPlayerDialogState();
}

class _VideoPlayerDialogState extends State<_VideoPlayerDialog> {
  VideoPlayerController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _initializePlayer();
  }

  Future<void> _initializePlayer() async {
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
      if (!mounted) return;
      setState(() {
        _controller = null;
        _error = 'Không thể phát video này.';
      });
    }
  }

  Future<void> _seekRelative(Duration delta) async {
    final controller = _controller;
    if (controller == null || !controller.value.isInitialized) return;

    final duration = controller.value.duration;
    final current = controller.value.position;
    final target = current + delta;
    final clamped = target < Duration.zero
        ? Duration.zero
        : (target > duration ? duration : target);

    await controller.seekTo(clamped);
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      insetPadding: const EdgeInsets.all(16),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(14),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Video nhật ký',
                      style: TextStyle(
                        color: AppColors.ink,
                        fontWeight: FontWeight.w800,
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
                  padding: const EdgeInsets.symmetric(vertical: 18),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                )
              else if (_controller == null)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 26),
                  child: CircularProgressIndicator(),
                )
              else
                _VideoPlayerContent(
                  controller: _controller!,
                  onSeek: _seekRelative,
                  onTogglePlay: () async {
                    final controller = _controller;
                    if (controller == null) return;
                    if (controller.value.isPlaying) {
                      await controller.pause();
                    } else {
                      await controller.play();
                    }
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _VideoPlayerContent extends StatelessWidget {
  const _VideoPlayerContent({
    required this.controller,
    required this.onSeek,
    required this.onTogglePlay,
  });

  final VideoPlayerController controller;
  final ValueChanged<Duration> onSeek;
  final VoidCallback onTogglePlay;

  @override
  Widget build(BuildContext context) {
    final maxVideoHeight = (MediaQuery.sizeOf(context).height * 0.5)
        .clamp(160.0, 420.0);
    return ValueListenableBuilder<VideoPlayerValue>(
      valueListenable: controller,
      builder: (context, value, _) {
        return Column(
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
                  child: VideoPlayer(controller),
                ),
              ),
            ),
            const SizedBox(height: 8),
            VideoProgressIndicator(
              controller,
              allowScrubbing: true,
              colors: VideoProgressColors(
                playedColor: AppColors.pine,
                backgroundColor: Colors.black.withValues(alpha: 0.2),
                bufferedColor: AppColors.leaf.withValues(alpha: 0.5),
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              alignment: WrapAlignment.center,
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton.icon(
                  onPressed: () => onSeek(const Duration(seconds: -10)),
                  icon: const Icon(Icons.replay_10_rounded, size: 18),
                  label: const Text('-10s'),
                ),
                FilledButton.icon(
                  onPressed: onTogglePlay,
                  icon: Icon(
                    value.isPlaying
                        ? Icons.pause_rounded
                        : Icons.play_arrow_rounded,
                    size: 18,
                  ),
                  label: Text(value.isPlaying ? 'Tạm dừng' : 'Phát'),
                ),
                OutlinedButton.icon(
                  onPressed: () => onSeek(const Duration(seconds: 10)),
                  icon: const Icon(Icons.forward_10_rounded, size: 18),
                  label: const Text('+10s'),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

class _OverviewPanel extends StatelessWidget {
  const _OverviewPanel({required this.batch, required this.events});

  final Batch batch;
  final List<BatchEvent> events;

  @override
  Widget build(BuildContext context) {
    final confirmed =
        events.where((event) => event.onChainStatus == 'confirmed').length;
    final batchCode = batch.batchCode.isEmpty ? batch.batchId : batch.batchCode;

    return Column(
      children: [
        Row(
          children: [
            Expanded(
              child: _MetricCard(value: '${events.length}', label: 'Sự kiện'),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _MetricCard(value: '$confirmed', label: 'Xác thực'),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _MetricCard(
                value: formatQuantity(batch.currentQuantity),
                label: batch.unit,
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        _SoftCard(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const _SectionTitle('Thông tin lô'),
              const SizedBox(height: 10),
              _InfoRow(
                icon: Icons.qr_code_2_rounded,
                label: 'Mã lô',
                value: batchCode,
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.inventory_2_outlined,
                label: 'Sản phẩm',
                value: batch.productName.isEmpty
                    ? 'Chưa cập nhật'
                    : batch.productName,
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.category_outlined,
                label: 'Danh mục',
                value: batch.productType.isEmpty
                    ? 'Chưa cập nhật'
                    : batch.productType,
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.eco_outlined,
                label: 'Loại',
                value: _productKindLabel(batch.productKind),
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.place_outlined,
                label: 'Xuất xứ',
                value: batch.origin.isEmpty ? 'Chưa cập nhật' : batch.origin,
              ),
              if (batch.cultivationTime.isNotEmpty) ...[
                const SizedBox(height: 8),
                _InfoRow(
                  icon: Icons.calendar_month_outlined,
                  label: 'Mùa vụ',
                  value: batch.cultivationTime,
                ),
              ],
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.scale_outlined,
                label: 'Ban đầu',
                value: '${formatQuantity(batch.initialQuantity)} ${batch.unit}',
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.warehouse_outlined,
                label: 'Tồn hiện tại',
                value: '${formatQuantity(batch.currentQuantity)} ${batch.unit}',
              ),
              const SizedBox(height: 8),
              _InfoRow(
                icon: Icons.flag_outlined,
                label: 'Trạng thái',
                value: productStatusLabel(batch.status),
              ),
              const SizedBox(height: 12),
              const Divider(height: 1),
              const SizedBox(height: 12),
              const _SectionTitle('Mô tả'),
              const SizedBox(height: 6),
              Text(
                batch.description.isEmpty
                    ? 'Thông tin truy xuất được tổng hợp theo từng công đoạn của lô nông sản.'
                    : batch.description,
                style: const TextStyle(color: AppColors.ink, height: 1.48),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _EvidencePanel extends StatelessWidget {
  const _EvidencePanel({required this.events});

  final List<BatchEvent> events;

  @override
  Widget build(BuildContext context) {
    final images = events.expand((event) => event.imageUrls).toList();
    final videos = events.expand((event) => event.videoUrls).toList();

    if (images.isEmpty && videos.isEmpty) {
      return const _SoftCard(
        padding: EdgeInsets.all(20),
        child: Row(
          children: [
            Icon(Icons.photo_library_outlined, color: AppColors.muted),
            SizedBox(width: 10),
            Expanded(
              child: Text('Chưa có ảnh hoặc video minh chứng cho lô này.'),
            ),
          ],
        ),
      );
    }

    return _SoftCard(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (images.isNotEmpty) ...[
            _SectionTitle('Ảnh minh chứng (${images.length})'),
            const SizedBox(height: 10),
            LayoutBuilder(
              builder: (context, constraints) {
                const spacing = 8.0;
                const columns = 3;
                final tileSize =
                    ((constraints.maxWidth - spacing * (columns - 1)) / columns)
                        .clamp(76.0, 140.0);
                final decodePx =
                    (tileSize * MediaQuery.devicePixelRatioOf(context))
                        .round()
                        .clamp(160, 360);
                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: [
                    for (final image in images)
                      Material(
                        color: Colors.transparent,
                        child: InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: () => showDialog<void>(
                            context: context,
                            barrierDismissible: true,
                            useSafeArea: true,
                            builder: (_) =>
                                _ImagePreviewDialog(imageUrl: image),
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(12),
                            child: Image.network(
                              image,
                              width: tileSize,
                              height: tileSize,
                              fit: BoxFit.cover,
                              cacheWidth: decodePx,
                              loadingBuilder: (_, child, progress) =>
                                  progress == null
                                  ? child
                                  : Container(
                                      width: tileSize,
                                      height: tileSize,
                                      color: AppColors.moss,
                                      alignment: Alignment.center,
                                      child: const Icon(
                                        Icons.image_outlined,
                                        color: AppColors.pine,
                                      ),
                                    ),
                              errorBuilder: (_, _, _) => Container(
                                width: tileSize,
                                height: tileSize,
                                color: AppColors.surfaceSubtle,
                                alignment: Alignment.center,
                                child: const Icon(Icons.broken_image_outlined),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
          if (images.isNotEmpty && videos.isNotEmpty)
            const SizedBox(height: 16),
          if (videos.isNotEmpty) _VideoEvidenceSection(videos: videos),
        ],
      ),
    );
  }
}

class _LookupEmptyState extends ConsumerStatefulWidget {
  const _LookupEmptyState({required this.controller, required this.onSubmit});

  final TextEditingController controller;
  final void Function([String? resolvedIdentifier]) onSubmit;

  @override
  ConsumerState<_LookupEmptyState> createState() => _LookupEmptyStateState();
}

class _LookupEmptyStateState extends ConsumerState<_LookupEmptyState> {
  String _query = '';

  @override
  void initState() {
    super.initState();
    _query = widget.controller.text;
    widget.controller.addListener(_onTextChanged);
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onTextChanged);
    super.dispose();
  }

  void _onTextChanged() {
    if (_query != widget.controller.text) {
      setState(() => _query = widget.controller.text);
    }
  }

  @override
  Widget build(BuildContext context) {
    final publicProductsAsync = ref.watch(publicProductListProvider);
    final normalizedQuery = _query.trim().toLowerCase();

    void handleSubmit() {
      final raw = _query.trim();
      if (raw.isEmpty) return;
      final loaded = publicProductsAsync.valueOrNull;
      if (loaded != null) {
        final exactCode = loaded.where((p) {
          final code = (p.batchCode ?? '').trim().toLowerCase();
          return code == normalizedQuery || p.batchId.toLowerCase() == normalizedQuery;
        });
        if (exactCode.isNotEmpty) {
          final match = exactCode.first;
          widget.onSubmit(
            (match.batchCode?.isNotEmpty == true)
                ? match.batchCode!
                : match.batchId,
          );
          return;
        }
        final matching = loaded.where((product) {
          final haystack = [
            product.name,
            product.batchCode ?? '',
            product.batchId,
            product.category,
            product.origin,
          ].join(' ').toLowerCase();
          return haystack.contains(normalizedQuery);
        }).toList();
        if (matching.length == 1) {
          final match = matching.first;
          widget.onSubmit(
            (match.batchCode?.isNotEmpty == true)
                ? match.batchCode!
                : match.batchId,
          );
          return;
        }
      }
      widget.onSubmit(raw);
    }

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(publicProductListProvider);
        try {
          await ref.read(publicProductListProvider.future);
        } catch (_) {}
      },
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
        children: [
          _SoftCard(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Tra cứu lô nông sản',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 4),
                Text(
                  'Nhập mã lô, tên nông sản hoặc quét mã QR trên bao bì để xem toàn bộ hành trình sản phẩm.',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: widget.controller,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => handleSubmit(),
                  decoration: InputDecoration(
                    labelText: 'Mã lô hoặc tên nông sản',
                    hintText: 'VD: DL-CUCHI-2610-05 hoặc Dưa lưới',
                    prefixIcon: const Icon(Icons.search_rounded),
                    suffixIcon: normalizedQuery.isEmpty
                        ? null
                        : IconButton(
                            tooltip: 'Xóa từ khóa',
                            onPressed: () {
                              widget.controller.clear();
                              setState(() => _query = '');
                            },
                            icon: const Icon(Icons.close_rounded, size: 18),
                          ),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: normalizedQuery.isEmpty
                            ? null
                            : handleSubmit,
                        icon: const Icon(Icons.search_rounded, size: 19),
                        label: const Text('Tra mã lô'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () =>
                            Navigator.pushNamed(context, AppRouter.scanner),
                        icon: const Icon(
                          Icons.qr_code_scanner_rounded,
                          size: 19,
                        ),
                        label: const Text('Quét QR'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          Text(
            normalizedQuery.isEmpty
                ? 'Nông sản minh bạch mới cập nhật'
                : 'Kết quả gợi ý phù hợp',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 10),
          publicProductsAsync.when(
            loading: () => const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(child: CircularProgressIndicator()),
            ),
            error: (_, _) => _SoftCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Không tải được danh sách gợi ý. Bạn vẫn có thể quét QR hoặc nhập mã lô trực tiếp.',
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () => ref.invalidate(publicProductListProvider),
                    icon: const Icon(Icons.refresh_rounded, size: 18),
                    label: const Text('Thử lại'),
                  ),
                ],
              ),
            ),
            data: (products) {
              final filtered = normalizedQuery.isEmpty
                  ? products
                  : products.where((product) {
                      final haystack = [
                        product.name,
                        product.batchCode ?? '',
                        product.batchId,
                        product.category,
                        product.origin,
                      ].join(' ').toLowerCase();
                      return haystack.contains(normalizedQuery);
                    }).toList();
              if (filtered.isEmpty) {
                return _SoftCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        normalizedQuery.isEmpty
                            ? 'Chưa có lô nông sản công khai nào.'
                            : 'Không có sản phẩm gợi ý khớp "${_query.trim()}". Nếu đây là mã lô cụ thể, hãy nhấn "Tra mã lô".',
                      ),
                      if (normalizedQuery.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        TextButton(
                          onPressed: () {
                            widget.controller.clear();
                            setState(() => _query = '');
                          },
                          child: const Text('Xóa từ khóa'),
                        ),
                      ],
                    ],
                  ),
                );
              }
              return Column(
                children: filtered
                    .map(
                      (product) => Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: _PublicProductTile(product: product),
                      ),
                    )
                    .toList(),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _PublicProductTile extends StatelessWidget {
  const _PublicProductTile({required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final code = (product.batchCode != null && product.batchCode!.isNotEmpty)
        ? product.batchCode!
        : product.batchId;
    final img = product.images.isNotEmpty ? product.images.first : '';

    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => Navigator.pushNamed(
          context,
          '${AppRouter.trace}?productId=${Uri.encodeQueryComponent(code)}',
        ),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 60,
                  height: 60,
                  child: img.isEmpty
                      ? const ColoredBox(
                          color: AppColors.moss,
                          child: Icon(Icons.eco_rounded, color: AppColors.pine),
                        )
                      : ColoredBox(
                          color: AppColors.moss,
                          child: Image.network(
                            img,
                            fit: BoxFit.cover,
                            cacheWidth: 180,
                            loadingBuilder: (context, child, progress) {
                              if (progress == null) return child;
                              return const Center(
                                child: Icon(
                                  Icons.eco_outlined,
                                  color: AppColors.pine,
                                  size: 22,
                                ),
                              );
                            },
                            errorBuilder: (_, _, _) => const ColoredBox(
                              color: AppColors.moss,
                              child: Icon(
                                Icons.eco_rounded,
                                color: AppColors.pine,
                              ),
                            ),
                          ),
                        ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      product.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 15,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '$code • ${product.origin}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.muted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
            ],
          ),
        ),
      ),
    );
  }
}

class _DashboardErrorState extends StatelessWidget {
  const _DashboardErrorState({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: _SoftCard(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.error_outline_rounded,
                color: AppColors.danger,
                size: 36,
              ),
              const SizedBox(height: 12),
              Text(message, textAlign: TextAlign.center),
              const SizedBox(height: 14),
              FilledButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('Thử lại'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SoftCard extends StatelessWidget {
  const _SoftCard({
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.color = AppColors.surface,
    this.borderColor = AppColors.border,
  });

  final Widget child;
  final EdgeInsets padding;
  final Color color;
  final Color borderColor;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(16);
    return Container(
      decoration: BoxDecoration(
        color: color,
        borderRadius: radius,
        border: Border.all(color: borderColor),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A123222),
            blurRadius: 10,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: Material(
        type: MaterialType.transparency,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}

class _LargeIconBubble extends StatelessWidget {
  const _LargeIconBubble({required this.icon, required this.color});

  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 48,
      height: 48,
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(13),
      ),
      child: Icon(icon, color: color, size: 25),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({
    required this.label,
    this.color = AppColors.pine,
    this.icon = Icons.check_circle_outline_rounded,
  });

  final String label;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: color, size: 15),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: color,
                fontSize: 12,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MetaLine extends StatelessWidget {
  const _MetaLine({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, size: 15, color: AppColors.muted),
        const SizedBox(width: 5),
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.muted,
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ],
    );
  }
}

class _DetailBox extends StatelessWidget {
  const _DetailBox({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(11),
      decoration: BoxDecoration(
        color: AppColors.surfaceSubtle,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.muted,
              fontWeight: FontWeight.w700,
              fontSize: 11.5,
            ),
          ),
          const SizedBox(height: 3),
          Text(
            value,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.ink,
              fontSize: 13.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return _SoftCard(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              value,
              maxLines: 1,
              style: const TextStyle(
                color: AppColors.pine,
                fontSize: 20,
                fontWeight: FontWeight.w900,
              ),
            ),
          ),
          const SizedBox(height: 3),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.muted,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

Color _statusColor(String status) {
  switch (status) {
    case 'confirmed':
      return AppColors.pine;
    case 'failed':
      return AppColors.danger;
    case 'skipped':
      return AppColors.muted;
    default:
      return AppColors.warning;
  }
}

String _statusText(String status) {
  switch (status) {
    case 'confirmed':
      return 'Đã xác nhận';
    case 'failed':
      return 'Thất bại';
    case 'pending':
      return 'Đang chờ';
    case 'skipped':
      return 'Lưu nội bộ';
    default:
      return status;
  }
}

IconData _statusIcon(String status) {
  switch (status) {
    case 'confirmed':
      return Icons.verified_rounded;
    case 'failed':
      return Icons.error_outline_rounded;
    case 'skipped':
      return Icons.inventory_2_outlined;
    default:
      return Icons.schedule_rounded;
  }
}

Color _actionColor(String actionType) {
  switch (actionType) {
    case 'HARVESTING':
      return const Color(0xFF6D28D9);
    case 'PACKAGING':
      return const Color(0xFFBE185D);
    case 'SHIPPING':
      return const Color(0xFF0F766E);
    case 'PESTICIDE':
    case 'PEST_CONTROL':
      return const Color(0xFFC2410C);
    case 'PROCESSING':
      return const Color(0xFF1D4ED8);
    case 'QUALITY_CHECK':
      return const Color(0xFF0284C7);
    default:
      return AppColors.pine;
  }
}

IconData _iconForAction(String actionType) {
  switch (actionType) {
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
    case 'STATUS_UPDATE':
      return Icons.sync_alt_rounded;
    default:
      return Icons.timeline_rounded;
  }
}

String _productKindLabel(String value) {
  switch (value) {
    case 'Plant':
      return 'Cây trồng';
    case 'Animal':
      return 'Vật nuôi';
    default:
      return value.isEmpty ? 'Chưa cập nhật' : value;
  }
}

String _mediaName(String input) {
  final uri = Uri.tryParse(input);
  if (uri != null && uri.pathSegments.isNotEmpty) {
    return uri.pathSegments.last;
  }

  final parts = input.split('/');
  return parts.isNotEmpty ? parts.last : input;
}
