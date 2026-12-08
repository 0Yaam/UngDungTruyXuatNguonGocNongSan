import 'package:app/core/api_client.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/providers/providers.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

class ManagementHubScreen extends ConsumerStatefulWidget {
  const ManagementHubScreen({super.key, this.initialTab = 0});
  final int initialTab;

  @override
  ConsumerState<ManagementHubScreen> createState() =>
      _ManagementHubScreenState();
}

class _ManagementHubScreenState extends ConsumerState<ManagementHubScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  bool _loading = true;
  bool _openingQualityForm = false;
  String? _qualityError;
  String? _areasError;
  String? _certificationsError;
  List<Map<String, dynamic>> _quality = [];
  List<Map<String, dynamic>> _areas = [];
  List<Map<String, dynamic>> _certifications = [];

  String _roleFrom(Map<String, dynamic>? auth) =>
      (auth?['user']?['role'] ?? auth?['role'] ?? '').toString().toLowerCase();

  String get _role => _roleFrom(ref.read(authStateProvider));

  @override
  void initState() {
    super.initState();
    final initialIndex = widget.initialTab < 0
        ? 0
        : widget.initialTab > 2
        ? 2
        : widget.initialTab;
    _tabs = TabController(length: 3, vsync: this, initialIndex: initialIndex);
    _tabs.addListener(() {
      if (mounted) setState(() {});
    });
    _load(showSpinner: true);
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _load({bool showSpinner = false}) async {
    if (showSpinner && mounted) {
      setState(() {
        _loading = true;
        _qualityError = null;
        _areasError = null;
        _certificationsError = null;
      });
    }
    final service = ref.read(managementServiceProvider);

    Future<(List<Map<String, dynamic>>, String?)> safeLoad(
      Future<List<Map<String, dynamic>>> Function() fn,
    ) async {
      try {
        return (await fn(), null);
      } catch (err) {
        return (
          const <Map<String, dynamic>>[],
          err.toString().replaceFirst('Exception: ', ''),
        );
      }
    }

    final fetchAll = _role != 'farmer';
    final results = await Future.wait([
      safeLoad(() => service.getQualityInspections(all: fetchAll)),
      safeLoad(() => service.getFarmingAreas(all: fetchAll)),
      safeLoad(service.getCertifications),
    ]);
    if (!mounted) return;
    setState(() {
      _quality = results[0].$1;
      _qualityError = results[0].$2;
      _areas = results[1].$1;
      _areasError = results[1].$2;
      _certifications = results[2].$1;
      _certificationsError = results[2].$2;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final role = _roleFrom(ref.watch(authStateProvider));
    final canCreate =
        role == 'admin' ||
        role == 'manager' ||
        (_tabs.index == 1 && role == 'farmer');
    final canEditArea = const {'admin', 'manager', 'farmer'}.contains(role);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Hồ sơ chất lượng'),
        bottom: TabBar(
          controller: _tabs,
          tabs: const [
            Tab(icon: Icon(Icons.science_outlined), text: 'Kiểm nghiệm'),
            Tab(icon: Icon(Icons.landscape_outlined), text: 'Vùng trồng'),
            Tab(
              icon: Icon(Icons.workspace_premium_outlined),
              text: 'Chứng nhận',
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Tải lại',
            onPressed: _loading ? null : () => _load(showSpinner: true),
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      floatingActionButton: canCreate
          ? FloatingActionButton.extended(
              onPressed: _openingQualityForm ? null : _openCreate,
              icon: const Icon(Icons.add_rounded),
              label: const Text('Thêm mới'),
            )
          : null,
      body: GlassPageBackground(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : TabBarView(
                controller: _tabs,
                children: [
                  _qualityError != null
                      ? _ErrorView(
                          message: _qualityError!,
                          onRetry: () => _load(showSpinner: true),
                        )
                      : _QualityList(items: _quality, onRefresh: _load),
                  _areasError != null
                      ? _ErrorView(
                          message: _areasError!,
                          onRetry: () => _load(showSpinner: true),
                        )
                      : _AreaList(
                          items: _areas,
                          onRefresh: _load,
                          onEdit: canEditArea ? _openAreaForm : null,
                        ),
                  _certificationsError != null
                      ? _ErrorView(
                          message: _certificationsError!,
                          onRetry: () => _load(showSpinner: true),
                        )
                      : _CertificationList(
                          items: _certifications,
                          onRefresh: _load,
                        ),
                ],
              ),
      ),
    );
  }

  void _openCreate() {
    switch (_tabs.index) {
      case 0:
        _openQualityForm();
        break;
      case 1:
        _openAreaForm();
        break;
      case 2:
        _openCertificationForm();
        break;
    }
  }

  Future<void> _openQualityForm() async {
    if (_openingQualityForm) return;
    setState(() => _openingQualityForm = true);
    late final List<Batch> batches;
    try {
      batches = await ref.read(batchServiceProvider).getBatches();
    } catch (error) {
      if (mounted) {
        setState(() => _openingQualityForm = false);
        final message = error.toString().replaceFirst(
          RegExp(r'^Exception:\s*'),
          '',
        );
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              message.isEmpty ? 'Không tải được danh sách lô.' : message,
            ),
            backgroundColor: AppColors.danger,
          ),
        );
      }
      return;
    }
    if (!mounted) return;
    setState(() => _openingQualityForm = false);
    if (batches.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Cần có ít nhất một lô nông sản.')),
      );
      return;
    }
    final saved = await showModalBottomSheet<bool>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => _QualityFormSheet(batches: batches),
    );
    if (saved == true && mounted) _load();
  }

  Future<void> _openAreaForm([Map<String, dynamic>? area]) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => _AreaFormSheet(area: area),
    );
    if (saved == true && mounted) _load();
  }

  Future<void> _openCertificationForm() async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => _CertificationFormSheet(areas: _areas),
    );
    if (saved == true && mounted) _load();
  }
}

class _QualityFormSheet extends ConsumerStatefulWidget {
  const _QualityFormSheet({required this.batches});

  final List<Batch> batches;

  @override
  ConsumerState<_QualityFormSheet> createState() => _QualityFormSheetState();
}

class _QualityFormSheetState extends ConsumerState<_QualityFormSheet> {
  late String _productId;
  String _type = 'GENERAL';
  String _result = 'pending';
  final _report = TextEditingController();
  final _lab = TextEditingController();
  final _summary = TextEditingController();
  late final TextEditingController _sampleDate;

  @override
  void initState() {
    super.initState();
    _productId = widget.batches.first.batchId;
    _sampleDate = TextEditingController(
      text: DateTime.now().toIso8601String().split('T').first,
    );
  }

  @override
  void dispose() {
    _report.dispose();
    _lab.dispose();
    _summary.dispose();
    _sampleDate.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return _FormSheet(
      title: 'Phiếu kiểm nghiệm mới',
      children: [
        DropdownButtonFormField<String>(
          initialValue: _productId,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Lô nông sản'),
          items: widget.batches
              .map(
                (batch) => DropdownMenuItem(
                  value: batch.batchId,
                  child: Text(
                    batch.productName,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              )
              .toList(),
          onChanged: (value) {
            if (value != null) setState(() => _productId = value);
          },
        ),
        TextField(
          controller: _report,
          decoration: const InputDecoration(labelText: 'Số phiếu *'),
        ),
        TextField(
          controller: _lab,
          decoration: const InputDecoration(labelText: 'Đơn vị kiểm nghiệm *'),
        ),
        DropdownButtonFormField<String>(
          initialValue: _type,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Loại kiểm nghiệm'),
          items: const [
            DropdownMenuItem(value: 'GENERAL', child: Text('Tổng hợp')),
            DropdownMenuItem(
              value: 'PESTICIDE_RESIDUE',
              child: Text('Dư lượng thuốc BVTV'),
            ),
            DropdownMenuItem(
              value: 'MICROBIOLOGY',
              child: Text('Vi sinh vật'),
            ),
            DropdownMenuItem(
              value: 'HEAVY_METAL',
              child: Text('Kim loại nặng'),
            ),
            DropdownMenuItem(value: 'NUTRITION', child: Text('Dinh dưỡng')),
          ],
          onChanged: (value) {
            if (value != null) setState(() => _type = value);
          },
        ),
        DropdownButtonFormField<String>(
          initialValue: _result,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Kết luận'),
          items: const [
            DropdownMenuItem(value: 'pending', child: Text('Chờ kết quả')),
            DropdownMenuItem(value: 'passed', child: Text('Đạt yêu cầu')),
            DropdownMenuItem(value: 'failed', child: Text('Không đạt')),
          ],
          onChanged: (value) {
            if (value != null) setState(() => _result = value);
          },
        ),
        TextField(
          controller: _sampleDate,
          readOnly: true,
          decoration: const InputDecoration(
            labelText: 'Ngày lấy mẫu',
            suffixIcon: Icon(Icons.calendar_today_outlined),
          ),
          onTap: () async {
            final date = await showDatePicker(
              context: context,
              firstDate: DateTime(2020),
              lastDate: DateTime(2100),
              initialDate:
                  DateTime.tryParse(_sampleDate.text) ?? DateTime.now(),
            );
            if (date != null && mounted) {
              _sampleDate.text = date.toIso8601String().split('T').first;
            }
          },
        ),
        TextField(
          controller: _summary,
          maxLines: 3,
          decoration: const InputDecoration(labelText: 'Tóm tắt kết quả'),
        ),
      ],
      onSave: () async {
        if (_report.text.trim().isEmpty || _lab.text.trim().isEmpty) {
          throw Exception('Vui lòng nhập đầy đủ số phiếu và đơn vị kiểm nghiệm.');
        }
        await ref.read(managementServiceProvider).createQualityInspection({
          'product': _productId,
          'report_number': _report.text.trim(),
          'laboratory': _lab.text.trim(),
          'inspection_type': _type,
          'result': _result,
          'sample_date': _sampleDate.text,
          'summary': _summary.text.trim(),
        });
        if (context.mounted) Navigator.pop(context, true);
      },
    );
  }
}

class _AreaFormSheet extends ConsumerStatefulWidget {
  const _AreaFormSheet({this.area});

  final Map<String, dynamic>? area;

  @override
  ConsumerState<_AreaFormSheet> createState() => _AreaFormSheetState();
}

class _AreaFormSheetState extends ConsumerState<_AreaFormSheet> {
  late final TextEditingController _name;
  late final TextEditingController _address;
  late final TextEditingController _size;
  late final TextEditingController _description;
  late String _status;

  @override
  void initState() {
    super.initState();
    final area = widget.area;
    _name = TextEditingController(text: area?['name']?.toString() ?? '');
    _address = TextEditingController(text: area?['address']?.toString() ?? '');
    _size = TextEditingController(text: area?['area_size']?.toString() ?? '');
    _description = TextEditingController(
      text: area?['description']?.toString() ?? '',
    );
    _status = (area?['status']?.toString() == 'inactive')
        ? 'inactive'
        : 'active';
  }

  @override
  void dispose() {
    _name.dispose();
    _address.dispose();
    _size.dispose();
    _description.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final area = widget.area;
    return _FormSheet(
      title: area == null ? 'Thêm vùng trồng' : 'Cập nhật vùng trồng',
      children: [
        TextField(
          controller: _name,
          decoration: const InputDecoration(labelText: 'Tên vùng *'),
        ),
        TextField(
          controller: _address,
          decoration: const InputDecoration(labelText: 'Địa chỉ *'),
        ),
        TextField(
          controller: _size,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(labelText: 'Diện tích (ha)'),
        ),
        DropdownButtonFormField<String>(
          initialValue: _status,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Trạng thái'),
          items: const [
            DropdownMenuItem(value: 'active', child: Text('Đang hoạt động')),
            DropdownMenuItem(value: 'inactive', child: Text('Tạm ngưng')),
          ],
          onChanged: (value) => setState(() => _status = value ?? 'active'),
        ),
        TextField(
          controller: _description,
          maxLines: 2,
          decoration: const InputDecoration(labelText: 'Mô tả'),
        ),
      ],
      onSave: () async {
        if (_name.text.trim().isEmpty || _address.text.trim().isEmpty) {
          throw Exception('Vui lòng nhập tên vùng trồng và địa chỉ.');
        }
        final parsedSize = double.tryParse(
          _size.text.trim().replaceAll(',', '.'),
        );
        if (_size.text.trim().isNotEmpty &&
            (parsedSize == null || parsedSize <= 0)) {
          throw Exception('Diện tích phải là số dương.');
        }
        final data = <String, dynamic>{
          'name': _name.text.trim(),
          'address': _address.text.trim(),
          'status': _status,
          'area_size': ?parsedSize,
          if (area != null || _description.text.trim().isNotEmpty)
            'description': _description.text.trim(),
        };
        if (area == null) {
          await ref.read(managementServiceProvider).createFarmingArea(data);
        } else {
          await ref
              .read(managementServiceProvider)
              .updateFarmingArea(area['_id'].toString(), data);
        }
        if (context.mounted) Navigator.pop(context, true);
      },
    );
  }
}

class _CertificationFormSheet extends ConsumerStatefulWidget {
  const _CertificationFormSheet({required this.areas});

  final List<Map<String, dynamic>> areas;

  @override
  ConsumerState<_CertificationFormSheet> createState() =>
      _CertificationFormSheetState();
}

class _CertificationFormSheetState
    extends ConsumerState<_CertificationFormSheet> {
  final _name = TextEditingController();
  final _authority = TextEditingController();
  final _number = TextEditingController();
  final _documentUrl = TextEditingController();
  late final TextEditingController _issueDate;
  late final TextEditingController _expiryDate;
  String _type = 'VietGAP';
  String _selectedAreaId = '';

  @override
  void initState() {
    super.initState();
    _issueDate = TextEditingController(
      text: DateTime.now().toIso8601String().split('T').first,
    );
    _expiryDate = TextEditingController(
      text: DateTime.now()
          .add(const Duration(days: 365))
          .toIso8601String()
          .split('T')
          .first,
    );
  }

  @override
  void dispose() {
    _name.dispose();
    _authority.dispose();
    _number.dispose();
    _documentUrl.dispose();
    _issueDate.dispose();
    _expiryDate.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return _FormSheet(
      title: 'Thêm chứng nhận',
      children: [
        TextField(
          controller: _name,
          decoration: const InputDecoration(labelText: 'Tên chứng nhận *'),
        ),
        DropdownButtonFormField<String>(
          initialValue: _type,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Loại'),
          items: const [
            DropdownMenuItem(value: 'VietGAP', child: Text('VietGAP')),
            DropdownMenuItem(value: 'GlobalGAP', child: Text('GlobalGAP')),
            DropdownMenuItem(value: 'Organic', child: Text('Hữu cơ (Organic)')),
            DropdownMenuItem(value: 'HACCP', child: Text('HACCP')),
            DropdownMenuItem(value: 'ISO22000', child: Text('ISO 22000')),
            DropdownMenuItem(value: 'Other', child: Text('Khác')),
          ],
          onChanged: (value) {
            if (value != null) setState(() => _type = value);
          },
        ),
        TextField(
          controller: _authority,
          decoration: const InputDecoration(labelText: 'Tổ chức cấp *'),
        ),
        TextField(
          controller: _number,
          decoration: const InputDecoration(labelText: 'Số chứng nhận *'),
        ),
        if (widget.areas.isNotEmpty)
          Builder(
            builder: (_) {
              final seenIds = <String>{};
              final validAreas = <Map<String, dynamic>>[];
              for (final area in widget.areas) {
                final id = (area['_id'] ?? area['id'] ?? '').toString().trim();
                if (id.isNotEmpty && seenIds.add(id)) {
                  validAreas.add(area);
                }
              }
              if (validAreas.isEmpty) return const SizedBox.shrink();
              final currentValue = seenIds.contains(_selectedAreaId)
                  ? _selectedAreaId
                  : '';
              return DropdownButtonFormField<String>(
                initialValue: currentValue,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Vùng trồng áp dụng (tùy chọn)',
                ),
                items: [
                  const DropdownMenuItem(
                    value: '',
                    child: Text('Không gắn vùng trồng'),
                  ),
                  ...validAreas.map((area) {
                    final id = (area['_id'] ?? area['id'] ?? '')
                        .toString()
                        .trim();
                    return DropdownMenuItem(
                      value: id,
                      child: Text(
                        (area['name'] ?? 'Vùng trồng').toString(),
                        overflow: TextOverflow.ellipsis,
                      ),
                    );
                  }),
                ],
                onChanged: (value) =>
                    setState(() => _selectedAreaId = value ?? ''),
              );
            },
          ),
        TextField(
          controller: _documentUrl,
          decoration: const InputDecoration(
            labelText: 'Liên kết tài liệu (tùy chọn)',
            hintText: 'https://... hoặc /uploads/...',
          ),
        ),
        TextField(
          controller: _issueDate,
          readOnly: true,
          decoration: const InputDecoration(
            labelText: 'Ngày cấp (YYYY-MM-DD)',
            suffixIcon: Icon(Icons.calendar_today_outlined),
          ),
          onTap: () async {
            final date = await showDatePicker(
              context: context,
              firstDate: DateTime(2015),
              lastDate: DateTime(2100),
              initialDate:
                  DateTime.tryParse(_issueDate.text) ?? DateTime.now(),
            );
            if (date != null && mounted) {
              _issueDate.text = date.toIso8601String().split('T').first;
            }
          },
        ),
        TextField(
          controller: _expiryDate,
          readOnly: true,
          decoration: const InputDecoration(
            labelText: 'Ngày hết hạn (YYYY-MM-DD)',
            suffixIcon: Icon(Icons.calendar_today_outlined),
          ),
          onTap: () async {
            final date = await showDatePicker(
              context: context,
              firstDate: DateTime(2015),
              lastDate: DateTime(2100),
              initialDate:
                  DateTime.tryParse(_expiryDate.text) ?? DateTime.now(),
            );
            if (date != null && mounted) {
              _expiryDate.text = date.toIso8601String().split('T').first;
            }
          },
        ),
      ],
      onSave: () async {
        if (_name.text.trim().isEmpty ||
            _authority.text.trim().isEmpty ||
            _number.text.trim().isEmpty) {
          throw Exception(
            'Vui lòng nhập đầy đủ tên, tổ chức cấp và số chứng nhận.',
          );
        }
        final issue = DateTime.tryParse(_issueDate.text);
        final expiry = DateTime.tryParse(_expiryDate.text);
        if (issue == null || expiry == null || !expiry.isAfter(issue)) {
          throw Exception('Ngày hết hạn phải sau ngày cấp.');
        }
        final doc = _documentUrl.text.trim();
        if (doc.isNotEmpty &&
            !doc.startsWith('http://') &&
            !doc.startsWith('https://') &&
            !doc.startsWith('/uploads/')) {
          throw Exception(
            'Liên kết tài liệu phải bắt đầu bằng http://, https:// hoặc /uploads/.',
          );
        }
        await ref.read(managementServiceProvider).createCertification({
          'name': _name.text.trim(),
          'type': _type,
          'issuing_authority': _authority.text.trim(),
          'certificate_number': _number.text.trim(),
          'issue_date': _issueDate.text,
          'expiry_date': _expiryDate.text,
          if (_selectedAreaId.isNotEmpty) 'farming_area': _selectedAreaId,
          if (doc.isNotEmpty) 'document_url': doc,
        });
        if (context.mounted) Navigator.pop(context, true);
      },
    );
  }
}

class _QualityList extends StatelessWidget {
  const _QualityList({required this.items, required this.onRefresh});
  final List<Map<String, dynamic>> items;
  final Future<void> Function() onRefresh;
  @override
  Widget build(BuildContext context) => _ListShell(
    title: 'Kết quả kiểm nghiệm',
    count: items.length,
    onRefresh: onRefresh,
    children: items
        .map(
          (item) => _RecordCard(
            icon: Icons.science_outlined,
            title: (item['report_number'] ?? 'Phiếu kiểm nghiệm').toString(),
            subtitle:
                '${item['laboratory'] ?? ''}\n${_productName(item['product'])}',
            status: (item['result'] ?? 'pending').toString(),
            documentUrl: item['document_url']?.toString(),
          ),
        )
        .toList(),
  );
}

class _AreaList extends StatelessWidget {
  const _AreaList({
    required this.items,
    required this.onRefresh,
    this.onEdit,
  });
  final List<Map<String, dynamic>> items;
  final Future<void> Function() onRefresh;
  final ValueChanged<Map<String, dynamic>>? onEdit;
  @override
  Widget build(BuildContext context) => _ListShell(
    title: 'Vùng trồng',
    count: items.length,
    onRefresh: onRefresh,
    children: items.map((item) {
      final areaStatus = (item['status'] ?? 'active').toString();
      final areaSize = item['area_size'];
      final sizeText = areaSize is num
          ? '${formatQuantity(areaSize)} ha'
          : (areaSize != null && areaSize.toString().trim().isNotEmpty
                ? '$areaSize ha'
                : 'Chưa cập nhật diện tích');
      return _RecordCard(
        icon: Icons.landscape_outlined,
        title: (item['name'] ?? 'Vùng trồng').toString(),
        subtitle: '${item['address'] ?? ''}\n$sizeText',
        status: areaStatus,
        trailing: onEdit == null
            ? null
            : IconButton(
                tooltip: 'Chỉnh sửa vùng trồng',
                onPressed: () => onEdit!(item),
                icon: const Icon(Icons.edit_outlined),
              ),
      );
    }).toList(),
  );
}

class _CertificationList extends StatelessWidget {
  const _CertificationList({required this.items, required this.onRefresh});
  final List<Map<String, dynamic>> items;
  final Future<void> Function() onRefresh;
  @override
  Widget build(BuildContext context) => _ListShell(
    title: 'Chứng nhận',
    count: items.length,
    onRefresh: onRefresh,
    children: items.map((item) {
      final effectiveStatus = effectiveCertificationStatus(
        item['status']?.toString(),
        item['expiry_date'],
      );
      final expiry = item['expiry_date'] != null
          ? DateTime.tryParse(item['expiry_date'].toString())
          : null;
      final areaName = item['farming_area'] is Map<String, dynamic>
          ? (item['farming_area']['name'] ?? '').toString().trim()
          : '';
      final lines = <String>[
        (item['issuing_authority'] ?? '').toString().trim(),
        'Số: ${item['certificate_number'] ?? ''}',
        if (areaName.isNotEmpty) 'Vùng trồng: $areaName',
        if (expiry != null) 'HSD: ${DateFormat('dd/MM/yyyy').format(expiry)}',
      ].where((line) => line.isNotEmpty);
      return _RecordCard(
        icon: Icons.workspace_premium_outlined,
        title: (item['name'] ?? item['type'] ?? 'Chứng nhận').toString(),
        subtitle: lines.join('\n'),
        status: effectiveStatus,
        documentUrl: item['document_url']?.toString(),
      );
    }).toList(),
  );
}

class _ListShell extends StatelessWidget {
  const _ListShell({
    required this.title,
    required this.count,
    required this.onRefresh,
    required this.children,
  });
  final String title;
  final int count;
  final Future<void> Function() onRefresh;
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: onRefresh,
    child: ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 96),
      children: [
        Row(
          children: [
            Text(
              '$count hồ sơ',
              style: const TextStyle(
                color: AppColors.muted,
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (children.isEmpty)
          const GlassPanel(
            padding: EdgeInsets.symmetric(horizontal: 18, vertical: 28),
            child: Center(child: Text('Chưa có dữ liệu trong mục này.')),
          )
        else
          ...children.map(
            (child) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: child,
            ),
          ),
      ],
    ),
  );
}

class _RecordCard extends StatelessWidget {
  const _RecordCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.status,
    this.documentUrl,
    this.trailing,
  });
  final IconData icon;
  final String title;
  final String subtitle;
  final String? status;
  final String? documentUrl;
  final Widget? trailing;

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
        const SnackBar(content: Text('Không thể mở tài liệu đính kèm.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = documentUrl?.trim() ?? '';
    final (badgeBg, badgeFg) = _statusColors(status ?? '');

    return GlassPanel(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          GlassIconCapsule(icon: icon, color: AppColors.pine),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 16,
                  ),
                ),
                const SizedBox(height: 4),
                Text(subtitle),
                if (status != null || doc.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (status != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: badgeBg,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            _statusLabel(status!),
                            style: TextStyle(
                              color: badgeFg,
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      if (doc.isNotEmpty)
                        InkWell(
                          onTap: () => _openDocument(context, doc),
                          borderRadius: BorderRadius.circular(999),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.pine.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.open_in_new_rounded,
                                  size: 13,
                                  color: AppColors.pine,
                                ),
                                SizedBox(width: 4),
                                Text(
                                  'Xem tài liệu',
                                  style: TextStyle(
                                    color: AppColors.pine,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

class _FormSheet extends StatefulWidget {
  const _FormSheet({
    required this.title,
    required this.children,
    required this.onSave,
  });
  final String title;
  final List<Widget> children;
  final Future<void> Function() onSave;
  @override
  State<_FormSheet> createState() => _FormSheetState();
}

class _FormSheetState extends State<_FormSheet> {
  bool saving = false;
  String? error;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(
      20,
      12,
      20,
      MediaQuery.viewInsetsOf(context).bottom + 20,
    ),
    child: SafeArea(
      top: false,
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
            Row(
              children: [
                Expanded(
                  child: Text(
                    widget.title,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                IconButton(
                  tooltip: 'Đóng',
                  onPressed: saving ? null : () => Navigator.pop(context),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 12),
            ...widget.children.expand(
              (child) => [child, const SizedBox(height: 12)],
            ),
            if (error != null)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.dangerBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  error!,
                  style: const TextStyle(
                    color: AppColors.danger,
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
              ),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        FocusScope.of(context).unfocus();
                        try {
                          setState(() {
                            saving = true;
                            error = null;
                          });
                          await widget.onSave();
                        } catch (e) {
                          if (mounted) {
                            setState(
                              () => error = e.toString().replaceFirst(
                                'Exception: ',
                                '',
                              ),
                            );
                          }
                        } finally {
                          if (mounted) setState(() => saving = false);
                        }
                      },
                child: Text(saving ? 'Đang lưu...' : 'Lưu thông tin'),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _ErrorView extends StatelessWidget {
  const _ErrorView({required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.error_outline, color: AppColors.danger, size: 42),
          const SizedBox(height: 12),
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 14),
          FilledButton(onPressed: onRetry, child: const Text('Thử lại')),
        ],
      ),
    ),
  );
}

String _productName(dynamic product) => product is Map<String, dynamic>
    ? (product['name'] ?? 'Lô nông sản').toString()
    : 'Lô nông sản';
String _statusLabel(String value) => switch (value.toLowerCase()) {
  'passed' => 'ĐẠT',
  'failed' => 'KHÔNG ĐẠT',
  'pending' => 'CHỜ KẾT QUẢ',
  'valid' => 'CÒN HIỆU LỰC',
  'expired' => 'HẾT HẠN',
  'revoked' => 'ĐÃ THU HỒI',
  'active' => 'ĐANG HOẠT ĐỘNG',
  'inactive' => 'TẠM NGƯNG',
  _ => value.toUpperCase(),
};

(Color, Color) _statusColors(String value) => switch (value.toLowerCase()) {
  'passed' || 'valid' || 'active' => (
    const Color(0xFFDCFCE7),
    const Color(0xFF166534),
  ),
  'failed' || 'revoked' => (
    const Color(0xFFFEE2E2),
    const Color(0xFFB91C1C),
  ),
  'expired' || 'pending' => (
    const Color(0xFFFEF3C7),
    const Color(0xFF92400E),
  ),
  'inactive' => (
    const Color(0xFFE2E8F0),
    const Color(0xFF475569),
  ),
  _ => (
    const Color(0xFFE8F0FF),
    AppColors.pine,
  ),
};
