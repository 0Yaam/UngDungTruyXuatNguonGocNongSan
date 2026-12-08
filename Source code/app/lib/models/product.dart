import 'package:app/core/api_client.dart';
import 'package:app/models/farming_area.dart';
import 'package:app/models/live_camera.dart';
import 'package:app/utils/trace_formatters.dart';

class Product {
  final String id;
  final String? batchCode;
  final String name;
  final String? description;
  final String category;
  final String origin;
  final String type; // Plant | Animal
  final double initialQuantity;
  final double currentQuantity;
  final String unit;
  final List<String> images;
  final List<LiveCamera> liveCameras;
  final String? onChainBatchId;
  final String? batchTxHash;
  final String status; // draft | active | completed | recalled
  final FarmingArea? farmingArea;
  final String? cultivationTime;
  final Map<String, dynamic>? createdBy;
  final DateTime? createdAt;
  final bool isDeleted;
  final DateTime? deletedAt;
  final Map<String, dynamic>? deletedBy;

  Product({
    required this.id,
    this.batchCode,
    required this.name,
    this.description,
    required this.category,
    required this.origin,
    required this.type,
    this.initialQuantity = 0,
    this.currentQuantity = 0,
    this.unit = 'kg',
    required this.images,
    this.liveCameras = const [],
    this.onChainBatchId,
    this.batchTxHash,
    required this.status,
    this.farmingArea,
    this.cultivationTime,
    this.createdBy,
    this.createdAt,
    this.isDeleted = false,
    this.deletedAt,
    this.deletedBy,
  });

  /// `batchId` dùng trên blockchain đang lấy trực tiếp từ `_id`.
  String get batchId => id;

  /// Nhãn hiển thị loại sản phẩm
  String get typeLabel =>
      type.toLowerCase() == 'animal' ? 'Chăn nuôi' : 'Trồng trọt';
  String get typeIcon => type.toLowerCase() == 'animal' ? '🐄' : '🌾';

  /// Nhãn hiển thị trạng thái (đồng bộ với toàn bộ ứng dụng)
  String get statusLabel => productStatusLabel(status);

  /// Tên người tạo
  String get createdByName {
    if (createdBy == null) return 'N/A';
    final first = createdBy!['first_name'] ?? '';
    final last = createdBy!['last_name'] ?? '';
    final full = '$first $last'.trim();
    return full.isEmpty ? 'N/A' : full;
  }

  factory Product.fromJson(Map<String, dynamic> json) => Product(
    id: (json['_id'] ?? '').toString(),
    batchCode: json['batch_code']?.toString(),
    name: (json['name'] ?? '').toString(),
    description: json['description']?.toString(),
    category: json['category']?.toString() ?? '',
    origin: json['origin']?.toString() ?? '',
    type: json['type']?.toString() ?? 'Plant',
    initialQuantity: _numToDouble(json['initial_quantity']),
    currentQuantity: _numToDouble(json['current_quantity']),
    unit: json['unit']?.toString() ?? 'kg',
    images: _parseImages(json['images']),
    liveCameras: (json['live_cameras'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(LiveCamera.fromJson)
        .toList(),
    onChainBatchId: json['onChainBatchId']?.toString(),
    batchTxHash: json['batchTxHash']?.toString(),
    status: json['status']?.toString() ?? 'draft',
    farmingArea: json['farming_area'] is Map<String, dynamic>
        ? FarmingArea.fromJson(json['farming_area'] as Map<String, dynamic>)
        : null,
    cultivationTime: json['cultivation_time']?.toString(),
    createdBy: json['created_by'] is Map<String, dynamic>
        ? json['created_by'] as Map<String, dynamic>
        : null,
    createdAt: json['createdAt'] != null
        ? DateTime.tryParse(json['createdAt'].toString())
        : null,
    isDeleted: json['isDeleted'] == true,
    deletedAt: json['deletedAt'] != null
        ? DateTime.tryParse(json['deletedAt'].toString())
        : null,
    deletedBy: json['deleted_by'] is Map<String, dynamic>
        ? json['deleted_by'] as Map<String, dynamic>
        : null,
  );

  static List<String> _parseImages(dynamic raw) {
    if (raw == null || raw is! List) return [];
    return raw
        .map((e) {
          final path = e is Map
              ? ((e['path'] ?? e['url'])?.toString() ?? '')
              : e.toString();
          return resolveMediaUrl(path);
        })
        .where((s) => s.isNotEmpty)
        .toList();
  }

  static double _numToDouble(dynamic raw) {
    if (raw is num) return raw.toDouble();
    return double.tryParse(raw?.toString() ?? '') ?? 0;
  }
}
