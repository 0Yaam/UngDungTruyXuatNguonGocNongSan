import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/providers/providers.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class FarmerDashboardScreen extends ConsumerStatefulWidget {
  const FarmerDashboardScreen({super.key});

  @override
  ConsumerState<FarmerDashboardScreen> createState() =>
      _FarmerDashboardScreenState();
}

class _FarmerDashboardScreenState extends ConsumerState<FarmerDashboardScreen> {
  final TextEditingController _searchController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  final GlobalKey _batchListKey = GlobalKey();
  String _searchQuery = '';
  String _statusFilter = 'active'; // active | completed | warning | all
  bool _scrolledPastHero = false;

  void _scrollToBatchList() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final targetContext = _batchListKey.currentContext;
      if (!mounted || targetContext == null) return;
      Scrollable.ensureVisible(
        targetContext,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOutCubic,
        alignment: 0.06,
      );
    });
  }

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
  }

  void _onScroll() {
    final passed = _scrollController.hasClients && _scrollController.offset > 130;
    if (passed != _scrolledPastHero) {
      setState(() => _scrolledPastHero = passed);
    }
  }

  @override
  void dispose() {
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  bool _isWarningBatch(Batch batch) {
    if (batch.status == 'recalled') return true;
    if (batch.status != 'active' || batch.initialQuantity <= 0) {
      return false;
    }
    return batch.currentQuantity / batch.initialQuantity < 0.25;
  }

  List<_UnitInventorySummary> _computeInventorySummary(
    List<Batch> activeBatches,
  ) {
    if (activeBatches.isEmpty) return const [];
    final totalsByUnit = <String, ({double quantity, int count})>{};
    for (final batch in activeBatches) {
      final unit = batch.unit.trim().isEmpty ? 'kg' : batch.unit.trim();
      final prev = totalsByUnit[unit];
      totalsByUnit[unit] = (
        quantity: (prev?.quantity ?? 0) + batch.currentQuantity,
        count: (prev?.count ?? 0) + 1,
      );
    }
    final summary = totalsByUnit.entries
        .map(
          (entry) => _UnitInventorySummary(
            unit: entry.key,
            quantity: entry.value.quantity,
            batchCount: entry.value.count,
          ),
        )
        .toList()
      ..sort((a, b) {
        final cmp = b.quantity.compareTo(a.quantity);
        return cmp != 0 ? cmp : a.unit.compareTo(b.unit);
      });
    return summary;
  }

  void _showInventoryBreakdown(List<_UnitInventorySummary> summary) {
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (sheetContext) => SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.inputBorder,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Tổng tồn theo đơn vị',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Đóng',
                    onPressed: () => Navigator.pop(sheetContext),
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
              const SizedBox(height: 2),
              const Text(
                'Thống kê tồn kho hiện tại của các lô đang theo dõi.',
                style: TextStyle(color: AppColors.muted, fontSize: 13),
              ),
              const SizedBox(height: 14),
              for (var i = 0; i < summary.length; i++) ...[
                if (i > 0) const Divider(height: 1),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${summary[i].batchCount} lô (${summary[i].unit})',
                          style: const TextStyle(
                            color: AppColors.ink,
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      Text(
                        _formatCompactQuantity(
                          summary[i].quantity,
                          summary[i].unit,
                        ),
                        style: const TextStyle(
                          color: AppColors.pine,
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () {
                    Navigator.pop(sheetContext);
                    setState(() => _statusFilter = 'all');
                    _scrollToBatchList();
                  },
                  child: const Text('Xem tất cả lô'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final batchesAsync = ref.watch(batchListProvider);
    final authData = ref.watch(authStateProvider);
    final userMap = authData?['user'] is Map<String, dynamic>
        ? authData!['user'] as Map<String, dynamic>
        : authData;
    final role = (userMap?['role'] ?? authData?['role'] ?? '')
        .toString()
        .toLowerCase();
    final rawName =
        (userMap?['name'] ??
                [userMap?['first_name'], userMap?['last_name']]
                    .whereType<Object>()
                    .join(' '))
            .toString()
            .trim();
    final userName = rawName.isEmpty ? 'Người dùng AgriTrace' : rawName;
    final userRole = _roleLabel(role);
    final canUseDiseaseDetection = const {
      'admin',
      'manager',
      'farmer',
    }.contains(role);
    final isPrivileged = role == 'admin' || role == 'manager';
    final canViewTrash = isPrivileged;
    final canDeleteProduct = role == 'admin';

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: _scrolledPastHero ? kLightSystemOverlay : kDarkSystemOverlay,
      child: ColoredBox(
        color: AppColors.canvas,
        child: batchesAsync.when(
          loading: () => _DashboardLoading(
            userName: userName,
            roleLabel: userRole,
            location: (userMap?['address'] ?? '').toString().trim().isNotEmpty
                ? userMap!['address'].toString().trim()
                : 'Đang tải vùng sản xuất...',
            controller: _searchController,
            onChanged: (value) => setState(() => _searchQuery = value),
            onScan: () => Navigator.pushNamed(context, AppRouter.scanner),
            canUseDiseaseDetection: canUseDiseaseDetection,
            canViewTrash: canViewTrash,
          ),
          error: (error, _) => SafeArea(
            child: _ErrorState(
              message:
                  'Không tải được danh sách lô nông sản.\n${_friendlyError(error)}',
              onRetry: () => ref.invalidate(batchListProvider),
            ),
          ),
          data: (batches) {
            final normalizedQuery = _searchQuery.trim().toLowerCase();
            final activeBatches = batches
                .where(
                  (batch) =>
                      batch.status != 'completed' &&
                      batch.status != 'recalled' &&
                      batch.currentQuantity > 0,
                )
                .toList();
            final closedBatches = batches
                .where(
                  (batch) =>
                      batch.status == 'completed' ||
                      batch.status == 'recalled' ||
                      batch.currentQuantity <= 0,
                )
                .toList();
            final warningBatches = batches.where(_isWarningBatch).toList();

            final effectiveFilter =
                _statusFilter == 'warning' && warningBatches.isEmpty
                    ? 'active'
                    : _statusFilter;

            final statusScopedBatches = switch (effectiveFilter) {
              'active' => activeBatches,
              'completed' => closedBatches,
              'warning' => warningBatches,
              _ => batches,
            };

            final displayedBatches = normalizedQuery.isEmpty
                ? statusScopedBatches
                : statusScopedBatches.where((batch) {
                    final haystack = [
                      batch.batchId,
                      batch.batchCode,
                      batch.productName,
                      batch.productType,
                      batch.origin,
                      productStatusLabel(batch.status),
                      batch.status,
                    ].join(' ').toLowerCase();
                    return haystack.contains(normalizedQuery);
                  }).toList();

            final inventorySummary = _computeInventorySummary(activeBatches);
            final inventoryDisplay = inventorySummary.isEmpty
                ? '0'
                : _formatCompactQuantity(
                    inventorySummary.first.quantity,
                    inventorySummary.first.unit,
                  );
            final inventoryLabel = inventorySummary.length > 1
                ? 'Tổng tồn\n(+${inventorySummary.length - 1} đv)'
                : 'Tổng tồn';
            final totalJournalCount = batches.fold<int>(
              0,
              (sum, batch) => sum + batch.events.length,
            );
            final location = batches
                .map((batch) => batch.origin)
                .firstWhere(
                  (origin) => origin.trim().isNotEmpty,
                  orElse: () {
                    final addr = (userMap?['address'] ?? '').toString().trim();
                    return addr.isEmpty ? 'Chưa cập nhật địa chỉ' : addr;
                  },
                );

            final topInset = MediaQuery.paddingOf(context).top;
            return Stack(
              children: [
                RefreshIndicator(
                  edgeOffset: topInset,
                  onRefresh: () async {
                    ref.invalidate(unreadNotificationCountProvider);
                    ref.invalidate(batchListProvider);
                    try {
                      await ref.read(batchListProvider.future);
                    } catch (_) {}
                  },
                  child: ListView(
                    controller: _scrollController,
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.only(bottom: 28),
                    children: [
                  _DashboardHero(
                    userName: userName,
                    roleLabel: userRole,
                    location: location,
                    controller: _searchController,
                    onChanged: (value) => setState(() => _searchQuery = value),
                    onClear: _searchQuery.trim().isEmpty
                        ? null
                        : () {
                            _searchController.clear();
                            setState(() => _searchQuery = '');
                          },
                    onScan: () =>
                        Navigator.pushNamed(context, AppRouter.scanner),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: _TodayOverviewCard(
                      batchCount: activeBatches.length,
                      inventoryDisplay: inventoryDisplay,
                      inventoryLabel: inventoryLabel,
                      journalCount: totalJournalCount,
                      warningCount: warningBatches.length,
                      onActiveTap: () {
                        setState(() => _statusFilter = 'active');
                        _scrollToBatchList();
                      },
                      onInventoryTap: inventorySummary.length > 1
                          ? () => _showInventoryBreakdown(inventorySummary)
                          : () {
                              setState(() => _statusFilter = 'all');
                              _scrollToBatchList();
                            },
                      onJournalTap: () => Navigator.pushNamedAndRemoveUntil(
                        context,
                        AppRouter.addEvent,
                        (_) => false,
                      ),
                      onWarningTap: warningBatches.isEmpty
                          ? null
                          : () {
                              setState(() => _statusFilter = 'warning');
                              _scrollToBatchList();
                            },
                    ),
                  ),
                  const SizedBox(height: 18),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Text(
                      'Thao tác nhanh',
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        color: AppColors.forest,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: _QuickActionsGrid(
                      actions: _buildQuickActions(
                        context,
                        includeDiseaseDetection: canUseDiseaseDetection,
                        includeTrash: canViewTrash,
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Padding(
                    key: _batchListKey,
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            isPrivileged
                                ? 'Danh sách lô nông sản'
                                : 'Lô nông sản của tôi',
                            style: Theme.of(context).textTheme.titleLarge
                                ?.copyWith(color: AppColors.forest),
                          ),
                        ),
                        Text(
                          '${displayedBatches.length} lô',
                          style: const TextStyle(
                            color: AppColors.muted,
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        ChoiceChip(
                          label: Text('Đang theo dõi (${activeBatches.length})'),
                          selected: effectiveFilter == 'active',
                          onSelected: (_) =>
                              setState(() => _statusFilter = 'active'),
                        ),
                        ChoiceChip(
                          label: Text(
                            'Hoàn tất / Đã đóng (${closedBatches.length})',
                          ),
                          selected: effectiveFilter == 'completed',
                          onSelected: (_) =>
                              setState(() => _statusFilter = 'completed'),
                        ),
                        if (warningBatches.isNotEmpty)
                          ChoiceChip(
                            label: Text('Cảnh báo (${warningBatches.length})'),
                            selected: effectiveFilter == 'warning',
                            onSelected: (_) =>
                                setState(() => _statusFilter = 'warning'),
                          ),
                        ChoiceChip(
                          label: Text('Tất cả (${batches.length})'),
                          selected: effectiveFilter == 'all',
                          onSelected: (_) =>
                              setState(() => _statusFilter = 'all'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (batches.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: GlassPanel(
                        child: Column(
                          children: [
                            const GlassIconCapsule(
                              icon: Icons.inventory_2_outlined,
                              color: AppColors.pine,
                              size: 52,
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              'Chưa có lô nông sản nào',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 16,
                                color: AppColors.ink,
                              ),
                            ),
                            const SizedBox(height: 4),
                            const Text(
                              'Tạo lô đầu tiên để sinh mã QR và bắt đầu ghi nhật ký truy xuất.',
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 14),
                            FilledButton.icon(
                              onPressed: () => Navigator.pushNamed(
                                context,
                                AppRouter.createProduct,
                              ),
                              icon: const Icon(Icons.add_rounded),
                              label: const Text('Tạo lô mới'),
                            ),
                          ],
                        ),
                      ),
                    )
                  else if (displayedBatches.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: GlassPanel(
                        child: Column(
                          children: [
                            Text(
                              normalizedQuery.isEmpty
                                  ? 'Không có lô nông sản nào ở trạng thái đang chọn.'
                                  : 'Không tìm thấy lô phù hợp với "${_searchQuery.trim()}".',
                              textAlign: TextAlign.center,
                            ),
                            if (normalizedQuery.isNotEmpty ||
                                effectiveFilter != 'all') ...[
                              const SizedBox(height: 10),
                              TextButton(
                                onPressed: () {
                                  _searchController.clear();
                                  setState(() {
                                    _searchQuery = '';
                                    _statusFilter = 'all';
                                  });
                                },
                                child: const Text('Xem tất cả lô'),
                              ),
                            ],
                          ],
                        ),
                      ),
                    )
                  else
                    ...displayedBatches.map(
                      (batch) => Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                        child: _BatchCard(
                          batch: batch,
                          allBatches: batches,
                          canDelete: canDeleteProduct,
                          isPrivileged: role == 'admin' || role == 'manager',
                        ),
                      ),
                    ),
                ],
              ),
                ),
                if (_scrolledPastHero && topInset > 0)
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    height: topInset + 8,
                    child: IgnorePointer(
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [
                              AppColors.canvas,
                              AppColors.canvas,
                              AppColors.canvas.withValues(alpha: 0),
                            ],
                            stops: const [0, 0.78, 1],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _DashboardLoading extends StatelessWidget {
  const _DashboardLoading({
    required this.userName,
    required this.roleLabel,
    required this.location,
    required this.controller,
    required this.onChanged,
    required this.onScan,
    required this.canUseDiseaseDetection,
    required this.canViewTrash,
  });

  final String userName;
  final String roleLabel;
  final String location;
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final VoidCallback onScan;
  final bool canUseDiseaseDetection;
  final bool canViewTrash;

  @override
  Widget build(BuildContext context) {
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.only(bottom: 28),
      children: [
        _DashboardHero(
          userName: userName,
          roleLabel: roleLabel,
          location: location,
          controller: controller,
          onChanged: onChanged,
          onScan: onScan,
        ),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 16),
          child: GlassPanel(
            padding: EdgeInsets.symmetric(vertical: 28, horizontal: 16),
            child: Column(
              children: [
                CircularProgressIndicator(),
                SizedBox(height: 12),
                Text('Đang tải dữ liệu nông trại...'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 18),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Text(
            'Thao tác nhanh',
            style: Theme.of(context).textTheme.titleLarge?.copyWith(
              color: AppColors.forest,
            ),
          ),
        ),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: _QuickActionsGrid(
            actions: _buildQuickActions(
              context,
              includeDiseaseDetection: canUseDiseaseDetection,
              includeTrash: canViewTrash,
            ),
          ),
        ),
      ],
    );
  }
}

class _BatchCard extends ConsumerWidget {
  const _BatchCard({
    required this.batch,
    required this.allBatches,
    required this.canDelete,
    required this.isPrivileged,
  });

  final Batch batch;
  final List<Batch> allBatches;
  final bool canDelete;
  final bool isPrivileged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sortedEvents = [...batch.events]
      ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
    final harvestEvents = sortedEvents
        .where((event) => event.actionType == 'HARVESTING')
        .toList();
    final latestHarvestEvent = harvestEvents.isEmpty
        ? null
        : harvestEvents.last;
    final timelineRoute = '${AppRouter.timeline}?batchId=${batch.batchId}';
    final addEventRoute = '${AppRouter.addEvent}?batchId=${batch.batchId}';
    final camerasRoute = '${AppRouter.cameras}?batchId=${batch.batchId}';
    final cameraCount = batch.liveCameras.length;
    final imageUrl = batch.imageUrls.isEmpty ? '' : batch.imageUrls.first;
    final batchCode = batch.batchCode.isNotEmpty
        ? batch.batchCode
        : _displayBatchCode(batch.batchId);
    final typeLabel = batch.productType.isEmpty
        ? 'Lô nông sản'
        : batch.productType;
    final harvestDate = latestHarvestEvent == null
        ? ''
        : 'Thu hoạch ${_formatShortDate(latestHarvestEvent.createdAt)}';

    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => Navigator.pushNamed(context, timelineRoute),
        onLongPress: () => _showBatchActions(
          context,
          ref,
          timelineRoute,
          addEventRoute,
          camerasRoute,
        ),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.border),
            boxShadow: const [
              BoxShadow(
                color: Color(0x0A123222),
                blurRadius: 10,
                offset: Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _ProductThumb(
                    imageUrl: imageUrl,
                    label: typeLabel,
                    width: 76,
                    height: 76,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Text(
                                batch.productName,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.ink,
                                  fontSize: 15.5,
                                  fontWeight: FontWeight.w800,
                                  height: 1.25,
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            _CompactStatusPill(status: batch.status),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.moss,
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            batchCode,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.pine,
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        if (batch.origin.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          _ProductMetaLine(
                            icon: Icons.place_outlined,
                            text: batch.origin,
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              const Divider(height: 1),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Text(
                              'Tồn kho: ',
                              style: TextStyle(
                                color: AppColors.muted,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Flexible(
                              child: Text(
                                '${_formatQuantity(batch.currentQuantity)} ${batch.unit}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.pine,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (harvestDate.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            harvestDate,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.muted,
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (cameraCount > 0)
                    _TinyIconButton(
                      icon: Icons.videocam_rounded,
                      tooltip: 'Quản lý camera',
                      onTap: () => Navigator.pushNamed(context, camerasRoute),
                    ),
                  _TinyIconButton(
                    icon: Icons.more_horiz_rounded,
                    tooltip: 'Tùy chọn lô',
                    onTap: () => _showBatchActions(
                      context,
                      ref,
                      timelineRoute,
                      addEventRoute,
                      camerasRoute,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showBatchActions(
    BuildContext context,
    WidgetRef ref,
    String timelineRoute,
    String addEventRoute,
    String camerasRoute,
  ) {
    showModalBottomSheet(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (sheetContext) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(sheetContext).height * 0.82,
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: AppColors.inputBorder,
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
                    child: Text(
                      batch.productName,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  const Divider(height: 1),
                  const SizedBox(height: 6),
                  _BatchSheetAction(
                    icon: Icons.timeline_rounded,
                    label: 'Mở timeline',
                    onTap: () {
                      Navigator.pop(sheetContext);
                      Navigator.pushNamed(context, timelineRoute);
                    },
                  ),
                  if (batch.status != 'completed' && batch.status != 'recalled')
                    _BatchSheetAction(
                      icon: Icons.add_circle_outline_rounded,
                      label: 'Thêm nhật ký',
                      onTap: () {
                        Navigator.pop(sheetContext);
                        Navigator.pushNamed(context, addEventRoute);
                      },
                    ),
                  _BatchSheetAction(
                    icon: Icons.edit_outlined,
                    label: 'Sửa thông tin lô',
                    onTap: () {
                      Navigator.pop(sheetContext);
                      Navigator.pushNamed(
                        context,
                        AppRouter.editProduct,
                        arguments: batch,
                      );
                    },
                  ),
                  _BatchSheetAction(
                    icon: Icons.videocam_outlined,
                    label: 'Quản lý camera',
                    onTap: () {
                      Navigator.pop(sheetContext);
                      Navigator.pushNamed(context, camerasRoute);
                    },
                  ),
                  if (batch.status != 'recalled')
                    _BatchSheetAction(
                      icon: Icons.account_tree_outlined,
                      label: 'Tách, gộp, thu hồi',
                      onTap: () {
                        Navigator.pop(sheetContext);
                        _showBatchWorkflowSheet(context, ref);
                      },
                    ),
                  if (canDelete)
                    _BatchSheetAction(
                      icon: Icons.delete_outline_rounded,
                      label: 'Xóa lô',
                      color: AppColors.danger,
                      onTap: () {
                        Navigator.pop(sheetContext);
                        _confirmDelete(context, ref);
                      },
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _runWorkflow(
    BuildContext parentContext,
    BuildContext sheetContext,
    WidgetRef ref,
    Future<void> Function() action,
    String successMessage,
  ) async {
    final messenger = ScaffoldMessenger.of(parentContext);
    await action();
    ref.invalidate(batchListProvider);
    ref.invalidate(batchTimelineProvider(batch.batchId));
    ref.invalidate(fullTraceProvider(batch.batchId));
    if (sheetContext.mounted && Navigator.of(sheetContext).canPop()) {
      Navigator.of(sheetContext).pop();
    }
    if (parentContext.mounted) {
      messenger.showSnackBar(SnackBar(content: Text(successMessage)));
    }
  }

  void _showBatchWorkflowSheet(BuildContext context, WidgetRef ref) {
    showModalBottomSheet(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (sheetContext) => _WorkflowSheet(
        batch: batch,
        allBatches: allBatches,
        isPrivileged: isPrivileged,
        onSplit: (quantity, childName, note) => _runWorkflow(
          context,
          sheetContext,
          ref,
          () => ref.read(batchServiceProvider).splitProduct(
                productId: batch.id,
                quantity: quantity,
                childName: childName,
                note: note,
              ),
          'Đã tách lô thành công.',
        ),
        onMerge: (targetBatch, targetSourceQuantity, targetName, note) =>
            _runWorkflow(
              context,
              sheetContext,
              ref,
              () => ref.read(batchServiceProvider).mergeProducts(
                    targetProductId: batch.id,
                    sourceProductId: targetBatch.id,
                    sourceQuantity: targetSourceQuantity,
                    targetName: targetName,
                    note: note,
                  ),
              'Đã gộp lô thành công.',
            ),
        onStatusChange: (status, reason, note) => _runWorkflow(
          context,
          sheetContext,
          ref,
          () => status == 'recalled'
              ? ref.read(batchServiceProvider).recallProduct(
                    productId: batch.id,
                    reason: reason,
                    note: note,
                  )
              : ref.read(batchServiceProvider).updateProductStatus(
                    productId: batch.id,
                    status: status,
                    reason: reason,
                    note: note,
                  ),
          status == 'recalled'
              ? 'Đã phát lệnh thu hồi lô.'
              : 'Đã chuyển trạng thái lô.',
        ),
      ),
    );
  }

  Future<void> _confirmDelete(BuildContext context, WidgetRef ref) async {
    final messenger = ScaffoldMessenger.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Chuyển lô vào thùng rác?'),
        content: Text(
          'Lô "${batch.productName}" sẽ được lưu trữ trong thùng rác. Bạn có thể khôi phục lại khi cần.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Xóa lô'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    try {
      await ref.read(batchServiceProvider).deleteProduct(batch.id);
      ref.invalidate(batchListProvider);
      messenger.showSnackBar(
        const SnackBar(content: Text('Đã chuyển lô vào thùng rác.')),
      );
    } catch (error) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(_friendlyError(error)),
          backgroundColor: AppColors.danger,
        ),
      );
    }
  }
}

String _friendlyError(Object error) {
  final message = error.toString();
  if (message.startsWith('Exception: ')) {
    return message.substring('Exception: '.length);
  }
  if (message.startsWith('DioException')) {
    return 'Không thể xử lý yêu cầu. Vui lòng kiểm tra lại kết nối hoặc dữ liệu.';
  }
  return message;
}

String _roleLabel(String role) {
  switch (role) {
    case 'admin':
      return 'Quản trị';
    case 'manager':
      return 'Quản lý';
    case 'farmer':
      return 'Nông dân';
    case 'consumer':
      return 'Người dùng';
    default:
      return 'Nông dân';
  }
}

class _DashboardHeader extends ConsumerWidget {
  const _DashboardHeader({
    required this.userName,
    required this.roleLabel,
    required this.location,
  });

  final String userName;
  final String roleLabel;
  final String location;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unreadCount = ref.watch(unreadNotificationCountProvider).maybeWhen(
      data: (count) => count,
      orElse: () => 0,
    );
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF0E3F24), Color(0xFF176035), Color(0xFF1F7A3E)],
        ),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(24)),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 46),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Xin chào,',
                      style: TextStyle(
                        color: Color(0xFFD6EEDD),
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          userName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 22,
                            height: 1.12,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.18),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            roleLabel,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        const Icon(
                          Icons.location_on_outlined,
                          color: Color(0xFFD6EEDD),
                          size: 15,
                        ),
                        const SizedBox(width: 5),
                        Expanded(
                          child: Text(
                            location,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Color(0xFFEAF7EE),
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              _HeaderIconButton(
                icon: Icons.notifications_none_rounded,
                badge: unreadCount,
                onTap: () => Navigator.pushNamedAndRemoveUntil(
                  context,
                  AppRouter.notifications,
                  (_) => false,
                ),
              ),
              const SizedBox(width: 6),
              _AvatarButton(
                initials: _initials(userName),
                onTap: () => Navigator.pushNamedAndRemoveUntil(
                  context,
                  AppRouter.account,
                  (_) => false,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return 'A';
  if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
  return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
}

class _DashboardHero extends StatelessWidget {
  const _DashboardHero({
    required this.userName,
    required this.roleLabel,
    required this.location,
    required this.controller,
    required this.onChanged,
    required this.onScan,
    this.onClear,
  });

  final String userName;
  final String roleLabel;
  final String location;
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final VoidCallback onScan;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        _DashboardHeader(
          userName: userName,
          roleLabel: roleLabel,
          location: location,
        ),
        Transform.translate(
          offset: const Offset(0, -26),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: _SearchScanBar(
              controller: controller,
              onChanged: onChanged,
              onClear: onClear,
              onScan: onScan,
            ),
          ),
        ),
      ],
    );
  }
}

class _HeaderIconButton extends StatelessWidget {
  const _HeaderIconButton({
    required this.icon,
    required this.onTap,
    this.badge = 0,
  });

  final IconData icon;
  final VoidCallback onTap;
  final int badge;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      excludeSemantics: true,
      label: badge > 0 ? 'Thông báo, $badge chưa đọc' : 'Thông báo',
      onTap: onTap,
      child: Material(
        color: Colors.white.withValues(alpha: 0.14),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: SizedBox(
            width: 44,
            height: 44,
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.center,
              children: [
                Icon(icon, color: Colors.white, size: 23),
                if (badge > 0)
                  Positioned(
                    right: 4,
                    top: 4,
                    child: Container(
                      constraints: const BoxConstraints(
                        minWidth: 18,
                        minHeight: 18,
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      alignment: Alignment.center,
                      decoration: const BoxDecoration(
                        color: AppColors.danger,
                        borderRadius: BorderRadius.all(Radius.circular(999)),
                      ),
                      child: Text(
                        badge > 9 ? '9+' : '$badge',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AvatarButton extends StatelessWidget {
  const _AvatarButton({required this.initials, required this.onTap});

  final String initials;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      excludeSemantics: true,
      label: 'Mở tài khoản',
      onTap: onTap,
      child: Material(
        color: Colors.white,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: Container(
            width: 44,
            height: 44,
            padding: const EdgeInsets.all(2),
            child: CircleAvatar(
              backgroundColor: AppColors.moss,
              child: Text(
                initials,
                style: const TextStyle(
                  color: AppColors.forest,
                  fontSize: 14,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SearchScanBar extends StatelessWidget {
  const _SearchScanBar({
    required this.controller,
    required this.onChanged,
    required this.onScan,
    this.onClear,
  });

  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final VoidCallback onScan;
  final VoidCallback? onClear;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 52,
      padding: const EdgeInsets.only(left: 14, right: 4),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x16123222),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Row(
        children: [
          const Icon(Icons.search_rounded, color: AppColors.muted, size: 22),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: controller,
              onChanged: onChanged,
              textInputAction: TextInputAction.search,
              style: const TextStyle(
                fontSize: 14.5,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
              decoration: const InputDecoration(
                hintText: 'Tìm lô, mã lô, loại nông sản...',
                hintStyle: TextStyle(
                  color: AppColors.muted,
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                ),
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: EdgeInsets.zero,
                isDense: true,
                filled: false,
              ),
            ),
          ),
          if (onClear != null)
            IconButton(
              tooltip: 'Xóa từ khóa',
              onPressed: onClear,
              icon: const Icon(Icons.close_rounded, size: 20),
            ),
          IconButton(
            tooltip: 'Quét QR',
            onPressed: onScan,
            icon: const Icon(
              Icons.qr_code_scanner_rounded,
              color: AppColors.pine,
              size: 24,
            ),
          ),
        ],
      ),
    );
  }
}

class _UnitInventorySummary {
  const _UnitInventorySummary({
    required this.unit,
    required this.quantity,
    required this.batchCount,
  });

  final String unit;
  final double quantity;
  final int batchCount;
}

class _TodayOverviewCard extends StatelessWidget {
  const _TodayOverviewCard({
    required this.batchCount,
    required this.inventoryDisplay,
    required this.inventoryLabel,
    required this.journalCount,
    required this.warningCount,
    required this.onActiveTap,
    required this.onInventoryTap,
    required this.onJournalTap,
    this.onWarningTap,
  });

  final int batchCount;
  final String inventoryDisplay;
  final String inventoryLabel;
  final int journalCount;
  final int warningCount;
  final VoidCallback onActiveTap;
  final VoidCallback onInventoryTap;
  final VoidCallback onJournalTap;
  final VoidCallback? onWarningTap;

  @override
  Widget build(BuildContext context) {
    return GlassPanel(
      padding: const EdgeInsets.fromLTRB(12, 14, 12, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              'Tổng quan vận hành',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: AppColors.forest,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: _OverviewMetric(
                  icon: Icons.eco_outlined,
                  value: '$batchCount',
                  label: 'Đang theo dõi',
                  color: AppColors.pine,
                  onTap: onActiveTap,
                ),
              ),
              Expanded(
                child: _OverviewMetric(
                  icon: Icons.inventory_2_outlined,
                  value: inventoryDisplay,
                  label: inventoryLabel,
                  color: AppColors.warning,
                  onTap: onInventoryTap,
                ),
              ),
              Expanded(
                child: _OverviewMetric(
                  icon: Icons.assignment_turned_in_outlined,
                  value: '$journalCount',
                  label: 'Nhật ký',
                  color: const Color(0xFF0369A1),
                  onTap: onJournalTap,
                ),
              ),
              Expanded(
                child: _OverviewMetric(
                  icon: Icons.warning_amber_rounded,
                  value: '$warningCount',
                  label: 'Cảnh báo',
                  color: warningCount > 0 ? AppColors.danger : AppColors.muted,
                  onTap: onWarningTap,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _OverviewMetric extends StatelessWidget {
  const _OverviewMetric({
    required this.icon,
    required this.value,
    required this.label,
    required this.color,
    this.onTap,
  });

  final IconData icon;
  final String value;
  final String label;
  final Color color;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: color, size: 20),
            ),
            const SizedBox(height: 8),
            SizedBox(
              height: 24,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  value,
                  maxLines: 1,
                  style: const TextStyle(
                    color: AppColors.ink,
                    fontSize: 18,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 3),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: AppColors.muted,
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                height: 1.2,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickActionData {
  const _QuickActionData({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
}

List<_QuickActionData> _buildQuickActions(
  BuildContext context, {
  required bool includeDiseaseDetection,
  required bool includeTrash,
}) {
  return [
    _QuickActionData(
      icon: Icons.add_box_outlined,
      label: 'Tạo lô',
      onTap: () => Navigator.pushNamed(context, AppRouter.createProduct),
    ),
    _QuickActionData(
      icon: Icons.landscape_outlined,
      label: 'Vùng trồng',
      onTap: () => Navigator.pushNamed(context, '${AppRouter.management}?tab=1'),
    ),
    _QuickActionData(
      icon: Icons.science_outlined,
      label: 'Kiểm nghiệm',
      onTap: () => Navigator.pushNamed(context, '${AppRouter.management}?tab=0'),
    ),
    _QuickActionData(
      icon: Icons.workspace_premium_outlined,
      label: 'Chứng nhận',
      onTap: () => Navigator.pushNamed(context, '${AppRouter.management}?tab=2'),
    ),
    _QuickActionData(
      icon: Icons.videocam_outlined,
      label: 'Camera',
      onTap: () => Navigator.pushNamed(context, AppRouter.cameras),
    ),
    if (includeDiseaseDetection)
      _QuickActionData(
        icon: Icons.health_and_safety_outlined,
        label: 'Bệnh cây',
        onTap: () => Navigator.pushNamed(context, AppRouter.diseaseDetection),
      ),
    if (includeTrash)
      _QuickActionData(
        icon: Icons.delete_outline_rounded,
        label: 'Thùng rác',
        onTap: () => Navigator.pushNamed(context, AppRouter.productTrash),
      ),
    _QuickActionData(
      icon: Icons.phone_android_rounded,
      label: 'Phát camera',
      onTap: () => Navigator.pushNamed(context, AppRouter.phoneCamera),
    ),
  ];
}

class _QuickActionsGrid extends StatelessWidget {
  const _QuickActionsGrid({required this.actions});

  final List<_QuickActionData> actions;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth >= 600 ? 4 : 4;
        const gap = 8.0;
        final itemWidth = (constraints.maxWidth - gap * (columns - 1)) / columns;

        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: actions
              .map(
                (action) => SizedBox(
                  width: itemWidth,
                  child: Material(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(14),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(14),
                      onTap: action.onTap,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 12,
                        ),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              width: 38,
                              height: 38,
                              decoration: BoxDecoration(
                                color: AppColors.moss,
                                borderRadius: BorderRadius.circular(11),
                              ),
                              child: Icon(
                                action.icon,
                                color: AppColors.pine,
                                size: 21,
                              ),
                            ),
                            const SizedBox(height: 7),
                            FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(
                                action.label,
                                maxLines: 1,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  color: AppColors.ink,
                                  fontWeight: FontWeight.w700,
                                  fontSize: 11.5,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              )
              .toList(),
        );
      },
    );
  }
}

class _ProductImageFallback extends StatelessWidget {
  const _ProductImageFallback({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.moss,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.eco_rounded, color: AppColors.pine, size: 26),
          const SizedBox(height: 4),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.forest,
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

String _formatQuantity(double value) => formatQuantity(value);

String _formatShortDate(DateTime date) {
  final day = date.day.toString().padLeft(2, '0');
  final month = date.month.toString().padLeft(2, '0');
  return '$day/$month/${date.year}';
}

String _formatCompactQuantity(double value, String unit) {
  final formatted = formatQuantity(value);
  final parts = formatted.split('.');
  final intPart = parts.first.replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => '.',
  );
  final display = parts.length > 1 ? '$intPart,${parts[1]}' : intPart;
  return '$display $unit';
}

String _displayBatchCode(String value) {
  final trimmed = value.trim();
  if (trimmed.length <= 16) return trimmed;
  return '${trimmed.substring(0, 14)}...';
}

class _ProductThumb extends StatelessWidget {
  const _ProductThumb({
    required this.imageUrl,
    required this.label,
    this.width = 76,
    this.height = 76,
  });

  final String imageUrl;
  final String label;
  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    final decodeWidth = (width * MediaQuery.devicePixelRatioOf(context))
        .round()
        .clamp(120, 320);
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: width,
        height: height,
        child: imageUrl.isEmpty
            ? _ProductImageFallback(label: label)
            : ColoredBox(
                color: AppColors.moss,
                child: Image.network(
                  imageUrl,
                  fit: BoxFit.cover,
                  cacheWidth: decodeWidth,
                  loadingBuilder: (_, child, progress) {
                    if (progress == null) return child;
                    return const Center(
                      child: Icon(
                        Icons.eco_outlined,
                        color: AppColors.pine,
                        size: 24,
                      ),
                    );
                  },
                  errorBuilder: (_, _, _) =>
                      _ProductImageFallback(label: label),
                ),
              ),
      ),
    );
  }
}

class _CompactStatusPill extends StatelessWidget {
  const _CompactStatusPill({required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, label) = switch (status) {
      'completed' => (
        const Color(0xFFDCFCE7),
        const Color(0xFF166534),
        'Hoàn tất',
      ),
      'draft' => (AppColors.warningBg, AppColors.warning, 'Bản nháp'),
      'recalled' => (AppColors.dangerBg, AppColors.danger, 'Thu hồi'),
      _ => (AppColors.moss, AppColors.pine, 'Đang theo dõi'),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
          ),
          const SizedBox(width: 5),
          Text(
            label,
            style: TextStyle(
              color: fg,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }
}

class _ProductMetaLine extends StatelessWidget {
  const _ProductMetaLine({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, size: 14, color: AppColors.muted),
        const SizedBox(width: 4),
        Expanded(
          child: Text(
            text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              color: AppColors.muted,
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}

class _TinyIconButton extends StatelessWidget {
  const _TinyIconButton({
    required this.icon,
    required this.onTap,
    required this.tooltip,
  });

  final IconData icon;
  final VoidCallback onTap;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 6),
      child: Tooltip(
        message: tooltip,
        child: Material(
          color: AppColors.surfaceSubtle,
          borderRadius: BorderRadius.circular(10),
          child: InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: onTap,
            child: SizedBox(
              width: 44,
              height: 44,
              child: Icon(icon, color: AppColors.pine, size: 21),
            ),
          ),
        ),
      ),
    );
  }
}

class _BatchSheetAction extends StatelessWidget {
  const _BatchSheetAction({
    required this.icon,
    required this.label,
    required this.onTap,
    this.color = AppColors.pine,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(icon, color: color, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    color: color == AppColors.danger ? color : AppColors.ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: color),
            ],
          ),
        ),
      ),
    );
  }
}

class _WorkflowSheet extends StatefulWidget {
  const _WorkflowSheet({
    required this.batch,
    required this.allBatches,
    required this.isPrivileged,
    required this.onSplit,
    required this.onMerge,
    required this.onStatusChange,
  });

  final Batch batch;
  final List<Batch> allBatches;
  final bool isPrivileged;
  final Future<void> Function(double quantity, String childName, String note)
  onSplit;
  final Future<void> Function(
    Batch targetBatch,
    double? targetSourceQuantity,
    String targetName,
    String note,
  )
  onMerge;
  final Future<void> Function(String status, String reason, String note)
  onStatusChange;

  @override
  State<_WorkflowSheet> createState() => _WorkflowSheetState();
}

class _WorkflowSheetState extends State<_WorkflowSheet> {
  String _mode = 'split';
  bool _submitting = false;
  String? _formError;
  Batch? _mergeTarget;
  late String _targetStatus;
  final _splitQuantity = TextEditingController();
  final _childName = TextEditingController();
  final _splitNote = TextEditingController();
  final _mergeName = TextEditingController();
  final _mergeTargetSourceQuantity = TextEditingController();
  final _mergeNote = TextEditingController();
  final _statusReason = TextEditingController();
  final _statusNote = TextEditingController();

  List<Batch> get _mergeCandidates => widget.allBatches
      .where(
        (item) =>
            item.id != widget.batch.id &&
            item.status == 'active' &&
            item.currentQuantity > 0 &&
            item.unit.trim().toLowerCase() ==
                widget.batch.unit.trim().toLowerCase(),
      )
      .toList();

  @override
  void initState() {
    super.initState();
    final candidates = _mergeCandidates;
    _mergeTarget = candidates.isEmpty ? null : candidates.first;
    if (_mergeTarget != null) {
      _mergeTargetSourceQuantity.text = formatQuantity(
        _mergeTarget!.currentQuantity,
      );
    }
    final options = _nextStatusOptions();
    _targetStatus = options.isEmpty ? widget.batch.status : options.first;
    if (widget.batch.status != 'active' || widget.batch.currentQuantity <= 0) {
      _mode = 'status';
    }
  }

  @override
  void dispose() {
    _splitQuantity.dispose();
    _childName.dispose();
    _splitNote.dispose();
    _mergeName.dispose();
    _mergeTargetSourceQuantity.dispose();
    _mergeNote.dispose();
    _statusReason.dispose();
    _statusNote.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _submitting = true;
      _formError = null;
    });
    try {
      if (_mode == 'split') {
        final quantity = _parseRequired(_splitQuantity.text, 'Số lượng tách');
        _ensureAtMost(
          quantity,
          widget.batch.currentQuantity,
          'Số lượng tách không được lớn hơn tồn hiện tại',
        );
        await widget.onSplit(quantity, _childName.text, _splitNote.text);
      } else if (_mode == 'merge') {
        final target = _mergeTarget;
        if (target == null) throw Exception('Vui lòng chọn lô để gộp');
        final targetSourceQuantity =
            _parseOptional(_mergeTargetSourceQuantity.text) ??
            target.currentQuantity;
        _ensureAtMost(
          targetSourceQuantity,
          target.currentQuantity,
          'Lượng lấy từ lô gộp cùng không được lớn hơn tồn của lô đó',
        );
        await widget.onMerge(
          target,
          targetSourceQuantity,
          _mergeName.text,
          _mergeNote.text,
        );
      } else {
        final reason = _statusReason.text.trim();
        if (reason.isEmpty) {
          throw Exception('Vui lòng nhập lý do chuyển trạng thái');
        }
        if (_targetStatus == 'recalled' && reason.length < 5) {
          throw Exception(
            'Vui lòng nhập lý do thu hồi rõ ràng (tối thiểu 5 ký tự)',
          );
        }
        await widget.onStatusChange(
          _targetStatus,
          reason,
          _statusNote.text,
        );
      }
    } catch (error) {
      if (mounted) {
        setState(() => _formError = _friendlyError(error));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  double _parseRequired(String raw, String label) {
    final value = double.tryParse(raw.trim().replaceAll(',', '.'));
    if (value == null || value <= 0) {
      throw Exception('$label phải lớn hơn 0');
    }
    return value;
  }

  double? _parseOptional(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final value = double.tryParse(trimmed.replaceAll(',', '.'));
    if (value == null || value <= 0) {
      throw Exception('Số lượng phải lớn hơn 0');
    }
    return value;
  }

  void _ensureAtMost(double value, double max, String message) {
    if (value - max > 0.000001) {
      throw Exception(
        '$message. Tối đa: ${formatQuantity(max)} ${widget.batch.unit}',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final viewInsets = MediaQuery.viewInsetsOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: viewInsets.bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.inputBorder,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      widget.batch.productName,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Đóng',
                    onPressed: _submitting ? null : () => Navigator.pop(context),
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'Tồn hiện tại: ${formatQuantity(widget.batch.currentQuantity)} ${widget.batch.unit}',
                style: const TextStyle(
                  color: AppColors.muted,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(
                      value: 'split',
                      icon: Icon(Icons.call_split_rounded, size: 18),
                      label: Text('Tách'),
                    ),
                    ButtonSegment(
                      value: 'merge',
                      icon: Icon(Icons.merge_type_rounded, size: 18),
                      label: Text('Gộp'),
                    ),
                    ButtonSegment(
                      value: 'status',
                      icon: Icon(Icons.flag_circle_outlined, size: 18),
                      label: Text('Trạng thái'),
                    ),
                  ],
                  selected: {_mode},
                  onSelectionChanged: (value) => setState(() {
                    _mode = value.first;
                    _formError = null;
                  }),
                ),
              ),
              if (_formError != null) ...[
                const SizedBox(height: 12),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppColors.dangerBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: AppColors.danger.withValues(alpha: 0.3),
                    ),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(
                        Icons.error_outline_rounded,
                        color: AppColors.danger,
                        size: 18,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _formError!,
                          style: const TextStyle(
                            color: AppColors.danger,
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 14),
              if (_mode == 'split') _buildSplitForm(),
              if (_mode == 'merge') _buildMergeForm(),
              if (_mode == 'status') _buildStatusForm(),
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  style: _mode == 'status' && _targetStatus == 'recalled'
                      ? FilledButton.styleFrom(backgroundColor: AppColors.danger)
                      : null,
                  onPressed: (_submitting || !_canSubmitCurrentMode)
                      ? null
                      : _submit,
                  icon: _submitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.check_rounded),
                  label: Text(_submitting ? 'Đang xử lý...' : 'Xác nhận'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  bool get _canSubmitCurrentMode {
    if (_mode == 'split') {
      return widget.batch.status == 'active' &&
          widget.batch.currentQuantity > 0;
    }
    if (_mode == 'merge') {
      return widget.batch.status == 'active' &&
          widget.batch.currentQuantity > 0 &&
          _mergeCandidates.isNotEmpty;
    }
    return _nextStatusOptions().isNotEmpty;
  }

  Widget _buildSplitForm() {
    if (widget.batch.status == 'draft') {
      return const Text(
        'Lô đang ở trạng thái bản nháp. Hãy kích hoạt lô trước khi tách.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    if (widget.batch.status == 'completed' ||
        widget.batch.status == 'recalled') {
      return const Text(
        'Không thể tách lô đã hoàn tất hoặc đã thu hồi.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    if (widget.batch.currentQuantity <= 0) {
      return const Text(
        'Lô đã hết tồn kho nên không thể tách thêm.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    return Column(
      children: [
        _NumberField(
          controller: _splitQuantity,
          label: 'Số lượng tách (${widget.batch.unit}) *',
          hint: 'Ví dụ: 25',
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _childName,
          decoration: const InputDecoration(
            labelText: 'Tên lô con (tùy chọn)',
            hintText: 'Để trống để hệ thống tự đặt tên',
            prefixIcon: Icon(Icons.inventory_2_outlined),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _splitNote,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(
            labelText: 'Ghi chú',
            prefixIcon: Icon(Icons.notes_rounded),
          ),
        ),
      ],
    );
  }

  Widget _buildMergeForm() {
    if (widget.batch.status == 'draft') {
      return const Text(
        'Lô đang ở trạng thái bản nháp. Hãy kích hoạt lô trước khi gộp.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    if (widget.batch.status == 'completed' ||
        widget.batch.status == 'recalled') {
      return const Text(
        'Không thể gộp lô đã hoàn tất hoặc đã thu hồi.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    if (widget.batch.currentQuantity <= 0) {
      return const Text(
        'Lô đã hết tồn kho nên không thể gộp.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }
    final candidates = _mergeCandidates;
    if (candidates.isEmpty) {
      return Text(
        'Chưa có lô khác đang hoạt động cùng đơn vị (${widget.batch.unit}) để gộp.',
        style: const TextStyle(
          color: AppColors.muted,
          fontWeight: FontWeight.w600,
        ),
      );
    }
    return Column(
      children: [
        DropdownButtonFormField<Batch>(
          initialValue: _mergeTarget,
          isExpanded: true,
          items: candidates
              .map(
                (item) => DropdownMenuItem(
                  value: item,
                  child: Text(
                    '${item.productName} - ${formatQuantity(item.currentQuantity)} ${item.unit}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              )
              .toList(),
          onChanged: (value) => setState(() {
            _mergeTarget = value;
            _mergeTargetSourceQuantity.text = value == null
                ? ''
                : formatQuantity(value.currentQuantity);
          }),
          decoration: const InputDecoration(
            labelText: 'Lô sẽ gộp vào lô hiện tại',
            prefixIcon: Icon(Icons.inventory_rounded),
          ),
        ),
        const SizedBox(height: 12),
        _NumberField(
          controller: _mergeTargetSourceQuantity,
          label: 'Số lượng lấy từ lô này (${widget.batch.unit})',
          hint: 'Để trống để gộp toàn bộ tồn',
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _mergeName,
          decoration: const InputDecoration(
            labelText: 'Tên lô sau gộp (tùy chọn)',
            hintText: 'Để trống để giữ tên hiện tại',
            prefixIcon: Icon(Icons.label_outline_rounded),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _mergeNote,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(
            labelText: 'Ghi chú',
            prefixIcon: Icon(Icons.notes_rounded),
          ),
        ),
      ],
    );
  }

  Widget _buildStatusForm() {
    final options = _nextStatusOptions();
    if (options.isEmpty) {
      return const Text(
        'Lô đã ở trạng thái cuối nên không thể chuyển trạng thái thêm.',
        style: TextStyle(color: AppColors.muted, fontWeight: FontWeight.w600),
      );
    }

    if (!options.contains(_targetStatus)) _targetStatus = options.first;

    return Column(
      children: [
        DropdownButtonFormField<String>(
          key: ValueKey(_targetStatus),
          initialValue: _targetStatus,
          isExpanded: true,
          items: options
              .map(
                (status) => DropdownMenuItem(
                  value: status,
                  child: Text(productStatusLabel(status)),
                ),
              )
              .toList(),
          onChanged: (value) =>
              setState(() => _targetStatus = value ?? _targetStatus),
          decoration: const InputDecoration(
            labelText: 'Trạng thái mới',
            prefixIcon: Icon(Icons.flag_circle_outlined),
          ),
        ),
        if (_targetStatus == 'recalled') ...[
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: AppColors.dangerBg,
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Text(
              'Lưu ý: Thu hồi lô là thao tác không thể hoàn tác. Lô sẽ hiển thị cảnh báo đỏ trên trang truy xuất QR công khai.',
              style: TextStyle(
                color: AppColors.danger,
                fontSize: 12.5,
                fontWeight: FontWeight.w700,
                height: 1.35,
              ),
            ),
          ),
        ],
        const SizedBox(height: 12),
        TextField(
          controller: _statusReason,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(
            labelText: 'Lý do chuyển trạng thái *',
            prefixIcon: Icon(Icons.fact_check_outlined),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _statusNote,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(
            labelText: 'Ghi chú thêm',
            prefixIcon: Icon(Icons.notes_rounded),
          ),
        ),
      ],
    );
  }

  List<String> _nextStatusOptions() {
    switch (widget.batch.status) {
      case 'draft':
        return const ['active', 'recalled'];
      case 'active':
        return const ['completed', 'recalled'];
      case 'completed':
        return widget.isPrivileged
            ? const ['active', 'recalled']
            : const ['recalled'];
      default:
        return const [];
    }
  }
}

class _NumberField extends StatelessWidget {
  const _NumberField({
    required this.controller,
    required this.label,
    this.hint,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        prefixIcon: const Icon(Icons.scale_outlined),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  const _ErrorState({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: GlassPanel(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const GlassIconCapsule(
                icon: Icons.cloud_off_rounded,
                size: 56,
                color: AppColors.danger,
              ),
              const SizedBox(height: 14),
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(height: 1.5),
              ),
              const SizedBox(height: 16),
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
