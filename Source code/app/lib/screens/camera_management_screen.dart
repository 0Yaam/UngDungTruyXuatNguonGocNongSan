import 'dart:math' as math;

import 'package:app/core/theme.dart';
import 'package:app/models/live_camera.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class CameraManagementScreen extends ConsumerStatefulWidget {
  const CameraManagementScreen({super.key, required this.batchId});

  final String batchId;

  @override
  ConsumerState<CameraManagementScreen> createState() =>
      _CameraManagementScreenState();
}

class _CameraManagementScreenState
    extends ConsumerState<CameraManagementScreen> {
  final List<_CameraForm> _forms = [];
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String _productName = '';

  @override
  void initState() {
    super.initState();
    _loadCameras();
  }

  Future<void> _loadCameras() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final service = ref.read(batchServiceProvider);
      final batch = await service.getTimeline(widget.batchId);
      final cameras = await service.getProductCameras(widget.batchId);

      if (!mounted) return;
      final oldForms = List<_CameraForm>.from(_forms);
      setState(() {
        _productName = batch.productName;
        _forms
          ..clear()
          ..addAll(cameras.map(_CameraForm.fromCamera));
        _loading = false;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) {
        for (final form in oldForms) {
          form.dispose();
        }
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  void _addCamera() {
    setState(() => _forms.add(_CameraForm.empty()));
  }

  void _addPhoneCamera() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    final random = math.Random.secure();
    final code = List.generate(
      8,
      (_) => chars[random.nextInt(chars.length)],
    ).join();
    setState(() => _forms.add(_CameraForm.phone(code)));
  }

  void _removeCamera(int index) {
    FocusScope.of(context).unfocus();
    final removed = _forms[index];
    setState(() => _forms.removeAt(index));
    WidgetsBinding.instance.addPostFrameCallback((_) => removed.dispose());
  }

  Future<void> _save() async {
    if (_saving) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _error = null;
      _saving = true;
    });

    for (final form in _forms) {
      if (form.nameController.text.trim().isEmpty ||
          form.streamUrlController.text.trim().isEmpty) {
        setState(() {
          _error = 'Mỗi camera cần có tên và URL phát trực tiếp.';
          _saving = false;
        });
        return;
      }
    }

    try {
      final cameras = _forms
          .map(
            (form) => LiveCamera(
              id: form.id,
              name: form.nameController.text.trim(),
              streamUrl: form.streamUrlController.text.trim(),
              location: form.locationController.text.trim(),
              isActive: form.isActive,
            ),
          )
          .toList();

      await ref.read(batchServiceProvider).updateProductCameras(
            productId: widget.batchId,
            cameras: cameras,
          );

      ref.invalidate(batchListProvider);
      ref.invalidate(batchTimelineProvider(widget.batchId));
      ref.invalidate(fullTraceProvider(widget.batchId));

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã lưu danh sách camera.')),
      );
      Navigator.pop(context);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Exception: ', '');
        _saving = false;
      });
    }
  }

  @override
  void dispose() {
    for (final form in _forms) {
      form.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Quản lý camera'),
        actions: [
          if (!_loading && !_saving)
            TextButton(
              onPressed: _save,
              child: const Text('Lưu'),
            ),
        ],
      ),
      body: GlassPageBackground(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(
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
                          icon: Icons.videocam_outlined,
                          color: AppColors.pine,
                          size: 40,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                _productName.isEmpty
                                    ? 'Lô nông sản'
                                    : _productName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                  fontSize: 15,
                                  color: AppColors.ink,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${_forms.length} camera • Hiển thị trên trang truy xuất QR',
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
                  const SizedBox(height: 14),
                  if (_error != null) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.dangerBg,
                        borderRadius: BorderRadius.circular(12),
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
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (_forms.isEmpty)
                    GlassPanel(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 26,
                      ),
                      child: Column(
                        children: [
                          const Icon(
                            Icons.videocam_off_outlined,
                            size: 40,
                            color: AppColors.muted,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            'Chưa có camera nào',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Thêm camera URL hoặc ghép điện thoại làm camera để người tra cứu QR xem trực tiếp.',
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
                    ..._forms.asMap().entries.map(
                      (entry) => Padding(
                        key: ValueKey(entry.value),
                        padding: const EdgeInsets.only(bottom: 12),
                        child: _CameraFormCard(
                          index: entry.key,
                          form: entry.value,
                          onRemove: () => _removeCamera(entry.key),
                        ),
                      ),
                    ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _saving ? null : _addCamera,
                          icon: const Icon(Icons.link_rounded),
                          label: const Text('Camera URL'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton.tonalIcon(
                          onPressed: _saving ? null : _addPhoneCamera,
                          icon: const Icon(Icons.phone_android_rounded),
                          label: const Text('Camera ĐT'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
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
                          : const Icon(Icons.save_rounded),
                      label: Text(_saving ? 'Đang lưu...' : 'Lưu camera'),
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

class _CameraForm {
  _CameraForm({
    required this.id,
    required this.nameController,
    required this.locationController,
    required this.streamUrlController,
    required this.isActive,
  });

  final String id;
  final TextEditingController nameController;
  final TextEditingController locationController;
  final TextEditingController streamUrlController;
  bool isActive;

  factory _CameraForm.empty() => _CameraForm(
    id: '',
    nameController: TextEditingController(),
    locationController: TextEditingController(),
    streamUrlController: TextEditingController(),
    isActive: true,
  );

  factory _CameraForm.phone(String code) => _CameraForm(
    id: '',
    nameController: TextEditingController(text: 'Camera điện thoại'),
    locationController: TextEditingController(),
    streamUrlController: TextEditingController(text: 'phone://$code'),
    isActive: true,
  );

  bool get isPhoneCamera =>
      streamUrlController.text.trim().toLowerCase().startsWith('phone://');

  String get pairingCode => isPhoneCamera
      ? streamUrlController.text.trim().substring('phone://'.length).toUpperCase()
      : '';

  factory _CameraForm.fromCamera(LiveCamera camera) => _CameraForm(
    id: camera.id,
    nameController: TextEditingController(text: camera.name),
    locationController: TextEditingController(text: camera.location),
    streamUrlController: TextEditingController(text: camera.streamUrl),
    isActive: camera.isActive,
  );

  void dispose() {
    nameController.dispose();
    locationController.dispose();
    streamUrlController.dispose();
  }
}

class _CameraFormCard extends StatefulWidget {
  const _CameraFormCard({
    required this.index,
    required this.form,
    required this.onRemove,
  });

  final int index;
  final _CameraForm form;
  final VoidCallback onRemove;

  @override
  State<_CameraFormCard> createState() => _CameraFormCardState();
}

class _CameraFormCardState extends State<_CameraFormCard> {
  @override
  Widget build(BuildContext context) {
    final form = widget.form;

    return GlassPanel(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Camera #${widget.index + 1}',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 15.5,
                    color: AppColors.ink,
                  ),
                ),
              ),
              TextButton.icon(
                onPressed: widget.onRemove,
                icon: const Icon(Icons.delete_outline_rounded, size: 18),
                label: const Text('Xóa'),
                style: TextButton.styleFrom(foregroundColor: AppColors.danger),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(
            controller: form.nameController,
            decoration: const InputDecoration(
              labelText: 'Tên camera',
              hintText: 'Ví dụ: Camera nhà kính A',
              prefixIcon: Icon(Icons.videocam_outlined),
            ),
          ),
          const SizedBox(height: 12),
          if (form.isPhoneCamera) ...[
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.moss,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: AppColors.pine.withValues(alpha: 0.25),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Mã ghép điện thoại',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 12.5,
                            color: AppColors.muted,
                          ),
                        ),
                      ),
                      TextButton.icon(
                        onPressed: () {
                          Clipboard.setData(
                            ClipboardData(text: form.pairingCode),
                          );
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Đã sao chép mã ghép điện thoại.'),
                            ),
                          );
                        },
                        icon: const Icon(Icons.copy_rounded, size: 16),
                        label: const Text('Sao chép'),
                        style: TextButton.styleFrom(
                          visualDensity: VisualDensity.compact,
                        ),
                      ),
                    ],
                  ),
                  SelectableText(
                    form.pairingCode,
                    style: const TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 3,
                      color: AppColors.forest,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Mở mục “Điện thoại làm camera” trên thiết bị phát và nhập mã này.',
                    style: TextStyle(fontSize: 12.5, color: AppColors.muted),
                  ),
                ],
              ),
            ),
          ] else
            TextField(
              controller: form.streamUrlController,
              decoration: const InputDecoration(
                labelText: 'URL phát trực tiếp',
                hintText: 'https://... hoặc link YouTube',
                prefixIcon: Icon(Icons.link_rounded),
              ),
              keyboardType: TextInputType.url,
            ),
          const SizedBox(height: 12),
          TextField(
            controller: form.locationController,
            decoration: const InputDecoration(
              labelText: 'Vị trí (tùy chọn)',
              hintText: 'Ví dụ: Khu vực thu hoạch',
              prefixIcon: Icon(Icons.place_outlined),
            ),
          ),
          const SizedBox(height: 6),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Đang hoạt động'),
            subtitle: const Text('Hiển thị trên trang truy xuất'),
            value: form.isActive,
            onChanged: (value) {
              setState(() => form.isActive = value);
            },
          ),
        ],
      ),
    );
  }
}
