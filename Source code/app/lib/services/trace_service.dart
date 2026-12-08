import 'package:app/core/api_client.dart';
import 'package:app/models/full_trace.dart';
import 'package:app/models/product.dart';
import 'package:app/models/trace_event.dart';
import 'package:dio/dio.dart';

class _TraceServiceException implements Exception {
  const _TraceServiceException(this.message);

  final String message;

  @override
  String toString() => message;
}

class TraceService {
  TraceService({Dio? dio}) : _dio = dio ?? ApiClient.instance.dio;

  final Dio _dio;

  Never _handleError(DioException error, String fallback) {
    final data = error.response?.data;
    if (data is Map<String, dynamic>) {
      final msg = data['msg'] ?? data['message'] ?? data['error'];
      if (msg != null && msg.toString().trim().isNotEmpty) {
        throw _TraceServiceException(msg.toString());
      }
    }
    if (error.response?.statusCode == 404) {
      throw const _TraceServiceException(
        'Không tìm thấy thông tin truy xuất cho mã này hoặc lô đang ở trạng thái bản nháp.',
      );
    }
    if (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout) {
      throw const _TraceServiceException(
        'Không kết nối được tới máy chủ. Vui lòng kiểm tra lại kết nối.',
      );
    }
    throw _TraceServiceException(fallback);
  }

  Future<FullTrace> getFullTrace(String productId) async {
    try {
      final encoded = Uri.encodeComponent(productId.trim());
      final res = await _dio.get('/public/trace/$encoded');
      final payload = res.data as Map<String, dynamic>;
      final tracePayload = payload['trace'];

      return FullTrace.fromJson(
        tracePayload is Map<String, dynamic> ? tracePayload : payload,
      );
    } on DioException catch (error) {
      _handleError(error, 'Không tải được dữ liệu truy xuất của lô này.');
    }
  }

  Future<Map<String, dynamic>> verifyEvent(String eventId) async {
    try {
      final res = await _dio.get('/trace/verify/$eventId');
      return res.data as Map<String, dynamic>;
    } on DioException catch (error) {
      _handleError(error, 'Không thể xác minh sự kiện trên blockchain.');
    }
  }

  Future<List<Product>> getProducts() async {
    try {
      final res = await _dio.get('/products');
      final payload = res.data;
      final items = payload is List
          ? payload
          : (payload is Map<String, dynamic>
              ? (payload['products'] as List<dynamic>? ?? const [])
              : const <dynamic>[]);

      return items
          .map((e) => Product.fromJson(e as Map<String, dynamic>))
          .toList();
    } on DioException catch (error) {
      _handleError(error, 'Không tải được danh sách nông sản.');
    }
  }

  Future<List<Product>> getPublicProducts({
    String? search,
    int limit = 12,
  }) async {
    try {
      final res = await _dio.get(
        '/public/products',
        queryParameters: {
          if (search != null && search.trim().isNotEmpty) 'q': search.trim(),
          'limit': limit,
        },
      );
      final payload = res.data;
      final items = payload is List
          ? payload
          : (payload is Map<String, dynamic>
              ? (payload['products'] as List<dynamic>? ?? const [])
              : const <dynamic>[]);

      return items
          .whereType<Map<String, dynamic>>()
          .map(Product.fromJson)
          .toList();
    } on DioException catch (error) {
      _handleError(error, 'Không tải được danh sách sản phẩm công khai.');
    }
  }

  Future<TraceEvent> createEvent({
    required String productId,
    required String eventType,
    required String description,
    Map<String, dynamic>? details,
  }) async {
    final data = <String, dynamic>{
      'product': productId,
      'eventType': eventType,
      'description': description,
    };
    if (details != null) {
      data['details'] = details;
    }

    try {
      final res = await _dio.post('/trace/events', data: data);

      final payload = res.data as Map<String, dynamic>;
      final eventPayload = payload['event'] ?? payload['traceEvent'] ?? payload;

      return TraceEvent.fromJson(eventPayload as Map<String, dynamic>);
    } on DioException catch (error) {
      _handleError(error, 'Không thể tạo sự kiện truy xuất.');
    }
  }
}

