import 'dart:convert';
import 'dart:typed_data';

import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

class CreateProductScreen extends ConsumerStatefulWidget {
  const CreateProductScreen({super.key});

  @override
  ConsumerState<CreateProductScreen> createState() =>
      _CreateProductScreenState();
}

class _CreateProductScreenState extends ConsumerState<CreateProductScreen> {
  static const _categories = [
    'Xoài',
    'Lúa',
    'Rau thủy canh',
    'Cà chua',
    'Ớt chuông',
    'Sầu riêng',
    'Thanh long',
    'Cà phê',
    'Hồ tiêu',
  ];
  static const _units = ['kg', 'tấn', 'thùng', 'bao', 'bó', 'con'];

  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _origin = TextEditingController();
  final _cultivationTime = TextEditingController();
  final _description = TextEditingController();
  final _quantity = TextEditingController();
  final _picker = ImagePicker();
  final Map<String, Uint8List> _imageBytesCache = {};

  String _category = _categories.first;
  String _type = 'Plant';
  String _unit = _units.first;
  String? _farmingArea;
  String? _initialFarmingArea;
  String _initialOrigin = '';
  bool _loadingAreas = true;
  bool _saving = false;
  String? _error;
  List<Map<String, dynamic>> _areas = [];
  List<XFile> _images = [];

  @override
  void initState() {
    super.initState();
    _loadAreas();
  }

  @override
  void dispose() {
    _name.dispose();
    _origin.dispose();
    _cultivationTime.dispose();
    _description.dispose();
    _quantity.dispose();
    super.dispose();
  }

  Future<void> _loadAreas() async {
    try {
      final auth = ref.read(authStateProvider);
      final role = (auth?['user']?['role'] ?? auth?['role'] ?? '')
          .toString()
          .toLowerCase();
      final fetchAll = role == 'admin' || role == 'manager';
      final loaded = await ref
          .read(managementServiceProvider)
          .getFarmingAreas(all: fetchAll);
      final activeAreas = loaded
          .where((area) => (area['status'] ?? 'active').toString() != 'inactive')
          .toList();
      final areas = activeAreas.isNotEmpty ? activeAreas : loaded;
      if (!mounted) return;
      setState(() {
        _areas = areas;
        if (_farmingArea == null && areas.isNotEmpty) {
          final firstId = _areaId(areas.first);
          _farmingArea = firstId;
          _initialFarmingArea = firstId;
          if (_origin.text.trim().isEmpty) {
            final address = _areaAddress(firstId);
            if (address != null && address.isNotEmpty) {
              _origin.text = address;
              _initialOrigin = address.trim();
            }
          }
        }
        _loadingAreas = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingAreas = false);
    }
  }

  Future<void> _cacheBytes(List<XFile> files) async {
    for (final file in files) {
      if (_imageBytesCache.containsKey(file.path)) continue;
      try {
        _imageBytesCache[file.path] = await file.readAsBytes();
      } catch (_) {}
    }
  }

  Future<void> _pickImages() async {
    try {
      final picked = await _picker.pickMultiImage(imageQuality: 82);
      if (picked.isEmpty || !mounted) return;
      final remaining = 5 - _images.length;
      final toAdd = picked.take(remaining).toList();
      await _cacheBytes(toAdd);
      if (!mounted) return;
      setState(() => _images = [..._images, ...toAdd]);
    } catch (error) {
      if (mounted) setState(() => _error = 'Không thể chọn ảnh: $error');
    }
  }

  Future<void> _pickFromCamera() async {
    try {
      final file = await _picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 82,
      );
      if (file == null || !mounted || _images.length >= 5) return;
      await _cacheBytes([file]);
      if (!mounted) return;
      setState(() => _images = [..._images, file]);
    } catch (error) {
      if (mounted) setState(() => _error = 'Không thể mở máy ảnh: $error');
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) return;
    if (_farmingArea == null || _farmingArea!.isEmpty) {
      setState(() => _error = 'Vui lòng chọn vùng trồng.');
      return;
    }
    final quantity = double.parse(_quantity.text.trim().replaceAll(',', '.'));

    try {
      setState(() {
        _saving = true;
        _error = null;
      });
      final batch = await ref.read(batchServiceProvider).createProduct(
            name: _name.text,
            category: _category,
            type: _type,
            description: _description.text,
            origin: _origin.text,
            cultivationTime: _cultivationTime.text,
            initialQuantity: quantity,
            unit: _unit,
            farmingArea: _farmingArea,
            images: _images,
          );
      ref.invalidate(batchListProvider);
      if (!mounted) return;
      setState(() => _saving = false);
      await _showCreatedSheet(batch);
    } catch (error) {
      if (mounted) {
        setState(
          () => _error = error.toString().replaceFirst('Exception: ', ''),
        );
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _showCreatedSheet(Batch batch) async {
    await showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (context) => _CreatedProductSheet(batch: batch),
    );
    if (!mounted) return;
    Navigator.pushReplacementNamed(
      context,
      '${AppRouter.timeline}?batchId=${batch.batchId}',
    );
  }

  bool get _hasUnsavedChanges =>
      _name.text.trim().isNotEmpty ||
      _cultivationTime.text.trim().isNotEmpty ||
      _description.text.trim().isNotEmpty ||
      _quantity.text.trim().isNotEmpty ||
      _origin.text.trim() != _initialOrigin ||
      _category != _categories.first ||
      _type != 'Plant' ||
      _unit != _units.first ||
      (_farmingArea ?? '') != (_initialFarmingArea ?? '') ||
      _images.isNotEmpty;

  Future<bool> _confirmDiscard() async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Hủy tạo lô mới?'),
        content: const Text(
          'Thông tin bạn đang nhập sẽ bị mất nếu rời khỏi màn hình này.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Ở lại'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Rời đi'),
          ),
        ],
      ),
    );
    return leave == true;
  }

  @override
  Widget build(BuildContext context) {
    final resolvedAreaId =
        _areas.any((a) => _areaId(a) == _farmingArea) ? _farmingArea : null;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _saving) return;
        if (!_hasUnsavedChanges || await _confirmDiscard()) {
          if (context.mounted && Navigator.of(context).canPop()) {
            Navigator.of(context).pop();
          }
        }
      },
      child: Scaffold(
      appBar: AppBar(title: const Text('Tạo lô nông sản mới')),
      body: GlassPageBackground(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
            children: [
              GlassPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Thông tin cơ bản',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _name,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Tên lô / sản phẩm *',
                        hintText: 'VD: Xoài Cát Hòa Lộc - Đợt 1',
                        prefixIcon: Icon(Icons.inventory_2_outlined),
                      ),
                      validator: _required,
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _category,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Danh mục',
                            ),
                            items: _categories
                                .map(
                                  (item) => DropdownMenuItem(
                                    value: item,
                                    child: Text(
                                      item,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                )
                                .toList(),
                            onChanged: (value) =>
                                setState(() => _category = value ?? _category),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _type,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Loại',
                            ),
                            items: const [
                              DropdownMenuItem(
                                value: 'Plant',
                                child: Text('Cây trồng'),
                              ),
                              DropdownMenuItem(
                                value: 'Animal',
                                child: Text('Vật nuôi'),
                              ),
                            ],
                            onChanged: (value) =>
                                setState(() => _type = value ?? 'Plant'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      key: ValueKey(resolvedAreaId),
                      initialValue: resolvedAreaId,
                      isExpanded: true,
                      decoration: InputDecoration(
                        labelText: _loadingAreas
                            ? 'Đang tải vùng trồng...'
                            : 'Vùng trồng *',
                        prefixIcon: const Icon(Icons.landscape_outlined),
                      ),
                      items: _areas
                          .map(
                            (area) => DropdownMenuItem<String>(
                              value: _areaId(area),
                              child: Text(
                                (area['name'] ?? 'Vùng trồng').toString(),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: _loadingAreas
                          ? null
                          : (value) => setState(() {
                                _farmingArea = value;
                                final address = _areaAddress(value);
                                if (address != null && address.isNotEmpty) {
                                  _origin.text = address;
                                }
                              }),
                    ),
                    if (!_loadingAreas && _areas.isEmpty) ...[
                      const SizedBox(height: 10),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.warningBg,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: AppColors.warning.withValues(alpha: 0.35),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Tài khoản của bạn chưa có vùng trồng nào. Hãy tạo ít nhất một vùng trồng trước khi tạo lô mới.',
                              style: TextStyle(
                                color: AppColors.warning,
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                height: 1.35,
                              ),
                            ),
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: () async {
                                await Navigator.pushNamed(
                                  context,
                                  '${AppRouter.management}?tab=1',
                                );
                                if (mounted) {
                                  setState(() => _loadingAreas = true);
                                  await _loadAreas();
                                }
                              },
                              icon: const Icon(
                                Icons.add_location_alt_outlined,
                                size: 18,
                              ),
                              label: const Text('Tạo vùng trồng ngay'),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _origin,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Xuất xứ / Địa chỉ',
                        hintText: 'Tự điền theo vùng trồng đã chọn',
                        prefixIcon: Icon(Icons.place_outlined),
                      ),
                      validator: (value) {
                        if (_farmingArea != null) return null;
                        return _required(value);
                      },
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _cultivationTime,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Mùa vụ / thời gian canh tác',
                        hintText: 'VD: Vụ hè thu 2026',
                        prefixIcon: Icon(Icons.calendar_month_outlined),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          flex: 2,
                          child: TextFormField(
                            controller: _quantity,
                            keyboardType: const TextInputType.numberWithOptions(
                              decimal: true,
                            ),
                            textInputAction: TextInputAction.next,
                            decoration: const InputDecoration(
                              labelText: 'Số lượng ban đầu *',
                              hintText: 'VD: 500',
                              prefixIcon: Icon(Icons.scale_outlined),
                            ),
                            validator: _quantityValidator,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: _unit,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Đơn vị',
                            ),
                            items: _units
                                .map(
                                  (unit) => DropdownMenuItem(
                                    value: unit,
                                    child: Text(unit),
                                  ),
                                )
                                .toList(),
                            onChanged: (value) =>
                                setState(() => _unit = value ?? _unit),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _description,
                      minLines: 3,
                      maxLines: 5,
                      decoration: const InputDecoration(
                        labelText: 'Mô tả lô nông sản *',
                        hintText: 'Giống, đặc điểm, tiêu chuẩn canh tác...',
                        alignLabelWithHint: true,
                      ),
                      validator: _required,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              GlassPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Ảnh lô nông sản (${_images.length}/5)',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _images.length >= 5
                                ? null
                                : _pickFromCamera,
                            icon: const Icon(Icons.camera_alt_outlined, size: 19),
                            label: const Text('Chụp ảnh'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _images.length >= 5 ? null : _pickImages,
                            icon: const Icon(
                              Icons.add_photo_alternate_outlined,
                              size: 19,
                            ),
                            label: const Text('Thư viện'),
                          ),
                        ),
                      ],
                    ),
                    if (_images.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      SizedBox(
                        height: 92,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: _images.length,
                          separatorBuilder: (_, _) => const SizedBox(width: 8),
                          itemBuilder: (context, index) {
                            final file = _images[index];
                            final bytes = _imageBytesCache[file.path];
                            return Stack(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(12),
                                  child: bytes != null
                                      ? Image.memory(
                                          bytes,
                                          width: 92,
                                          height: 92,
                                          fit: BoxFit.cover,
                                        )
                                      : Container(
                                          width: 92,
                                          height: 92,
                                          color: AppColors.surfaceSubtle,
                                          child: const Icon(
                                            Icons.image_outlined,
                                            color: AppColors.muted,
                                          ),
                                        ),
                                ),
                                Positioned(
                                  top: 4,
                                  right: 4,
                                  child: Material(
                                    color: Colors.black.withValues(alpha: 0.65),
                                    shape: const CircleBorder(),
                                    child: InkWell(
                                      customBorder: const CircleBorder(),
                                      onTap: () => setState(() {
                                        _images = [..._images]..removeAt(index);
                                      }),
                                      child: const Padding(
                                        padding: EdgeInsets.all(4),
                                        child: Icon(
                                          Icons.close_rounded,
                                          size: 15,
                                          color: Colors.white,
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
                    ],
                  ],
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.dangerBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFFCA5A5)),
                  ),
                  child: Text(
                    _error!,
                    style: const TextStyle(
                      color: AppColors.danger,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: FilledButton.icon(
                  onPressed: _saving ? null : _save,
                  icon: _saving
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.add_rounded),
                  label: Text(_saving ? 'Đang tạo...' : 'Tạo lô mới'),
                ),
              ),
            ],
          ),
        ),
      ),
    ),
    );
  }

  String? _required(String? value) =>
      value == null || value.trim().isEmpty ? 'Vui lòng nhập thông tin' : null;

  String? _quantityValidator(String? value) {
    final parsed = double.tryParse((value ?? '').trim().replaceAll(',', '.'));
    if (parsed == null || parsed <= 0) return 'Số lượng phải lớn hơn 0';
    return null;
  }

  String? _areaAddress(String? areaId) {
    if (areaId == null || areaId.isEmpty) return null;
    for (final area in _areas) {
      if (_areaId(area) == areaId) {
        return area['address']?.toString();
      }
    }
    return null;
  }

  String _areaId(Map<String, dynamic> area) =>
      (area['_id'] ?? area['id'] ?? '').toString();
}

class _CreatedProductSheet extends StatelessWidget {
  const _CreatedProductSheet({required this.batch});

  final Batch batch;

  @override
  Widget build(BuildContext context) {
    final code = batch.batchCode.isEmpty ? batch.batchId : batch.batchCode;
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: AppColors.inputBorder,
                borderRadius: BorderRadius.circular(999),
              ),
            ),
            const SizedBox(height: 16),
            const GlassIconCapsule(
              icon: Icons.check_circle_outline_rounded,
              color: AppColors.pine,
              size: 54,
            ),
            const SizedBox(height: 12),
            Text('Đã tạo lô mới', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 6),
            SelectableText(
              code,
              style: const TextStyle(
                color: AppColors.ink,
                fontWeight: FontWeight.w900,
                fontSize: 17,
              ),
            ),
            const SizedBox(height: 14),
            if (batch.status == 'draft') ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.warningBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFFCD34D)),
                ),
                child: const Text(
                  'Lô đang ở trạng thái Bản nháp nên chưa công khai mã QR truy xuất. Hãy kích hoạt lô sang Đang theo dõi trước khi in hoặc chia sẻ QR.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: AppColors.warning,
                    fontWeight: FontWeight.w700,
                    height: 1.4,
                  ),
                ),
              ),
            ] else ...[
              if (batch.qrCodeUrl.startsWith('data:image'))
                Builder(
                  builder: (_) {
                    try {
                      return ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: Image.memory(
                          base64Decode(batch.qrCodeUrl.split(',').last),
                          width: 150,
                          height: 150,
                          fit: BoxFit.cover,
                        ),
                      );
                    } catch (_) {
                      return const SizedBox.shrink();
                    }
                  },
                )
              else if (batch.qrCodeUrl.isNotEmpty)
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Image.network(
                    resolveMediaUrl(batch.qrCodeUrl),
                    width: 150,
                    height: 150,
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => const SizedBox.shrink(),
                  ),
                ),
              const SizedBox(height: 12),
              Text(
                batch.qrCodeUrl.isEmpty
                    ? 'QR chưa sẵn sàng. Bạn vẫn có thể mở timeline để tiếp tục cập nhật nhật ký.'
                    : 'QR đã sẵn sàng để in, dán nhãn hoặc chia sẻ truy xuất.',
                textAlign: TextAlign.center,
              ),
            ],
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.timeline_rounded),
                label: const Text('Mở timeline lô'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
