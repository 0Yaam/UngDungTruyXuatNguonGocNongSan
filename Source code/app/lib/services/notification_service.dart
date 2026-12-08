import 'package:app/core/api_client.dart';
import 'package:app/models/notification.dart';
import 'package:dio/dio.dart';

class NotificationService {
  NotificationService({Dio? dio}) : _dio = dio ?? ApiClient.instance.dio;

  final Dio _dio;

  Never _handleDioError(DioException error, String defaultMessage) {
    final responseData = error.response?.data;

    if (responseData is Map<String, dynamic>) {
      final message =
          responseData['msg'] ??
          responseData['message'] ??
          responseData['error'];
      if (message != null && message.toString().trim().isNotEmpty) {
        throw Exception(message.toString());
      }
    }

    if (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout) {
      throw Exception(
        'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng.',
      );
    }

    if (error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.sendTimeout) {
      throw Exception('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    }

    throw Exception(defaultMessage);
  }

  Future<NotificationResponse> getNotifications({
    int page = 1,
    int limit = 20,
  }) async {
    try {
      final res = await _dio.get(
        '/notifications',
        queryParameters: {'page': page, 'limit': limit},
      );

      final data = res.data as Map<String, dynamic>;
      return NotificationResponse.fromJson(data);
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể tải thông báo.');
    }
  }

  Future<int> getUnreadCount() async {
    try {
      final res = await _dio.get('/notifications/unread-count');
      final data = res.data as Map<String, dynamic>;
      return (data['count'] as num?)?.toInt() ?? 0;
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể tải số thông báo chưa đọc.');
    }
  }

  Future<Notification> markAsRead(String notificationId) async {
    try {
      final res = await _dio.patch('/notifications/$notificationId/read');
      final data = res.data as Map<String, dynamic>;
      return Notification.fromJson(
        data['notification'] as Map<String, dynamic>,
      );
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể đánh dấu đã đọc.');
    }
  }

  Future<void> markAllAsRead() async {
    try {
      await _dio.patch('/notifications/read-all');
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể đánh dấu tất cả đã đọc.');
    }
  }

  Future<void> deleteNotification(String notificationId) async {
    try {
      await _dio.delete('/notifications/$notificationId');
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể xóa thông báo.');
    }
  }
}
