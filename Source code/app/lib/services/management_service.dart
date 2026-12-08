import 'package:app/core/api_client.dart';
import 'package:dio/dio.dart';

class ManagementService {
  ManagementService({Dio? dio}) : _dio = dio ?? ApiClient.instance.dio;
  final Dio _dio;

  Never _handleError(DioException error, String fallback) {
    final data = error.response?.data;
    if (data is Map<String, dynamic>) {
      final msg = data['msg'] ?? data['message'] ?? data['error'];
      if (msg != null && msg.toString().trim().isNotEmpty) {
        throw Exception(msg.toString());
      }
    }
    if (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout) {
      throw Exception(
        'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng.',
      );
    }
    throw Exception(fallback);
  }

  Future<List<Map<String, dynamic>>> getQualityInspections({
    bool all = false,
  }) async {
    try {
      final endpoint = all
          ? '/quality-inspections'
          : '/quality-inspections/my/inspections';
      final response = await _dio.get(endpoint);
      return _list(response.data, 'inspections');
    } on DioException catch (error) {
      _handleError(error, 'Không tải được danh sách kiểm nghiệm.');
    }
  }

  Future<void> createQualityInspection(Map<String, dynamic> data) async {
    try {
      await _dio.post('/quality-inspections', data: data);
    } on DioException catch (error) {
      _handleError(error, 'Không thể tạo phiếu kiểm nghiệm.');
    }
  }

  Future<List<Map<String, dynamic>>> getFarmingAreas({bool all = false}) async {
    try {
      final endpoint = all ? '/farming-areas' : '/farming-areas/my/areas';
      final response = await _dio.get(endpoint);
      return _list(response.data, 'farmingAreas');
    } on DioException catch (error) {
      _handleError(error, 'Không tải được danh sách vùng trồng.');
    }
  }

  Future<void> createFarmingArea(Map<String, dynamic> data) async {
    try {
      await _dio.post('/farming-areas', data: data);
    } on DioException catch (error) {
      _handleError(error, 'Không thể tạo vùng trồng.');
    }
  }

  Future<void> updateFarmingArea(String id, Map<String, dynamic> data) async {
    try {
      await _dio.patch('/farming-areas/$id', data: data);
    } on DioException catch (error) {
      _handleError(error, 'Không thể cập nhật vùng trồng.');
    }
  }

  Future<List<Map<String, dynamic>>> getCertifications() async {
    try {
      final response = await _dio.get('/certifications');
      return _list(response.data, 'certifications');
    } on DioException catch (error) {
      _handleError(error, 'Không tải được danh sách chứng nhận.');
    }
  }

  Future<void> createCertification(Map<String, dynamic> data) async {
    try {
      await _dio.post('/certifications', data: data);
    } on DioException catch (error) {
      _handleError(error, 'Không thể tạo chứng nhận.');
    }
  }

  List<Map<String, dynamic>> _list(dynamic payload, String key) {
    final raw = payload is Map<String, dynamic>
        ? (payload[key] as List<dynamic>? ?? const [])
        : (payload is List ? payload : const <dynamic>[]);
    return raw.whereType<Map<String, dynamic>>().toList();
  }
}
