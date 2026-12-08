import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/live_camera.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:app/widgets/live_camera_section.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http_parser/http_parser.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

class CameraCenterScreen extends ConsumerStatefulWidget {
  const CameraCenterScreen({super.key, this.initialTask = 'monitor'});

  final String initialTask;

  @override
  ConsumerState<CameraCenterScreen> createState() => _CameraCenterScreenState();
}

class _CameraCenterScreenState extends ConsumerState<CameraCenterScreen> {
  final _picker = ImagePicker();
  List<_CameraRecord> _cameras = const [];
  List<Map<String, dynamic>> _areas = const [];
  List<Map<String, dynamic>> _runs = const [];
  String? _selectedId;
  late String _task;
  bool _loading = true;
  bool _running = false;
  String? _error;
  XFile? _frame;

  _CameraRecord? get _selected {
    if (_cameras.isEmpty) return null;
    return _cameras.firstWhere(
      (camera) => camera.id == _selectedId,
      orElse: () => _cameras.first,
    );
  }

  @override
  void initState() {
    super.initState();
    _task = widget.initialTask;
    _load();
  }

  Future<void> _load() async {
    try {
      final auth = ref.read(authStateProvider);
      final role = (auth?['user']?['role'] ?? auth?['role'] ?? '')
          .toString()
          .toLowerCase();
      final areasPath =
          role == 'farmer' ? '/farming-areas/my/areas' : '/farming-areas';
      final results = await Future.wait([
        ApiClient.instance.dio.get('/cameras'),
        ApiClient.instance.dio.get(areasPath).catchError(
          (_) => Response(
            requestOptions: RequestOptions(path: areasPath),
            data: const {'farmingAreas': []},
          ),
        ),
      ]);
      final raw = (results[0].data['cameras'] as List<dynamic>? ?? const []);
      final cameras = raw
          .whereType<Map<String, dynamic>>()
          .map(_CameraRecord.fromJson)
          .toList();
      final rawAreas =
          (results[1].data['farmingAreas'] as List<dynamic>? ?? const []);
      final areas = rawAreas.whereType<Map<String, dynamic>>().toList();
      if (!mounted) return;
      final preferred =
          cameras.where((c) => c.status == 'online').firstOrNull ??
          cameras.firstOrNull;
      setState(() {
        _cameras = cameras;
        _areas = areas;
        if (_selectedId == null || !cameras.any((c) => c.id == _selectedId)) {
          _selectedId = preferred?.id;
        }
        _loading = false;
        _error = null;
      });
      await _loadRuns();
    } on DioException catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = _message(error);
      });
    }
  }

  Future<void> _loadRuns() async {
    final camera = _selected;
    if (camera == null) return;
    final requestedId = camera.id;
    try {
      final response = await ApiClient.instance.dio.get(
        '/cameras/$requestedId/task-runs',
        queryParameters: {'task': 'plant-disease'},
      );
      if (!mounted || _selectedId != requestedId) return;
      setState(() {
        _runs = (response.data['runs'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList();
      });
    } on DioException catch (error) {
      if (mounted && _selectedId == requestedId) {
        setState(() => _error = _message(error));
      }
    }
  }

  Future<void> _pickFrame(ImageSource source) async {
    try {
      final frame = await _picker.pickImage(
        source: source,
        imageQuality: 90,
        maxWidth: 1920,
      );
      if (frame != null && mounted) setState(() => _frame = frame);
    } catch (error) {
      if (mounted) setState(() => _error = 'Không thể chọn ảnh: $error');
    }
  }

  MediaType _guessImageMediaType(String filename) {
    final ext = filename.split('.').last.toLowerCase();
    if (ext == 'png') return MediaType('image', 'png');
    if (ext == 'webp') return MediaType('image', 'webp');
    return MediaType('image', 'jpeg');
  }

  Future<void> _runDisease() async {
    final camera = _selected;
    if (camera == null) return;
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      final form = FormData();
      if (_frame != null) {
        final bytes = await _frame!.readAsBytes();
        form.files.add(
          MapEntry(
            'image',
            MultipartFile.fromBytes(
              bytes,
              filename: _frame!.name,
              contentType: _guessImageMediaType(_frame!.name),
            ),
          ),
        );
      }
      await ApiClient.instance.dio.post(
        '/cameras/${camera.id}/tasks/plant-disease/run',
        data: form,
        options: Options(
          sendTimeout: const Duration(seconds: 60),
          receiveTimeout: const Duration(seconds: 90),
        ),
      );
      _frame = null;
      await _loadRuns();
    } on DioException catch (error) {
      if (mounted) setState(() => _error = _message(error));
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  Future<void> _delete(_CameraRecord camera) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Xóa camera?'),
        content: Text('Camera “${camera.name}” sẽ bị xóa khỏi hệ thống.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Xóa'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await ApiClient.instance.dio.delete('/cameras/${camera.id}');
      if (!mounted) return;
      setState(() => _selectedId = null);
      await _load();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Đã xóa camera “${camera.name}”.')),
      );
    } on DioException catch (error) {
      if (mounted) setState(() => _error = _message(error));
    }
  }

  Future<void> _edit([_CameraRecord? camera]) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (_) => _CameraEditDialog(
        camera: camera,
        areas: _areas,
        onSubmit: (payload) async {
          if (camera == null) {
            await ApiClient.instance.dio.post('/cameras', data: payload);
          } else {
            await ApiClient.instance.dio.patch(
              '/cameras/${camera.id}',
              data: payload,
            );
          }
        },
        formatError: _message,
      ),
    );
    if (saved != true || !mounted) return;
    await _load();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          camera == null
              ? 'Đã thêm camera mới.'
              : 'Đã cập nhật cấu hình camera.',
        ),
      ),
    );
  }

  String _message(DioException error) {
    final data = error.response?.data;
    if (data is Map<String, dynamic>) {
      final msg = data['msg'] ?? data['message'] ?? data['error'];
      if (msg != null && msg.toString().trim().isNotEmpty) {
        return msg.toString();
      }
    }
    if (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout) {
      return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng.';
    }
    if (error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.sendTimeout) {
      return 'Máy chủ phản hồi quá lâu. Vui lòng thử lại.';
    }
    return 'Có lỗi xảy ra. Vui lòng thử lại.';
  }

  String _statusLabel(String status) {
    switch (status) {
      case 'online':
        return 'Đang hoạt động';
      case 'maintenance':
        return 'Đang bảo trì';
      default:
        return 'Ngoại tuyến';
    }
  }

  Color _statusColor(String status) {
    switch (status) {
      case 'online':
        return AppColors.pine;
      case 'maintenance':
        return AppColors.warning;
      default:
        return AppColors.muted;
    }
  }

  String _formatRunTime(dynamic raw) {
    final text = raw?.toString() ?? '';
    if (text.isEmpty) return '';
    final parsed = DateTime.tryParse(text);
    if (parsed == null) return text;
    return DateFormat('dd/MM/yyyy HH:mm').format(parsed.toLocal());
  }

  @override
  Widget build(BuildContext context) {
    final camera = _selected;
    final latest = _runs.firstOrNull;
    final result = latest?['result'] as Map<String, dynamic>?;
    final top = result?['top_disease'] as Map<String, dynamic>?;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Trung tâm camera'),
        actions: [
          IconButton(
            tooltip: 'Thêm camera',
            onPressed: _areas.isEmpty ? null : () => _edit(),
            icon: const Icon(Icons.add_a_photo_outlined),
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
                    if (_error != null) ...[
                      _BannerBox(
                        message: _error!,
                        color: AppColors.danger,
                        background: AppColors.dangerBg,
                        icon: Icons.error_outline_rounded,
                        onDismiss: () => setState(() => _error = null),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (_areas.isEmpty) ...[
                      _BannerBox(
                        message:
                            'Cần tạo ít nhất một vùng trồng trước khi thêm camera mới.',
                        color: AppColors.warning,
                        background: AppColors.warningBg,
                        icon: Icons.info_outline_rounded,
                        actionLabel: 'Tạo vùng trồng',
                        onAction: () async {
                          await Navigator.pushNamed(
                            context,
                            '${AppRouter.management}?tab=1',
                          );
                          if (mounted) _load();
                        },
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (_cameras.isEmpty)
                      GlassPanel(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 28,
                        ),
                        child: Column(
                          children: [
                            const GlassIconCapsule(
                              icon: Icons.videocam_off_outlined,
                              color: AppColors.muted,
                              size: 56,
                            ),
                            const SizedBox(height: 12),
                            Text(
                              'Chưa có camera nào',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            const SizedBox(height: 6),
                            const Text(
                              'Thêm camera vùng trồng hoặc điện thoại phát trực tiếp để giám sát theo thời gian thực.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: AppColors.muted,
                                fontSize: 13.5,
                              ),
                            ),
                            if (_areas.isNotEmpty) ...[
                              const SizedBox(height: 16),
                              FilledButton.icon(
                                onPressed: () => _edit(),
                                icon: const Icon(Icons.add_rounded),
                                label: const Text('Thêm camera đầu tiên'),
                              ),
                            ],
                          ],
                        ),
                      )
                    else ...[
                      SizedBox(
                        height: MediaQuery.textScalerOf(context)
                            .scale(88)
                            .clamp(88.0, 132.0),
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: _cameras.length,
                          separatorBuilder: (_, _) => const SizedBox(width: 10),
                          itemBuilder: (context, index) {
                            final item = _cameras[index];
                            final selected = item.id == camera?.id;
                            final statusColor = _statusColor(item.status);
                            return Material(
                              color: selected
                                  ? AppColors.moss
                                  : AppColors.surface,
                              borderRadius: BorderRadius.circular(14),
                              child: InkWell(
                                borderRadius: BorderRadius.circular(14),
                                onTap: () async {
                                  if (_selectedId == item.id) return;
                                  setState(() => _selectedId = item.id);
                                  await _loadRuns();
                                },
                                child: Container(
                                  width: 186,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 10,
                                  ),
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(14),
                                    border: Border.all(
                                      color: selected
                                          ? AppColors.pine
                                          : AppColors.border,
                                      width: selected ? 1.5 : 1,
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        item.name,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13.5,
                                          height: 1.25,
                                          color: selected
                                              ? AppColors.forest
                                              : AppColors.ink,
                                        ),
                                      ),
                                      Row(
                                        children: [
                                          Container(
                                            width: 8,
                                            height: 8,
                                            decoration: BoxDecoration(
                                              color: statusColor,
                                              shape: BoxShape.circle,
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                          Expanded(
                                            child: Text(
                                              _statusLabel(item.status),
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w600,
                                                color: statusColor,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                      if (camera != null) ...[
                        const SizedBox(height: 14),
                        GlassPanel(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          camera.name,
                                          style: Theme.of(
                                            context,
                                          ).textTheme.titleMedium,
                                        ),
                                        if (camera.location.isNotEmpty) ...[
                                          const SizedBox(height: 3),
                                          Row(
                                            children: [
                                              const Icon(
                                                Icons.location_on_outlined,
                                                size: 14,
                                                color: AppColors.muted,
                                              ),
                                              const SizedBox(width: 4),
                                              Expanded(
                                                child: Text(
                                                  camera.location,
                                                  style: const TextStyle(
                                                    color: AppColors.muted,
                                                    fontSize: 12.5,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ],
                                        if (camera.sourceType == 'phone' &&
                                            camera.code.isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          InkWell(
                                            borderRadius:
                                                BorderRadius.circular(8),
                                            onTap: () {
                                              Clipboard.setData(
                                                ClipboardData(
                                                  text: camera.code,
                                                ),
                                              );
                                              ScaffoldMessenger.of(
                                                context,
                                              ).showSnackBar(
                                                const SnackBar(
                                                  content: Text(
                                                    'Đã sao chép mã ghép camera.',
                                                  ),
                                                ),
                                              );
                                            },
                                            child: Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 10,
                                                    vertical: 5,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: AppColors.moss,
                                                borderRadius:
                                                    BorderRadius.circular(8),
                                              ),
                                              child: Row(
                                                mainAxisSize: MainAxisSize.min,
                                                children: [
                                                  Text(
                                                    'Mã ghép: ${camera.code}',
                                                    style: const TextStyle(
                                                      color: AppColors.forest,
                                                      fontSize: 12.5,
                                                      fontWeight:
                                                          FontWeight.w700,
                                                    ),
                                                  ),
                                                  const SizedBox(width: 6),
                                                  const Icon(
                                                    Icons.copy_rounded,
                                                    size: 14,
                                                    color: AppColors.forest,
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                  IconButton(
                                    tooltip: 'Cấu hình camera',
                                    onPressed: () => _edit(camera),
                                    icon: const Icon(Icons.settings_outlined),
                                  ),
                                  IconButton(
                                    tooltip: 'Xóa camera',
                                    onPressed: () => _delete(camera),
                                    icon: const Icon(
                                      Icons.delete_outline_rounded,
                                      color: AppColors.danger,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 12),
                              LiveCameraSection(
                                cameras: [camera.asLiveCamera],
                                showHeader: false,
                                embedded: true,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),
                        SegmentedButton<String>(
                          segments: const [
                            ButtonSegment(
                              value: 'monitor',
                              label: Text('Xem trực tiếp'),
                              icon: Icon(Icons.videocam_outlined),
                            ),
                            ButtonSegment(
                              value: 'plant-disease',
                              label: Text('Chẩn đoán AI'),
                              icon: Icon(Icons.eco_outlined),
                            ),
                          ],
                          selected: {_task},
                          onSelectionChanged: (value) =>
                              setState(() => _task = value.first),
                        ),
                        const SizedBox(height: 12),
                        if (_task == 'monitor')
                          const _BannerBox(
                            message:
                                'Chế độ giám sát: chỉ hiển thị hình ảnh từ camera, không gửi khung hình đi phân tích AI.',
                            color: AppColors.forest,
                            background: AppColors.moss,
                            icon: Icons.visibility_outlined,
                          )
                        else ...[
                          GlassPanel(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        onPressed: _running
                                            ? null
                                            : () =>
                                                  _pickFrame(ImageSource.camera),
                                        icon: const Icon(
                                          Icons.photo_camera_outlined,
                                        ),
                                        label: const Text('Chụp ảnh'),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        onPressed: _running
                                            ? null
                                            : () => _pickFrame(
                                                ImageSource.gallery,
                                              ),
                                        icon: const Icon(
                                          Icons.photo_library_outlined,
                                        ),
                                        label: const Text('Chọn ảnh'),
                                      ),
                                    ),
                                  ],
                                ),
                                if (_frame != null) ...[
                                  const SizedBox(height: 10),
                                  InputChip(
                                    avatar: const Icon(
                                      Icons.image_outlined,
                                      size: 16,
                                    ),
                                    label: Text(
                                      _frame!.name,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    onDeleted: _running
                                        ? null
                                        : () => setState(() => _frame = null),
                                  ),
                                ],
                                const SizedBox(height: 10),
                                SizedBox(
                                  width: double.infinity,
                                  child: FilledButton.icon(
                                    onPressed: _running ? null : _runDisease,
                                    icon: _running
                                        ? const SizedBox(
                                            width: 18,
                                            height: 18,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                              color: Colors.white,
                                            ),
                                          )
                                        : const Icon(Icons.science_outlined),
                                    label: Text(
                                      _running
                                          ? 'Đang phân tích...'
                                          : 'Phân tích khung hình',
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          if (top != null) ...[
                            const SizedBox(height: 12),
                            Container(
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: AppColors.moss,
                                borderRadius: BorderRadius.circular(16),
                                border: Border.all(
                                  color: AppColors.pine.withValues(alpha: 0.24),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    top['disease_name']?.toString() ??
                                        'Không xác định',
                                    style: Theme.of(
                                      context,
                                    ).textTheme.titleMedium,
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Độ tin cậy: ${(((top['confidence'] as num?) ?? 0) * 100).toStringAsFixed(1)}%',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.forest,
                                    ),
                                  ),
                                  if ((top['description']?.toString() ?? '')
                                      .isNotEmpty) ...[
                                    const SizedBox(height: 6),
                                    Text(top['description'].toString()),
                                  ],
                                ],
                              ),
                            ),
                          ],
                          const SizedBox(height: 14),
                          Text(
                            'Lịch sử chẩn đoán',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 8),
                          if (_runs.isEmpty)
                            const GlassPanel(
                              padding: EdgeInsets.all(14),
                              child: Text(
                                'Chưa có lượt chẩn đoán nào trên camera này.',
                                style: TextStyle(color: AppColors.muted),
                              ),
                            )
                          else
                            GlassPanel(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 6,
                              ),
                              child: Column(
                                children: [
                                  for (
                                    var i = 0;
                                    i < _runs.take(20).length;
                                    i++
                                  ) ...[
                                    if (i > 0) const Divider(height: 1),
                                    Builder(
                                      builder: (_) {
                                        final run = _runs[i];
                                        final runResult =
                                            run['result']
                                                as Map<String, dynamic>?;
                                        final runTop =
                                            runResult?['top_disease']
                                                as Map<String, dynamic>?;
                                        final ok = run['status'] == 'completed';
                                        return ListTile(
                                          contentPadding: EdgeInsets.zero,
                                          leading: Icon(
                                            ok
                                                ? Icons.check_circle_outline
                                                : Icons.error_outline,
                                            color: ok
                                                ? AppColors.pine
                                                : AppColors.danger,
                                          ),
                                          title: Text(
                                            runTop?['disease_name']
                                                    ?.toString() ??
                                                run['error']?.toString() ??
                                                run['status'].toString(),
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w600,
                                              fontSize: 14,
                                            ),
                                          ),
                                          subtitle: Text(
                                            _formatRunTime(run['createdAt']),
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: AppColors.muted,
                                            ),
                                          ),
                                          trailing: run['confidence'] == null
                                              ? null
                                              : Text(
                                                  '${((run['confidence'] as num) * 100).toStringAsFixed(1)}%',
                                                  style: const TextStyle(
                                                    fontWeight: FontWeight.w700,
                                                    color: AppColors.forest,
                                                  ),
                                                ),
                                        );
                                      },
                                    ),
                                  ],
                                ],
                              ),
                            ),
                        ],
                      ],
                    ],
                  ],
                ),
              ),
      ),
    );
  }
}

class _CameraRecord {
  const _CameraRecord({
    required this.id,
    required this.name,
    required this.code,
    required this.sourceType,
    required this.rawPlaybackUrl,
    required this.playbackUrl,
    required this.rawSnapshotUrl,
    required this.snapshotUrl,
    required this.location,
    required this.enabled,
    required this.status,
    required this.farmingAreaId,
  });

  final String id;
  final String name;
  final String code;
  final String sourceType;
  final String rawPlaybackUrl;
  final String playbackUrl;
  final String rawSnapshotUrl;
  final String snapshotUrl;
  final String location;
  final bool enabled;
  final String status;
  final String farmingAreaId;

  static String _resolveCameraUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty || trimmed.toLowerCase().startsWith('phone://')) {
      return trimmed;
    }
    return resolveMediaUrl(trimmed);
  }

  factory _CameraRecord.fromJson(Map<String, dynamic> json) {
    final sourceType = json['source_type']?.toString() ?? 'mediamtx';
    final rawPlayback = json['playback_url']?.toString() ?? '';
    final effectivePlayback = sourceType == 'mediamtx'
        ? (((json['stream_urls'] as Map<String, dynamic>?)?['hls'] ??
                    json['playback_url'])
                ?.toString() ??
            '')
        : rawPlayback;
    final rawSnapshot = json['snapshot_url']?.toString() ?? '';
    final rawArea = json['farming_area'];
    final farmingAreaId = rawArea is Map<String, dynamic>
        ? (rawArea['_id'] ?? '').toString()
        : (rawArea ?? '').toString();
    return _CameraRecord(
      id: json['_id']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Camera',
      code: json['code']?.toString() ?? '',
      sourceType: sourceType,
      rawPlaybackUrl: rawPlayback,
      playbackUrl: _resolveCameraUrl(effectivePlayback),
      rawSnapshotUrl: rawSnapshot,
      snapshotUrl: _resolveCameraUrl(rawSnapshot),
      location: json['location']?.toString() ?? '',
      enabled: json['is_enabled'] != false,
      status: json['status']?.toString() ?? 'offline',
      farmingAreaId: farmingAreaId,
    );
  }

  LiveCamera get asLiveCamera => LiveCamera(
    id: id,
    name: name,
    streamUrl: playbackUrl,
    location: location,
    isActive: enabled,
    thumbnail: snapshotUrl.isEmpty ? null : snapshotUrl,
  );
}

class _BannerBox extends StatelessWidget {
  const _BannerBox({
    required this.message,
    required this.color,
    required this.background,
    required this.icon,
    this.onDismiss,
    this.actionLabel,
    this.onAction,
  });

  final String message;
  final Color color;
  final Color background;
  final IconData icon;
  final VoidCallback? onDismiss;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withValues(alpha: 0.25)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(icon, color: color, size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  message,
                  style: TextStyle(color: color, fontSize: 13.5, height: 1.4),
                ),
              ),
              if (onDismiss != null)
                IconButton(
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 28,
                    minHeight: 28,
                  ),
                  onPressed: onDismiss,
                  icon: Icon(Icons.close_rounded, color: color, size: 18),
                ),
            ],
          ),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                style: TextButton.styleFrom(
                  foregroundColor: color,
                  visualDensity: VisualDensity.compact,
                ),
                onPressed: onAction,
                child: Text(actionLabel!),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CameraEditDialog extends StatefulWidget {
  const _CameraEditDialog({
    required this.camera,
    required this.areas,
    required this.onSubmit,
    required this.formatError,
  });

  final _CameraRecord? camera;
  final List<Map<String, dynamic>> areas;
  final Future<void> Function(Map<String, dynamic> payload) onSubmit;
  final String Function(DioException error) formatError;

  @override
  State<_CameraEditDialog> createState() => _CameraEditDialogState();
}

class _CameraEditDialogState extends State<_CameraEditDialog> {
  late final TextEditingController _name;
  late final TextEditingController _playback;
  late final TextEditingController _snapshot;
  final _source = TextEditingController();
  late final TextEditingController _location;
  late String _type;
  late bool _enabled;
  late String _farmingAreaId;
  bool _saving = false;
  String? _dialogError;

  @override
  void initState() {
    super.initState();
    final camera = widget.camera;
    _name = TextEditingController(text: camera?.name ?? '');
    _playback = TextEditingController(text: camera?.rawPlaybackUrl ?? '');
    _snapshot = TextEditingController(text: camera?.rawSnapshotUrl ?? '');
    _location = TextEditingController(text: camera?.location ?? '');
    _type = camera?.sourceType ?? 'mediamtx';
    _enabled = camera?.enabled ?? true;
    _farmingAreaId = camera?.farmingAreaId ??
        (widget.areas.isNotEmpty
            ? (widget.areas.first['_id'] ?? '').toString()
            : '');
  }

  @override
  void dispose() {
    _name.dispose();
    _playback.dispose();
    _snapshot.dispose();
    _source.dispose();
    _location.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_saving) return;
    if (_farmingAreaId.isEmpty) {
      setState(() => _dialogError = 'Vui lòng chọn vùng trồng trước khi lưu.');
      return;
    }
    if (_name.text.trim().isEmpty) {
      setState(() => _dialogError = 'Vui lòng nhập tên camera.');
      return;
    }
    final trimmedPlayback = _playback.text.trim();
    final isStalePhonePlayback =
        _type != 'phone' && trimmedPlayback.toLowerCase().startsWith('phone://');
    final effectivePlayback = isStalePhonePlayback ? '' : trimmedPlayback;
    final payload = <String, dynamic>{
      'name': _name.text.trim(),
      'farming_area': _farmingAreaId,
      'source_type': _type,
      if (_type != 'phone') ...{
        if (effectivePlayback.isNotEmpty || _type != 'mediamtx')
          'playback_url': effectivePlayback,
        if (_source.text.trim().isNotEmpty) 'source_url': _source.text.trim(),
        if (_snapshot.text.trim().isNotEmpty || widget.camera != null)
          'snapshot_url': _snapshot.text.trim(),
      },
      'location': _location.text.trim(),
      'is_enabled': _enabled,
    };
    setState(() {
      _saving = true;
      _dialogError = null;
    });
    try {
      await widget.onSubmit(payload);
      if (mounted) Navigator.pop(context, true);
    } on DioException catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _dialogError = widget.formatError(error);
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _dialogError = error.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final validArea = widget.areas.any(
      (a) => (a['_id'] ?? '').toString() == _farmingAreaId,
    );
    return AlertDialog(
      title: Text(widget.camera == null ? 'Thêm camera' : 'Cấu hình camera'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_dialogError != null)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.dangerBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  _dialogError!,
                  style: const TextStyle(
                    color: AppColors.danger,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            DropdownButtonFormField<String>(
              key: ValueKey(_farmingAreaId),
              initialValue: validArea ? _farmingAreaId : null,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Vùng trồng *'),
              items: widget.areas
                  .map(
                    (area) => DropdownMenuItem<String>(
                      value: (area['_id'] ?? '').toString(),
                      child: Text(
                        (area['name'] ?? 'Vùng trồng').toString(),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  )
                  .toList(),
              onChanged: _saving
                  ? null
                  : (value) => setState(() => _farmingAreaId = value ?? ''),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _name,
              enabled: !_saving,
              decoration: const InputDecoration(labelText: 'Tên camera *'),
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: _type,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Loại nguồn'),
              items: const [
                DropdownMenuItem(
                  value: 'mediamtx',
                  child: Text('MediaMTX / RTSP'),
                ),
                DropdownMenuItem(value: 'webrtc', child: Text('WebRTC')),
                DropdownMenuItem(value: 'hls', child: Text('HLS')),
                DropdownMenuItem(value: 'mjpeg', child: Text('MJPEG')),
                DropdownMenuItem(
                  value: 'phone',
                  child: Text('Điện thoại (Camera trực tiếp)'),
                ),
              ],
              onChanged: _saving
                  ? null
                  : (value) {
                      final nextType = value ?? _type;
                      setState(() {
                        _type = nextType;
                        if (nextType != 'phone' &&
                            _playback.text
                                .trim()
                                .toLowerCase()
                                .startsWith('phone://')) {
                          _playback.clear();
                        }
                      });
                    },
            ),
            if (_type != 'phone') ...[
              const SizedBox(height: 10),
              TextField(
                controller: _playback,
                enabled: !_saving,
                decoration: const InputDecoration(labelText: 'Playback URL'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _source,
                enabled: !_saving,
                decoration: const InputDecoration(
                  labelText: 'RTSP / Source URL',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _snapshot,
                enabled: !_saving,
                decoration: const InputDecoration(labelText: 'Snapshot URL'),
              ),
            ],
            const SizedBox(height: 10),
            TextField(
              controller: _location,
              enabled: !_saving,
              decoration: const InputDecoration(labelText: 'Vị trí'),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Camera đang bật'),
              value: _enabled,
              onChanged: _saving
                  ? null
                  : (value) => setState(() => _enabled = value),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context, false),
          child: const Text('Hủy'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Đang lưu...' : 'Lưu'),
        ),
      ],
    );
  }
}
