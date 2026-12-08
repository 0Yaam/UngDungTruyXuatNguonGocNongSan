import 'dart:typed_data';

import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/providers/providers.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

class EditProductScreen extends ConsumerStatefulWidget {
  const EditProductScreen({super.key, required this.batch});
  final Batch batch;

  @override
  ConsumerState<EditProductScreen> createState() => _EditProductScreenState();
}

class _EditProductScreenState extends ConsumerState<EditProductScreen> {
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
  late final TextEditingController _name;
  late final TextEditingController _description;
  late final TextEditingController _origin;
  late final TextEditingController _cultivationTime;
  late final TextEditingController _quantity;
  final _picker = ImagePicker();
  final Map<String, Uint8List> _newBytesCache = {};
  String _category = _categories.first;
  String _type = 'Plant';
  String _unit = _units.first;
  String? _farmingArea;
  late final String _initialCategory;
  late final String _initialType;
  String? _initialFarmingArea;
  late String _initialOrigin;
  bool _loadingAreas = true;
  bool _saving = false;
  String? _error;
  List<Map<String, dynamic>> _areas = [];
  late List<String> _existingImages;
  List<XFile> _newImages = [];

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: widget.batch.productName);
    _description = TextEditingController(text: widget.batch.description);
    _origin = TextEditingController(text: widget.batch.origin);
    _cultivationTime = TextEditingController(
      text: widget.batch.cultivationTime,
    );
    _quantity = TextEditingController(
      text: formatQuantity(widget.batch.initialQuantity),
    );
    _category = _categories.contains(widget.batch.productType)
        ? widget.batch.productType
        : widget.batch.productType.isEmpty
            ? _categories.first
            : widget.batch.productType;
    _type = widget.batch.productKind == 'Animal' ? 'Animal' : 'Plant';
    _unit = widget.batch.unit.trim().isEmpty ? _units.first : widget.batch.unit;
    _farmingArea = widget.batch.farmingAreaId.trim().isEmpty
        ? null
        : widget.batch.farmingAreaId.trim();
    _initialCategory = _category;
    _initialType = _type;
    _initialFarmingArea = _farmingArea;
    _initialOrigin = _origin.text.trim();
    _existingImages = [...widget.batch.imageUrls];
    _loadAreas();
  }

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    _origin.dispose();
    _cultivationTime.dispose();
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
      final loadedAreas = await ref
          .read(managementServiceProvider)
          .getFarmingAreas(all: fetchAll);
      if (!mounted) return;
      final existingId = widget.batch.farmingAreaId.trim();
      final hasExisting =
          existingId.isNotEmpty &&
          loadedAreas.any((area) => _areaId(area) == existingId);
      final areas = [
        if (existingId.isNotEmpty && !hasExisting)
          <String, dynamic>{
            '_id': existingId,
            'name': widget.batch.farmingAreaName.isNotEmpty
                ? widget.batch.farmingAreaName
                : 'Vùng trồng hiện tại của lô',
            'address': widget.batch.origin,
          },
        ...loadedAreas,
      ];
      setState(() {
        _areas = areas;
        if (_farmingArea == null || _farmingArea!.isEmpty) {
          if (areas.isNotEmpty) {
            final selectedId = _areaId(areas.first);
            _farmingArea = selectedId;
            _initialFarmingArea = selectedId;
            if (_origin.text.trim().isEmpty) {
              final address = _areaAddress(selectedId);
              if (address != null && address.isNotEmpty) {
                _origin.text = address;
                _initialOrigin = address.trim();
              }
            }
          }
        }
        _loadingAreas = false;
      });
    } catch (_) {
      if (mounted) {
        final existingId = widget.batch.farmingAreaId.trim();
        setState(() {
          if (existingId.isNotEmpty &&
              !_areas.any((area) => _areaId(area) == existingId)) {
            _areas = [
              <String, dynamic>{
                '_id': existingId,
                'name': widget.batch.farmingAreaName.isNotEmpty
                    ? widget.batch.farmingAreaName
                    : 'Vùng trồng hiện tại của lô',
                'address': widget.batch.origin,
              },
            ];
            _farmingArea = existingId;
          }
          _loadingAreas = false;
        });
      }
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
    try {
      setState(() {
        _saving = true;
        _error = null;
      });
      await ref.read(batchServiceProvider).updateProduct(
            productId: widget.batch.batchId,
            name: _name.text,
            category: _category,
            type: _type,
            description: _description.text,
            origin: _origin.text,
            cultivationTime: _cultivationTime.text,
            farmingArea: _farmingArea,
            existingImageUrls: _existingImages,
            newImages: _newImages,
          );
      ref.invalidate(batchListProvider);
      ref.invalidate(batchTimelineProvider(widget.batch.batchId));
      ref.invalidate(fullTraceProvider(widget.batch.batchId));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Đã cập nhật thông tin lô.')),
        );
        Navigator.pop(context, true);
      }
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

  Future<void> _pickImages() async {
    try {
      final picked = await _picker.pickMultiImage(imageQuality: 82);
      if (picked.isEmpty || !mounted) return;
      final available = 5 - _existingImages.length - _newImages.length;
      if (available <= 0) return;
      final toAdd = picked.take(available).toList();
      for (final file in toAdd) {
        try {
          _newBytesCache[file.path] = await file.readAsBytes();
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() => _newImages = [..._newImages, ...toAdd]);
    } catch (error) {
      if (mounted) setState(() => _error = 'Không thể chọn ảnh: $error');
    }
  }

  bool get _hasUnsavedChanges =>
      _name.text.trim() != widget.batch.productName.trim() ||
      _description.text.trim() != widget.batch.description.trim() ||
      _origin.text.trim() != _initialOrigin ||
      _cultivationTime.text.trim() != widget.batch.cultivationTime.trim() ||
      _category != _initialCategory ||
      _type != _initialType ||
      (_farmingArea ?? '') != (_initialFarmingArea ?? '') ||
      _newImages.isNotEmpty ||
      _existingImages.length != widget.batch.imageUrls.length;

  Future<bool> _confirmDiscard() async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Bỏ các thay đổi?'),
        content: const Text(
          'Các chỉnh sửa chưa được lưu sẽ bị mất nếu bạn rời khỏi màn hình này.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Ở lại'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Bỏ thay đổi'),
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
    final batchCodeLabel = widget.batch.batchCode.isNotEmpty
        ? widget.batch.batchCode
        : widget.batch.batchId;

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
      appBar: AppBar(title: const Text('Chỉnh sửa lô')),
      body: GlassPageBackground(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 11,
                ),
                decoration: BoxDecoration(
                  color: AppColors.moss,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.pine.withValues(alpha: 0.25),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.qr_code_2_rounded,
                      color: AppColors.pine,
                      size: 19,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Mã lô: $batchCodeLabel',
                        style: const TextStyle(
                          color: AppColors.forest,
                          fontWeight: FontWeight.w800,
                          fontSize: 13.5,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              GlassPanel(
                child: Column(
                  children: [
                    TextFormField(
                      controller: _name,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Tên lô / sản phẩm *',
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
                            items: {
                              ..._categories,
                              if (_category.trim().isNotEmpty) _category,
                            }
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
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _origin,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Xuất xứ',
                        hintText: 'Để trống nếu đã chọn vùng trồng',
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
                        labelText: 'Thời gian canh tác / mùa vụ',
                        hintText: 'VD: Vụ hè thu 2026',
                        prefixIcon: Icon(Icons.calendar_month_outlined),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          flex: 2,
                          child: TextFormField(
                            controller: _quantity,
                            readOnly: true,
                            decoration: const InputDecoration(
                              labelText: 'Số lượng ban đầu',
                              prefixIcon: Icon(Icons.scale_outlined),
                            ),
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
                            items: {
                              ..._units,
                              if (_unit.trim().isNotEmpty) _unit,
                            }
                                .map(
                                  (unit) => DropdownMenuItem(
                                    value: unit,
                                    child: Text(unit),
                                  ),
                                )
                                .toList(),
                            onChanged: null,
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
                        labelText: 'Mô tả *',
                        alignLabelWithHint: true,
                      ),
                      validator: _required,
                    ),
                    const SizedBox(height: 14),
                    _imagePickerField(),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.dangerBg,
                          borderRadius: BorderRadius.circular(10),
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
                    const SizedBox(height: 18),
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
                            : const Icon(Icons.save_outlined),
                        label: Text(_saving ? 'Đang lưu...' : 'Lưu thay đổi'),
                      ),
                    ),
                  ],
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

  Widget _imagePickerField() {
    final count = _existingImages.length + _newImages.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Ảnh lô ($count/5)',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            TextButton.icon(
              onPressed: count >= 5 ? null : _pickImages,
              icon: const Icon(Icons.add_photo_alternate_outlined, size: 19),
              label: const Text('Thêm ảnh'),
            ),
          ],
        ),
        if (count > 0) ...[
          const SizedBox(height: 8),
          SizedBox(
            height: 88,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (var i = 0; i < _existingImages.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: _RemovableThumb(
                      child: Image.network(
                        _existingImages[i],
                        width: 88,
                        height: 88,
                        fit: BoxFit.cover,
                        cacheWidth: 264,
                        loadingBuilder: (_, child, progress) =>
                            progress == null
                            ? child
                            : Container(
                                width: 88,
                                height: 88,
                                color: AppColors.moss,
                                alignment: Alignment.center,
                                child: const Icon(
                                  Icons.image_outlined,
                                  color: AppColors.pine,
                                ),
                              ),
                        errorBuilder: (_, _, _) => Container(
                          width: 88,
                          height: 88,
                          color: AppColors.surfaceSubtle,
                          child: const Icon(Icons.broken_image_outlined),
                        ),
                      ),
                      onRemove: () => setState(
                        () => _existingImages = [
                          for (var j = 0; j < _existingImages.length; j++)
                            if (j != i) _existingImages[j],
                        ],
                      ),
                    ),
                  ),
                for (var i = 0; i < _newImages.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: _RemovableThumb(
                      child: _newBytesCache[_newImages[i].path] != null
                          ? Image.memory(
                              _newBytesCache[_newImages[i].path]!,
                              width: 88,
                              height: 88,
                              fit: BoxFit.cover,
                            )
                          : Container(
                              width: 88,
                              height: 88,
                              color: AppColors.surfaceSubtle,
                              child: const Icon(Icons.image_outlined),
                            ),
                      onRemove: () => setState(
                        () => _newImages = [
                          for (var j = 0; j < _newImages.length; j++)
                            if (j != i) _newImages[j],
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _RemovableThumb extends StatelessWidget {
  const _RemovableThumb({required this.child, required this.onRemove});

  final Widget child;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        ClipRRect(borderRadius: BorderRadius.circular(12), child: child),
        Positioned(
          top: 4,
          right: 4,
          child: Material(
            color: Colors.black.withValues(alpha: 0.65),
            shape: const CircleBorder(),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: onRemove,
              child: const Padding(
                padding: EdgeInsets.all(4),
                child: Icon(Icons.close_rounded, size: 15, color: Colors.white),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
