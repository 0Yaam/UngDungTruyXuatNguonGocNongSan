import 'package:app/core/api_client.dart';
import 'package:dio/dio.dart';

class AuthService {
  AuthService({Dio? dio}) : _dio = dio ?? ApiClient.instance.dio;

  final Dio _dio;

  Future<Map<String, dynamic>> login(String email, String password) async {
    try {
      final res = await _dio.post(
        '/auth/login',
        data: {'email': email, 'password': password},
      );

      final data = res.data as Map<String, dynamic>;
      ApiClient.instance.setToken(data['token'] as String?);
      return data;
    } on DioException catch (error) {
      _handleDioError(error, 'Đăng nhập thất bại');
    }
  }

  Future<Map<String, dynamic>> register({
    required String firstName,
    required String lastName,
    required String email,
    required String password,
  }) async {
    try {
      final res = await _dio.post(
        '/auth/register',
        data: {
          'first_name': firstName,
          'last_name': lastName,
          'email': email,
          'password': password,
        },
      );

      return res.data as Map<String, dynamic>;
    } on DioException catch (error) {
      _handleDioError(error, 'Đăng ký thất bại');
    }
  }

  Future<String> forgotPassword(String email) async {
    try {
      final res = await _dio.post(
        '/auth/forgot-password',
        data: {'email': email},
      );
      final data = res.data;
      if (data is Map<String, dynamic>) {
        final msg = (data['msg'] ?? data['message'])?.toString().trim();
        if (msg != null && msg.isNotEmpty) return msg;
      }
      return 'Yêu cầu hỗ trợ đặt lại mật khẩu đã được ghi nhận.';
    } on DioException catch (error) {
      _handleDioError(error, 'Gửi yêu cầu đặt lại mật khẩu thất bại');
    }
  }

  Future<Map<String, dynamic>> getProfile() async {
    try {
      final res = await _dio.get('/auth/me');
      final data = res.data as Map<String, dynamic>;
      return (data['user'] as Map<String, dynamic>?) ?? data;
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể tải thông tin tài khoản');
    }
  }

  Future<Map<String, dynamic>> updateProfile({
    required String firstName,
    required String lastName,
    String? phone,
    String? address,
  }) async {
    try {
      final res = await _dio.patch(
        '/users/update',
        data: {
          'first_name': firstName.trim(),
          'last_name': lastName.trim(),
          'phone': (phone ?? '').trim(),
          'address': (address ?? '').trim(),
        },
      );
      final data = res.data as Map<String, dynamic>;
      return (data['user'] as Map<String, dynamic>?) ?? data;
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể cập nhật thông tin tài khoản');
    }
  }

  Future<String> changePassword({
    required String oldPassword,
    required String newPassword,
  }) async {
    try {
      final res = await _dio.post(
        '/auth/change-password',
        data: {
          'oldPassword': oldPassword,
          'newPassword': newPassword,
        },
      );
      final data = res.data;
      if (data is Map<String, dynamic>) {
        final msg = (data['msg'] ?? data['message'])?.toString().trim();
        if (msg != null && msg.isNotEmpty) return msg;
      }
      return 'Đổi mật khẩu thành công.';
    } on DioException catch (error) {
      _handleDioError(error, 'Không thể đổi mật khẩu');
    }
  }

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
        'Không thể kết nối tới máy chủ. Vui lòng kiểm tra lại kết nối mạng.',
      );
    }

    if (error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.sendTimeout) {
      throw Exception('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    }

    throw Exception(defaultMessage);
  }
}
