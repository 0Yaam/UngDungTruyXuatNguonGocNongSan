import 'package:app/core/api_client.dart';

class TraceEvent {
  final String id;
  final String product;
  final String batchId;
  final String eventType;
  final String description;
  final Map<String, dynamic>? details;
  final List<String> images;
  final List<String> videos;
  final String? dataHash;
  final String? txHash;
  final int? blockNumber;
  final String onChainStatus; // pending | confirmed | failed | skipped
  final DateTime createdAt;
  final Map<String, dynamic>? recordedBy;

  TraceEvent({
    required this.id,
    required this.product,
    required this.batchId,
    required this.eventType,
    required this.description,
    this.details,
    required this.images,
    this.videos = const [],
    this.dataHash,
    this.txHash,
    this.blockNumber,
    required this.onChainStatus,
    required this.createdAt,
    this.recordedBy,
  });

  factory TraceEvent.fromJson(Map<String, dynamic> json) => TraceEvent(
    id: (json['_id'] ?? '').toString(),
    product: json['product'] is Map
        ? (json['product']['_id'] ?? '').toString()
        : (json['product'] ?? '').toString(),
    batchId: json['batchId']?.toString() ?? '',
    eventType: (json['eventType'] ?? '').toString(),
    description: json['description']?.toString() ?? '',
    details: json['details'] is Map<String, dynamic>
        ? json['details'] as Map<String, dynamic>
        : null,
    images: (json['images'] as List<dynamic>? ?? const [])
        .map((item) {
          final raw = item is Map
              ? (item['path'] ?? item['url'] ?? '').toString()
              : item.toString();
          return resolveMediaUrl(raw);
        })
        .where((item) => item.isNotEmpty)
        .toList(),
    videos: (json['videos'] as List<dynamic>? ?? const [])
        .map((item) {
          final raw = item is Map
              ? (item['path'] ?? item['url'] ?? '').toString()
              : item.toString();
          return resolveMediaUrl(raw);
        })
        .where((item) => item.isNotEmpty)
        .toList(),
    dataHash: json['dataHash']?.toString(),
    txHash: json['txHash']?.toString(),
    blockNumber: json['blockNumber'] is num
        ? (json['blockNumber'] as num).toInt()
        : null,
    onChainStatus: json['onChainStatus']?.toString() ?? 'pending',
    createdAt:
        DateTime.tryParse(json['createdAt']?.toString() ?? '') ??
        DateTime.now(),
    recordedBy: json['recorded_by'] is Map<String, dynamic>
        ? json['recorded_by'] as Map<String, dynamic>
        : null,
  );

  String get eventLabel => _eventLabels[eventType] ?? eventType;

  String get eventIcon => _eventIcons[eventType] ?? '📋';

  /// Tên người ghi nhận
  String get recordedByName {
    if (recordedBy == null) return '';
    final first = recordedBy!['first_name'] ?? '';
    final last = recordedBy!['last_name'] ?? '';
    return '$first $last'.trim();
  }

  static const _eventLabels = {
    'SEEDING': 'Gieo hạt',
    'FERTILIZING': 'Bón phân',
    'WATERING': 'Tưới nước',
    'PEST_CONTROL': 'Kiểm soát sâu bệnh',
    'PESTICIDE': 'Phun thuốc BVTV',
    'HARVESTING': 'Thu hoạch',
    'PROCESSING': 'Chế biến',
    'PACKAGING': 'Đóng gói',
    'SHIPPING': 'Vận chuyển',
    'QUALITY_CHECK': 'Kiểm tra chất lượng',
    'STATUS_UPDATE': 'Cập nhật trạng thái',
  };

  static const _eventIcons = {
    'SEEDING': '🌱',
    'FERTILIZING': '🧪',
    'WATERING': '💧',
    'PEST_CONTROL': '🐛',
    'PESTICIDE': '💊',
    'HARVESTING': '🌾',
    'PROCESSING': '🏭',
    'PACKAGING': '📦',
    'SHIPPING': '🚚',
    'QUALITY_CHECK': '✅',
    'STATUS_UPDATE': '🔄',
  };
}
