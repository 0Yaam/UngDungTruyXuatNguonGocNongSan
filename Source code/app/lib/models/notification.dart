class Notification {
  final String id;
  final String recipient;
  final String title;
  final String message;
  final String type; // info | success | warning | error
  final String category; // product | trace_event | certification | system
  final RelatedEntity? relatedEntity;
  final bool isRead;
  final DateTime createdAt;
  final DateTime updatedAt;

  Notification({
    required this.id,
    required this.recipient,
    required this.title,
    required this.message,
    required this.type,
    required this.category,
    this.relatedEntity,
    required this.isRead,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Notification.fromJson(Map<String, dynamic> json) {
    final createdAt =
        DateTime.tryParse((json['createdAt'] ?? '').toString()) ??
        DateTime.now();
    final updatedAt =
        DateTime.tryParse((json['updatedAt'] ?? '').toString()) ?? createdAt;

    return Notification(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      recipient: json['recipient'] is Map
          ? (json['recipient']['_id'] ?? '').toString()
          : (json['recipient'] ?? '').toString(),
      title: (json['title'] ?? 'Thông báo').toString(),
      message: (json['message'] ?? '').toString(),
      type: (json['type'] ?? 'info').toString(),
      category: (json['category'] ?? 'system').toString(),
      relatedEntity: json['relatedEntity'] is Map<String, dynamic>
          ? RelatedEntity.fromJson(
              json['relatedEntity'] as Map<String, dynamic>,
            )
          : null,
      isRead: json['isRead'] == true,
      createdAt: createdAt,
      updatedAt: updatedAt,
    );
  }

  Notification copyWith({
    String? id,
    String? recipient,
    String? title,
    String? message,
    String? type,
    String? category,
    RelatedEntity? relatedEntity,
    bool? isRead,
    DateTime? createdAt,
    DateTime? updatedAt,
  }) {
    return Notification(
      id: id ?? this.id,
      recipient: recipient ?? this.recipient,
      title: title ?? this.title,
      message: message ?? this.message,
      type: type ?? this.type,
      category: category ?? this.category,
      relatedEntity: relatedEntity ?? this.relatedEntity,
      isRead: isRead ?? this.isRead,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}

class RelatedEntity {
  final String type;
  final String id;

  RelatedEntity({
    required this.type,
    required this.id,
  });

  factory RelatedEntity.fromJson(Map<String, dynamic> json) {
    return RelatedEntity(
      type: json['type'] as String? ?? '',
      id: json['id'] as String? ?? '',
    );
  }
}

class NotificationPagination {
  final int page;
  final int limit;
  final int total;
  final int pages;

  NotificationPagination({
    required this.page,
    required this.limit,
    required this.total,
    required this.pages,
  });

  factory NotificationPagination.fromJson(Map<String, dynamic> json) {
    return NotificationPagination(
      page: (json['page'] as num?)?.toInt() ?? 1,
      limit: (json['limit'] as num?)?.toInt() ?? 20,
      total: (json['total'] as num?)?.toInt() ?? 0,
      pages: (json['pages'] as num?)?.toInt() ?? 1,
    );
  }
}

class NotificationResponse {
  final List<Notification> notifications;
  final NotificationPagination pagination;

  NotificationResponse({
    required this.notifications,
    required this.pagination,
  });

  factory NotificationResponse.fromJson(Map<String, dynamic> json) {
    final list = (json['notifications'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(Notification.fromJson)
        .toList();
    final paginationRaw = json['pagination'];
    return NotificationResponse(
      notifications: list,
      pagination: paginationRaw is Map<String, dynamic>
          ? NotificationPagination.fromJson(paginationRaw)
          : NotificationPagination(
              page: 1,
              limit: list.length,
              total: list.length,
              pages: 1,
            ),
    );
  }
}
