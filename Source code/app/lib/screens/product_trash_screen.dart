import 'package:app/core/theme.dart';
import 'package:app/models/product.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class ProductTrashScreen extends ConsumerStatefulWidget {
  const ProductTrashScreen({super.key});

  @override
  ConsumerState<ProductTrashScreen> createState() => _ProductTrashScreenState();
}

class _ProductTrashScreenState extends ConsumerState<ProductTrashScreen> {
  bool _loading = true;
  String? _error;
  List<Product> _products = [];
  final Set<String> _busyIds = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      setState(() {
        _loading = true;
        _error = null;
      });
      final products = await ref.read(batchServiceProvider).getTrashProducts();
      if (mounted) setState(() => _products = products);
    } catch (error) {
      if (mounted) setState(() => _error = _friendlyError(error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _restore(Product product) async {
    if (_busyIds.contains(product.id)) return;
    setState(() => _busyIds.add(product.id));
    try {
      await ref.read(batchServiceProvider).restoreProduct(product.id);
      ref.invalidate(batchListProvider);
      if (!mounted) return;
      setState(() {
        _products = _products.where((item) => item.id != product.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Đã khôi phục "${product.name}".')),
      );
    } catch (error) {
      if (mounted) setState(() => _error = _friendlyError(error));
    } finally {
      if (mounted) setState(() => _busyIds.remove(product.id));
    }
  }

  Future<void> _permanentDelete(Product product) async {
    if (_busyIds.contains(product.id)) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Xóa vĩnh viễn?'),
        content: Text(
          'Chỉ lô chưa có nhật ký, tồn kho, kiểm nghiệm hoặc dữ liệu chuỗi cung ứng mới có thể xóa vĩnh viễn. Bạn muốn xóa "${product.name}"?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Xóa vĩnh viễn'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _busyIds.add(product.id));
    try {
      await ref.read(batchServiceProvider).permanentDeleteProduct(product.id);
      ref.invalidate(batchListProvider);
      if (!mounted) return;
      setState(() {
        _products = _products.where((item) => item.id != product.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Đã xóa vĩnh viễn "${product.name}".')),
      );
    } catch (error) {
      if (mounted) setState(() => _error = _friendlyError(error));
    } finally {
      if (mounted) setState(() => _busyIds.remove(product.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authStateProvider);
    final role = (auth?['user']?['role'] ?? auth?['role'] ?? '')
        .toString()
        .toLowerCase();
    final canPermanentDelete = role == 'admin';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Thùng rác lô nông sản'),
        actions: [
          IconButton(
            tooltip: 'Tải lại',
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      body: GlassPageBackground(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
                  children: [
                    GlassPanel(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      child: Row(
                        children: [
                          const GlassIconCapsule(
                            icon: Icons.delete_outline_rounded,
                            color: AppColors.danger,
                            size: 40,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${_products.length} lô đã lưu trữ',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 15,
                                    color: AppColors.ink,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  canPermanentDelete
                                      ? 'Có thể khôi phục hoặc xóa vĩnh viễn nếu lô chưa phát sinh dữ liệu liên quan.'
                                      : 'Các lô đã lưu trữ có thể được khôi phục lại về danh sách hoạt động.',
                                  style: const TextStyle(
                                    color: AppColors.muted,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.dangerBg,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: AppColors.danger.withValues(alpha: 0.25),
                          ),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.error_outline_rounded,
                              color: AppColors.danger,
                              size: 20,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                _error!,
                                style: const TextStyle(
                                  color: AppColors.danger,
                                  fontSize: 13.5,
                                ),
                              ),
                            ),
                            IconButton(
                              visualDensity: VisualDensity.compact,
                              onPressed: () => setState(() => _error = null),
                              icon: const Icon(
                                Icons.close_rounded,
                                color: AppColors.danger,
                                size: 18,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    if (_products.isEmpty)
                      GlassPanel(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 32,
                        ),
                        child: Column(
                          children: [
                            const GlassIconCapsule(
                              icon: Icons.delete_sweep_outlined,
                              color: AppColors.muted,
                              size: 56,
                            ),
                            const SizedBox(height: 12),
                            Text(
                              'Thùng rác đang trống',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Các lô nông sản bị xóa mềm sẽ xuất hiện tại đây để bạn khôi phục khi cần.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: AppColors.muted,
                                fontSize: 13.5,
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      ..._products.map(
                        (product) => Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: _TrashProductCard(
                            product: product,
                            busy: _busyIds.contains(product.id),
                            canPermanentDelete: canPermanentDelete,
                            onRestore: () => _restore(product),
                            onPermanentDelete: () => _permanentDelete(product),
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

class _TrashProductCard extends StatelessWidget {
  const _TrashProductCard({
    required this.product,
    required this.busy,
    required this.canPermanentDelete,
    required this.onRestore,
    required this.onPermanentDelete,
  });

  final Product product;
  final bool busy;
  final bool canPermanentDelete;
  final VoidCallback onRestore;
  final VoidCallback onPermanentDelete;

  @override
  Widget build(BuildContext context) {
    final deletedBy = product.deletedBy;
    final deletedByName = deletedBy == null
        ? ''
        : '${deletedBy['first_name'] ?? ''} ${deletedBy['last_name'] ?? ''}'
            .trim();

    return GlassPanel(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const GlassIconCapsule(
                icon: Icons.inventory_2_outlined,
                color: AppColors.ink,
                size: 44,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      product.name,
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15.5,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${product.category} • ${product.origin}',
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.muted,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Lưu trữ: ${_date(product.deletedAt)}${deletedByName.isEmpty ? '' : ' bởi $deletedByName'}',
                      style: const TextStyle(
                        color: AppColors.muted,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: busy ? null : onRestore,
                  icon: const Icon(Icons.restore_rounded),
                  label: Text(busy ? 'Đang xử lý...' : 'Khôi phục'),
                ),
              ),
              if (canPermanentDelete) ...[
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.danger,
                      side: const BorderSide(color: AppColors.danger),
                    ),
                    onPressed: busy ? null : onPermanentDelete,
                    icon: const Icon(Icons.delete_forever_outlined),
                    label: const Text('Xóa hẳn'),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

String _friendlyError(Object error) {
  final message = error.toString();
  if (message.startsWith('Exception: ')) {
    return message.substring('Exception: '.length);
  }
  if (message.startsWith('DioException')) {
    return 'Không thể xử lý yêu cầu. Vui lòng kiểm tra lại dữ liệu.';
  }
  return message;
}

String _date(DateTime? date) {
  if (date == null) return 'Chưa rõ';
  return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
}
