import 'dart:typed_data';

import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

class _DetailFieldSpec {
  const _DetailFieldSpec({
    required this.key,
    required this.label,
    required this.hint,
    this.keyboardType = TextInputType.text,
  });

  final String key;
  final String label;
  final String hint;
  final TextInputType keyboardType;
}

class _ActionSampleDraft {
  const _ActionSampleDraft({required this.note, required this.details});

  final String note;
  final Map<String, String> details;
}

const Map<String, List<_DetailFieldSpec>> _detailTemplateByAction = {
  'SEEDING': [
    _DetailFieldSpec(
      key: 'seedType',
      label: 'Loại giống',
      hint: 'VD: Lúa ST25',
    ),
    _DetailFieldSpec(
      key: 'seedAmount',
      label: 'Lượng giống',
      hint: 'VD: 18',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
    _DetailFieldSpec(key: 'seedUnit', label: 'Đơn vị', hint: 'VD: kg/ha'),
  ],
  'FERTILIZING': [
    _DetailFieldSpec(
      key: 'fertilizerType',
      label: 'Loại phân',
      hint: 'VD: NPK 16-16-8',
    ),
    _DetailFieldSpec(
      key: 'dosage',
      label: 'Liều lượng',
      hint: 'VD: 30',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
    _DetailFieldSpec(key: 'dosageUnit', label: 'Đơn vị', hint: 'VD: kg/ha'),
    _DetailFieldSpec(key: 'method', label: 'Phương pháp', hint: 'VD: Bón gốc'),
  ],
  'WATERING': [
    _DetailFieldSpec(
      key: 'waterVolume',
      label: 'Lượng nước',
      hint: 'VD: 1200',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
    _DetailFieldSpec(key: 'waterUnit', label: 'Đơn vị', hint: 'VD: lít'),
    _DetailFieldSpec(
      key: 'wateringMethod',
      label: 'Phương pháp tưới',
      hint: 'VD: Tưới nhỏ giọt',
    ),
  ],
  'PEST_CONTROL': [
    _DetailFieldSpec(
      key: 'pestName',
      label: 'Đối tượng sâu bệnh',
      hint: 'VD: Rầy nâu',
    ),
    _DetailFieldSpec(
      key: 'treatment',
      label: 'Biện pháp xử lý',
      hint: 'VD: Phun sinh học',
    ),
    _DetailFieldSpec(
      key: 'dosage',
      label: 'Liều lượng',
      hint: 'VD: 0.5',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
  ],
  'HARVESTING': [
    _DetailFieldSpec(
      key: 'yield',
      label: 'Sản lượng',
      hint: 'VD: 2.8',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
    _DetailFieldSpec(key: 'yieldUnit', label: 'Đơn vị', hint: 'VD: tấn'),
    _DetailFieldSpec(
      key: 'qualityGrade',
      label: 'Phân hạng',
      hint: 'VD: Loại A',
    ),
  ],
  'PACKAGING': [
    _DetailFieldSpec(
      key: 'packageType',
      label: 'Quy cách đóng gói',
      hint: 'VD: Túi 5kg',
    ),
    _DetailFieldSpec(
      key: 'packageCount',
      label: 'Số lượng kiện',
      hint: 'VD: 120',
      keyboardType: TextInputType.number,
    ),
  ],
  'SHIPPING': [
    _DetailFieldSpec(
      key: 'vehicle',
      label: 'Phương tiện',
      hint: 'VD: Xe lạnh 2 tấn',
    ),
    _DetailFieldSpec(
      key: 'destination',
      label: 'Điểm đến',
      hint: 'VD: Kho Thủ Đức',
    ),
    _DetailFieldSpec(
      key: 'distanceKm',
      label: 'Quãng đường (km)',
      hint: 'VD: 45',
      keyboardType: TextInputType.numberWithOptions(decimal: true),
    ),
  ],
};

const Map<String, List<_ActionSampleDraft>> _sampleDraftByAction = {
  'SEEDING': [
    _ActionSampleDraft(
      note:
          'Gieo giống ST25 đợt 1 trên diện tích 1.2ha, đất đủ ẩm và đã xử lý cỏ nền trước 24 giờ.',
      details: {
        'seedType': 'Lúa ST25',
        'seedAmount': '120',
        'seedUnit': 'kg/ha',
      },
    ),
    _ActionSampleDraft(
      note:
          'Gieo dặm bổ sung tại các điểm thưa để đồng đều mật độ, hoàn tất trước 09:30 sáng.',
      details: {
        'seedType': 'Lúa ST25 (gieo dặm)',
        'seedAmount': '18',
        'seedUnit': 'kg/ha',
      },
    ),
  ],
  'FERTILIZING': [
    _ActionSampleDraft(
      note:
          'Bón phân lót NPK 16-16-8, kết hợp xử lý gốc để tăng khả năng hấp thu đầu vụ.',
      details: {
        'fertilizerType': 'NPK 16-16-8',
        'dosage': '35',
        'dosageUnit': 'kg/ha',
        'method': 'Bón gốc đồng đều',
      },
    ),
    _ActionSampleDraft(
      note:
          'Bón bổ sung hữu cơ vi sinh sau mưa nhẹ, giúp phục hồi bộ rễ và giữ ẩm đất.',
      details: {
        'fertilizerType': 'Hữu cơ vi sinh',
        'dosage': '420',
        'dosageUnit': 'kg/ha',
        'method': 'Rải quanh gốc + tưới bổ trợ',
      },
    ),
  ],
  'WATERING': [
    _ActionSampleDraft(
      note:
          'Tưới buổi sáng lúc 05:40, duy trì mức ẩm đất ổn định trong giai đoạn sinh trưởng mạnh.',
      details: {
        'waterVolume': '1400',
        'waterUnit': 'lít/ha',
        'wateringMethod': 'Tưới nhỏ giọt',
      },
    ),
    _ActionSampleDraft(
      note:
          'Điều chỉnh lịch tưới sau đợt nắng nóng, chia làm 2 lượt để tránh sốc nhiệt cho cây.',
      details: {
        'waterVolume': '1650',
        'waterUnit': 'lít/ha',
        'wateringMethod': 'Phun mưa áp lực thấp',
      },
    ),
  ],
  'PEST_CONTROL': [
    _ActionSampleDraft(
      note:
          'Phát hiện rầy nâu mật độ thấp, xử lý bằng chế phẩm sinh học vào buổi chiều mát trời.',
      details: {
        'pestName': 'Rầy nâu',
        'treatment': 'Phun chế phẩm neem + theo dõi 48h',
        'dosage': '0.45 lít/ha',
      },
    ),
    _ActionSampleDraft(
      note:
          'Kiểm soát nấm đạo ôn giai đoạn đẻ nhánh, ưu tiên biện pháp tổng hợp hạn chế tồn dư.',
      details: {
        'pestName': 'Nấm đạo ôn',
        'treatment': 'Phun sinh học kết hợp tỉa tán lá bệnh',
        'dosage': '0.6 lít/ha',
      },
    ),
  ],
  'HARVESTING': [
    _ActionSampleDraft(
      note:
          'Thu hoạch đợt 1 khi độ chín đạt yêu cầu, tách lô A/B để dễ truy vết và bảo quản.',
      details: {'yield': '2.8', 'yieldUnit': 'tấn', 'qualityGrade': 'Loại A'},
    ),
    _ActionSampleDraft(
      note:
          'Thu hoạch hoàn tất, kiểm tra nhanh độ ẩm trước khi đưa vào công đoạn đóng gói.',
      details: {'yield': '3.1', 'yieldUnit': 'tấn', 'qualityGrade': 'Loại A+'},
    ),
  ],
  'PACKAGING': [
    _ActionSampleDraft(
      note:
          'Đóng gói theo quy cách 5kg/bao, dán mã lô và tem truy xuất cho từng kiện hàng.',
      details: {'packageType': 'Bao hút ẩm 5kg', 'packageCount': '560'},
    ),
    _ActionSampleDraft(
      note:
          'Đóng gói bổ sung cho kênh siêu thị, bố trí khay lót và mã QR bên ngoài thùng.',
      details: {'packageType': 'Thùng carton 10kg', 'packageCount': '220'},
    ),
  ],
  'SHIPPING': [
    _ActionSampleDraft(
      note:
          'Bàn giao lô hàng cho kho trung chuyển, xe lạnh duy trì nhiệt độ ổn định trong suốt hành trình.',
      details: {
        'vehicle': 'Xe tải lạnh 2 tấn',
        'destination': 'Kho Thủ Đức - TP.HCM',
        'distanceKm': '42',
      },
    ),
    _ActionSampleDraft(
      note:
          'Vận chuyển đến điểm phân phối miền Đông, đã niêm phong kiện và đối chiếu số lượng trước khi xuất bến.',
      details: {
        'vehicle': 'Xe tải kín 3.5 tấn',
        'destination': 'Trung tâm phân phối Biên Hòa',
        'distanceKm': '68',
      },
    ),
  ],
};

class AddEventScreen extends ConsumerStatefulWidget {
  const AddEventScreen({super.key, this.initialBatchId});

  final String? initialBatchId;

  @override
  ConsumerState<AddEventScreen> createState() => _AddEventScreenState();
}

class _AddEventScreenState extends ConsumerState<AddEventScreen> {
  static const _actionTypes = <String>[
    'SEEDING',
    'FERTILIZING',
    'WATERING',
    'PEST_CONTROL',
    'HARVESTING',
    'PACKAGING',
    'SHIPPING',
  ];

  final _formKey = GlobalKey<FormState>();
  final _noteController = TextEditingController();
  final _picker = ImagePicker();
  final Map<String, TextEditingController> _detailControllers = {};
  final Set<TextEditingController> _pendingDisposeControllers = {};
  final Map<String, int> _sampleCursorByAction = {};

  String? _selectedBatchId;
  String _selectedActionType = _actionTypes.first;
  List<XFile> _selectedImages = const [];
  final Map<String, Uint8List> _imageBytesCache = {};
  List<XFile> _selectedVideos = const [];
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _selectedBatchId = widget.initialBatchId;
    _syncDetailControllersForAction();
  }

  @override
  void dispose() {
    _noteController.dispose();
    for (final controller in _detailControllers.values) {
      controller.dispose();
    }
    for (final controller in _pendingDisposeControllers) {
      controller.dispose();
    }
    _pendingDisposeControllers.clear();
    super.dispose();
  }

  Future<void> _cacheImageBytes(List<XFile> files) async {
    for (final file in files) {
      if (_imageBytesCache.containsKey(file.path)) continue;
      try {
        _imageBytesCache[file.path] = await file.readAsBytes();
      } catch (_) {}
    }
  }

  Future<void> _pickFromCamera() async {
    try {
      final file = await _picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 80,
      );
      if (file == null || !mounted) return;
      await _cacheImageBytes([file]);
      if (!mounted) return;
      setState(() => _selectedImages = [..._selectedImages, file]);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Không thể mở camera: $error')),
      );
    }
  }

  Future<void> _pickFromGallery() async {
    try {
      final files = await _picker.pickMultiImage(imageQuality: 80);
      if (files.isEmpty || !mounted) return;
      await _cacheImageBytes(files);
      if (!mounted) return;
      setState(() => _selectedImages = [..._selectedImages, ...files]);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Không thể chọn ảnh: $error')),
      );
    }
  }

  Future<void> _pickVideoFromGallery() async {
    try {
      final file = await _picker.pickVideo(source: ImageSource.gallery);
      if (file == null || !mounted) return;
      setState(() => _selectedVideos = [..._selectedVideos, file]);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Không thể chọn video: $error')),
      );
    }
  }

  Future<void> _pickVideoFromCamera() async {
    try {
      final file = await _picker.pickVideo(source: ImageSource.camera);
      if (file == null || !mounted) return;
      setState(() => _selectedVideos = [..._selectedVideos, file]);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Không thể quay video: $error')),
      );
    }
  }

  void _syncDetailControllersForAction() {
    final previousValues = _detailControllers.map(
      (key, value) => MapEntry(key, value.text.trim()),
    );
    final oldControllers = _detailControllers.values.toList();
    _detailControllers.clear();

    if (oldControllers.isNotEmpty) {
      _pendingDisposeControllers.addAll(oldControllers);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        for (final controller in oldControllers) {
          if (_pendingDisposeControllers.remove(controller)) {
            controller.dispose();
          }
        }
      });
    }

    final specs = _detailTemplateByAction[_selectedActionType] ?? const [];
    for (final spec in specs) {
      _detailControllers[spec.key] = TextEditingController(
        text: previousValues[spec.key] ?? '',
      );
    }
  }

  Map<String, dynamic> _buildDetailsPayload() {
    final payload = <String, dynamic>{};
    _detailControllers.forEach((key, controller) {
      final value = controller.text.trim();
      if (value.isNotEmpty) {
        payload[key] = value;
      }
    });
    return payload;
  }

  void _fillWithSampleDraft() {
    final samples = _sampleDraftByAction[_selectedActionType] ?? const [];
    if (samples.isEmpty) return;

    final cursor = _sampleCursorByAction[_selectedActionType] ?? 0;
    final sampleIndex = cursor % samples.length;
    final sample = samples[sampleIndex];

    _sampleCursorByAction[_selectedActionType] = cursor + 1;

    _noteController.text = sample.note;
    for (final entry in _detailControllers.entries) {
      entry.value.text = sample.details[entry.key] ?? '';
    }

    setState(() {});

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          'Đã điền mẫu ${sampleIndex + 1}/${samples.length} cho ${_labelForAction(_selectedActionType)}.',
        ),
        duration: const Duration(seconds: 2),
      ),
    );
  }

  Future<void> _submit() async {
    if (_submitting) return;
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) return;
    if (_selectedBatchId == null || _selectedBatchId!.isEmpty) return;

    setState(() => _submitting = true);

    final details = _buildDetailsPayload();
    final batchId = _selectedBatchId!;

    try {
      final result = await ref
          .read(batchServiceProvider)
          .addFarmingEvent(
            batchId: batchId,
            actionType: _selectedActionType,
            note: _noteController.text.trim(),
            images: _selectedImages,
            videos: _selectedVideos,
            details: details.isEmpty ? null : details,
          );

      if (!mounted) return;

      ref.invalidate(batchTimelineProvider(batchId));
      ref.invalidate(fullTraceProvider(batchId));
      ref.invalidate(batchListProvider);
      setState(() => _submitting = false);

      final openTimeline = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.check_circle_rounded, color: AppColors.pine),
              SizedBox(width: 8),
              Expanded(child: Text('Đã lưu nhật ký')),
            ],
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(result.message),
              if (result.warning != null && result.warning!.isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(
                  result.warning!,
                  style: const TextStyle(
                    color: AppColors.warning,
                    fontWeight: FontWeight.w600,
                    height: 1.4,
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.surfaceSubtle,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Xác thực blockchain: ${result.onChainStatus == 'confirmed' ? 'Đã xác nhận' : result.onChainStatus == 'skipped' ? 'Lưu nội bộ' : result.onChainStatus == 'failed' ? 'Gửi thất bại' : 'Đang chờ xử lý'}',
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                        fontSize: 13,
                      ),
                    ),
                    if (result.transactionHash.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      SelectableText(
                        result.transactionHash,
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 11,
                          color: AppColors.muted,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Ghi tiếp'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Xem timeline'),
            ),
          ],
        ),
      );

      if (!mounted) return;
      setState(() {
        _noteController.clear();
        _selectedImages = const [];
        _imageBytesCache.clear();
        _selectedVideos = const [];
        _selectedActionType = _actionTypes.first;
        _syncDetailControllersForAction();
      });

      if (openTimeline == true && mounted) {
        Navigator.pushNamed(
          context,
          '${AppRouter.timeline}?batchId=${Uri.encodeQueryComponent(batchId)}',
        );
      }
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Không lưu được nhật ký: ${error.toString().replaceFirst('Exception: ', '')}',
          ),
          backgroundColor: AppColors.danger,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  bool get _hasUnsavedChanges =>
      _noteController.text.trim().isNotEmpty ||
      _selectedImages.isNotEmpty ||
      _selectedVideos.isNotEmpty ||
      _detailControllers.values.any((c) => c.text.trim().isNotEmpty);

  Future<bool> _confirmDiscard() async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Bỏ nhật ký đang ghi?'),
        content: const Text(
          'Nội dung và minh chứng bạn vừa nhập chưa được lưu sẽ bị mất.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Ở lại'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Bỏ nhật ký'),
          ),
        ],
      ),
    );
    return leave == true;
  }

  @override
  Widget build(BuildContext context) {
    final batchesAsync = ref.watch(batchListProvider);
    final textTheme = Theme.of(context).textTheme;
    final canPop = Navigator.canPop(context);

    return PopScope(
      canPop: !canPop,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _submitting) return;
        if (!_hasUnsavedChanges || await _confirmDiscard()) {
          if (context.mounted && Navigator.of(context).canPop()) {
            Navigator.of(context).pop();
          }
        }
      },
      child: Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: canPop,
        title: const Text('Ghi nhật ký canh tác'),
      ),
      body: GlassPageBackground(
        child: Stack(
          children: [
            batchesAsync.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (error, _) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: GlassPanel(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const GlassIconCapsule(
                          icon: Icons.cloud_off_rounded,
                          color: AppColors.danger,
                          size: 52,
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Không tải được danh sách lô.\n${error.toString().replaceFirst('Exception: ', '')}',
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 14),
                        FilledButton.icon(
                          onPressed: () => ref.invalidate(batchListProvider),
                          icon: const Icon(Icons.refresh_rounded),
                          label: const Text('Thử lại'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              data: (batches) {
                if (batches.isEmpty) {
                  return RefreshIndicator(
                    onRefresh: () async {
                      ref.invalidate(batchListProvider);
                      try {
                        await ref.read(batchListProvider.future);
                      } catch (_) {}
                    },
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.all(24),
                      children: [
                        const SizedBox(height: 56),
                        GlassPanel(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 22,
                            vertical: 28,
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const GlassIconCapsule(
                                icon: Icons.edit_note_rounded,
                                color: AppColors.pine,
                                size: 56,
                              ),
                              const SizedBox(height: 14),
                              Text(
                                'Chưa có lô nông sản để ghi nhật ký',
                                textAlign: TextAlign.center,
                                style: textTheme.titleMedium,
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Hãy tạo ít nhất một lô nông sản trước khi bắt đầu ghi nhật ký canh tác và xác thực blockchain.',
                                textAlign: TextAlign.center,
                                style: textTheme.bodyMedium,
                              ),
                              const SizedBox(height: 18),
                              SizedBox(
                                width: double.infinity,
                                child: FilledButton.icon(
                                  onPressed: () async {
                                    await Navigator.pushNamed(
                                      context,
                                      AppRouter.createProduct,
                                    );
                                    if (mounted) {
                                      ref.invalidate(batchListProvider);
                                    }
                                  },
                                  icon: const Icon(Icons.add_rounded),
                                  label: const Text('Tạo lô mới ngay'),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                }

                final editableBatches = batches
                    .where(
                      (batch) =>
                          batch.status != 'completed' &&
                          batch.status != 'recalled',
                    )
                    .toList();
                final selectedBatch = _findBatchById(batches, _selectedBatchId);
                final isSelectedLocked = selectedBatch == null ||
                    selectedBatch.status == 'completed' ||
                    selectedBatch.status == 'recalled';
                final canSubmit =
                    editableBatches.isNotEmpty && !isSelectedLocked;

                if ((_selectedBatchId == null || isSelectedLocked) &&
                    editableBatches.isNotEmpty) {
                  WidgetsBinding.instance.addPostFrameCallback((_) {
                    if (!mounted) return;
                    final current = _findBatchById(batches, _selectedBatchId);
                    if (_selectedBatchId != null &&
                        current != null &&
                        current.status != 'completed' &&
                        current.status != 'recalled') {
                      return;
                    }
                    setState(
                      () => _selectedBatchId = editableBatches.first.batchId,
                    );
                  });
                }

                return Form(
                  key: _formKey,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
                    children: [
                      GlassPanel(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Chọn lô & công đoạn',
                              style: textTheme.titleMedium,
                            ),
                            const SizedBox(height: 12),
                            _BatchDropdown(
                              batches: editableBatches,
                              selectedBatchId: _selectedBatchId,
                              onChanged: (value) {
                                setState(() => _selectedBatchId = value);
                              },
                            ),
                            if (selectedBatch != null) ...[
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  const Icon(
                                    Icons.place_outlined,
                                    size: 15,
                                    color: AppColors.muted,
                                  ),
                                  const SizedBox(width: 5),
                                  Expanded(
                                    child: Text(
                                      selectedBatch.origin.isEmpty
                                          ? 'Mã lô: ${selectedBatch.batchCode.isNotEmpty ? selectedBatch.batchCode : selectedBatch.batchId}'
                                          : '${selectedBatch.batchCode.isNotEmpty ? '${selectedBatch.batchCode} • ' : ''}${selectedBatch.origin}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: textTheme.bodySmall,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                            if (batches.isNotEmpty &&
                                editableBatches.isEmpty) ...[
                              const SizedBox(height: 10),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: AppColors.dangerBg,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Text(
                                  'Tất cả lô đã hoàn thành hoặc đã thu hồi nên không thể ghi thêm nhật ký.',
                                  style: TextStyle(
                                    color: AppColors.danger,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 14),
                            const Text(
                              'Công đoạn canh tác',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: AppColors.muted,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: _actionTypes.map((type) {
                                final selected = _selectedActionType == type;
                                return ChoiceChip(
                                  label: Text(_shortLabelForAction(type)),
                                  selected: selected,
                                  showCheckmark: false,
                                  avatar: Icon(
                                    _iconForAction(type),
                                    size: 16,
                                    color: selected
                                        ? Colors.white
                                        : AppColors.pine,
                                  ),
                                  onSelected: (_) {
                                    if (_selectedActionType == type) return;
                                    FocusScope.of(context).unfocus();
                                    setState(() {
                                      _selectedActionType = type;
                                      _syncDetailControllersForAction();
                                    });
                                  },
                                );
                              }).toList(),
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
                                    'Chi tiết ${_shortLabelForAction(_selectedActionType).toLowerCase()}',
                                    style: textTheme.titleMedium,
                                  ),
                                ),
                                TextButton.icon(
                                  onPressed: _fillWithSampleDraft,
                                  icon: const Icon(
                                    Icons.auto_awesome_outlined,
                                    size: 17,
                                  ),
                                  label: const Text('Điền mẫu'),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            ...(_detailTemplateByAction[_selectedActionType] ??
                                    const <_DetailFieldSpec>[])
                                .map(
                                  (spec) => Padding(
                                    padding: const EdgeInsets.only(bottom: 10),
                                    child: TextFormField(
                                      key: ValueKey(
                                        '$_selectedActionType:${spec.key}',
                                      ),
                                      controller: _detailControllers[spec.key],
                                      keyboardType: spec.keyboardType,
                                      textInputAction: TextInputAction.next,
                                      decoration: InputDecoration(
                                        labelText: spec.label,
                                        hintText: spec.hint,
                                      ),
                                    ),
                                  ),
                                ),
                            const SizedBox(height: 4),
                            TextFormField(
                              controller: _noteController,
                              minLines: 3,
                              maxLines: 6,
                              decoration: const InputDecoration(
                                labelText: 'Ghi chú chi tiết *',
                                hintText:
                                    'VD: Tưới nhỏ giọt lúc 6h sáng, kiểm tra độ ẩm đất đạt yêu cầu...',
                                alignLabelWithHint: true,
                              ),
                              validator: (value) {
                                if (value == null || value.trim().isEmpty) {
                                  return 'Vui lòng nhập ghi chú cho nhật ký';
                                }
                                return null;
                              },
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
                                    'Ảnh & video minh chứng',
                                    style: textTheme.titleMedium,
                                  ),
                                ),
                                if (_selectedImages.isNotEmpty ||
                                    _selectedVideos.isNotEmpty)
                                  Text(
                                    '${_selectedImages.length} ảnh • ${_selectedVideos.length} video',
                                    style: textTheme.bodySmall?.copyWith(
                                      color: AppColors.pine,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Đính kèm hình ảnh hoặc video thực tế (tùy chọn).',
                              style: textTheme.bodySmall,
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: _pickFromCamera,
                                    icon: const Icon(
                                      Icons.camera_alt_outlined,
                                      size: 19,
                                    ),
                                    label: const Text('Chụp ảnh'),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: _pickFromGallery,
                                    icon: const Icon(
                                      Icons.photo_library_outlined,
                                      size: 19,
                                    ),
                                    label: const Text('Thư viện'),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: _pickVideoFromCamera,
                                    icon: const Icon(
                                      Icons.videocam_outlined,
                                      size: 19,
                                    ),
                                    label: const Text('Quay video'),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: _pickVideoFromGallery,
                                    icon: const Icon(
                                      Icons.video_library_outlined,
                                      size: 19,
                                    ),
                                    label: const Text('Chọn video'),
                                  ),
                                ),
                              ],
                            ),
                            if (_selectedImages.isNotEmpty) ...[
                              const SizedBox(height: 12),
                              SizedBox(
                                height: 96,
                                child: ListView.separated(
                                  scrollDirection: Axis.horizontal,
                                  itemCount: _selectedImages.length,
                                  separatorBuilder: (_, _) =>
                                      const SizedBox(width: 8),
                                  itemBuilder: (context, index) {
                                    final image = _selectedImages[index];
                                    final cachedBytes =
                                        _imageBytesCache[image.path];
                                    return Stack(
                                      children: [
                                        ClipRRect(
                                          borderRadius: BorderRadius.circular(
                                            12,
                                          ),
                                          child: cachedBytes != null
                                              ? Image.memory(
                                                  cachedBytes,
                                                  width: 96,
                                                  height: 96,
                                                  fit: BoxFit.cover,
                                                )
                                              : Container(
                                                  width: 96,
                                                  height: 96,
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
                                            color: Colors.black.withValues(
                                              alpha: 0.65,
                                            ),
                                            shape: const CircleBorder(),
                                            child: InkWell(
                                              customBorder:
                                                  const CircleBorder(),
                                              onTap: () {
                                                setState(() {
                                                  _selectedImages = [
                                                    ..._selectedImages,
                                                  ]..removeAt(index);
                                                });
                                              },
                                              child: const Padding(
                                                padding: EdgeInsets.all(5),
                                                child: Icon(
                                                  Icons.close_rounded,
                                                  size: 16,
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
                            if (_selectedVideos.isNotEmpty) ...[
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: _selectedVideos
                                    .asMap()
                                    .entries
                                    .map(
                                      (entry) => InputChip(
                                        avatar: const Icon(
                                          Icons.videocam_rounded,
                                          size: 16,
                                          color: AppColors.pine,
                                        ),
                                        label: Text(
                                          entry.value.name,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        onDeleted: () {
                                          setState(() {
                                            _selectedVideos = [
                                              ..._selectedVideos,
                                            ]..removeAt(entry.key);
                                          });
                                        },
                                      ),
                                    )
                                    .toList(),
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      SizedBox(
                        width: double.infinity,
                        height: 52,
                        child: FilledButton.icon(
                          onPressed: _submitting || !canSubmit ? null : _submit,
                          icon: const Icon(Icons.cloud_upload_outlined),
                          label: const Text('Lưu nhật ký & ghi blockchain'),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
            if (_submitting)
              Positioned.fill(
                child: ColoredBox(
                  color: Colors.black.withValues(alpha: 0.3),
                  child: const Center(
                    child: GlassPanel(
                      padding: EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          CircularProgressIndicator(),
                          SizedBox(height: 14),
                          Text(
                            'Đang lưu nhật ký và xác thực...',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                          ),
                        ],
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

  Batch? _findBatchById(List<Batch> batches, String? batchId) {
    if (batchId == null || batchId.isEmpty) return null;
    for (final batch in batches) {
      if (batch.batchId == batchId) return batch;
    }
    return null;
  }

  String _labelForAction(String actionType) {
    switch (actionType) {
      case 'SEEDING':
        return 'Gieo hạt';
      case 'FERTILIZING':
        return 'Bón phân';
      case 'WATERING':
        return 'Tưới nước';
      case 'PEST_CONTROL':
        return 'Kiểm soát sâu bệnh';
      case 'HARVESTING':
        return 'Thu hoạch';
      case 'PACKAGING':
        return 'Đóng gói';
      case 'SHIPPING':
        return 'Vận chuyển';
      default:
        return actionType;
    }
  }

  String _shortLabelForAction(String actionType) {
    switch (actionType) {
      case 'SEEDING':
        return 'Gieo hạt';
      case 'FERTILIZING':
        return 'Bón phân';
      case 'WATERING':
        return 'Tưới nước';
      case 'PEST_CONTROL':
        return 'Sâu bệnh';
      case 'HARVESTING':
        return 'Thu hoạch';
      case 'PACKAGING':
        return 'Đóng gói';
      case 'SHIPPING':
        return 'Vận chuyển';
      default:
        return actionType;
    }
  }

  IconData _iconForAction(String actionType) {
    switch (actionType) {
      case 'SEEDING':
        return Icons.spa_outlined;
      case 'FERTILIZING':
        return Icons.science_outlined;
      case 'WATERING':
        return Icons.water_drop_outlined;
      case 'PEST_CONTROL':
        return Icons.shield_outlined;
      case 'HARVESTING':
        return Icons.agriculture_outlined;
      case 'PACKAGING':
        return Icons.inventory_2_outlined;
      case 'SHIPPING':
        return Icons.local_shipping_outlined;
      default:
        return Icons.timeline_rounded;
    }
  }
}

class _BatchDropdown extends StatelessWidget {
  const _BatchDropdown({
    required this.batches,
    required this.selectedBatchId,
    required this.onChanged,
  });

  final List<Batch> batches;
  final String? selectedBatchId;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    final currentValue = batches.any((item) => item.batchId == selectedBatchId)
        ? selectedBatchId
        : null;

    return DropdownButtonFormField<String>(
      key: ValueKey(currentValue),
      initialValue: currentValue,
      isExpanded: true,
      decoration: const InputDecoration(
        labelText: 'Lô nông sản',
        prefixIcon: Icon(Icons.inventory_2_outlined),
      ),
      items: batches
          .map(
            (batch) => DropdownMenuItem(
              value: batch.batchId,
              child: Text(
                '${batch.productName} (${batch.batchCode.isNotEmpty ? batch.batchCode : batch.batchId})',
                overflow: TextOverflow.ellipsis,
              ),
            ),
          )
          .toList(),
      onChanged: onChanged,
      validator: (value) {
        if (value == null || value.isEmpty) {
          return 'Vui lòng chọn lô nông sản';
        }
        return null;
      },
    );
  }
}
