import 'dart:async';
import 'dart:typed_data';

import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/batch.dart';
import 'package:app/models/disease_detection.dart';
import 'package:app/models/farming_area.dart';
import 'package:app/models/full_trace.dart';
import 'package:app/models/live_camera.dart';
import 'package:app/models/notification.dart' as model;
import 'package:app/models/product.dart';
import 'package:app/models/trace_event.dart';
import 'package:app/providers/providers.dart';
import 'package:app/screens/account_screen.dart';
import 'package:app/screens/add_event_screen.dart';
import 'package:app/screens/camera_center_screen.dart';
import 'package:app/screens/create_product_screen.dart';
import 'package:app/screens/disease_detection_screen.dart';
import 'package:app/screens/edit_product_screen.dart';
import 'package:app/screens/farmer/farmer_dashboard_screen.dart';
import 'package:app/screens/forgot_password_screen.dart';
import 'package:app/screens/login_screen.dart';
import 'package:app/screens/management_hub_screen.dart';
import 'package:app/screens/notifications_screen.dart';
import 'package:app/screens/phone_camera_publisher_screen.dart';
import 'package:app/screens/product_trash_screen.dart';
import 'package:app/screens/register_screen.dart';
import 'package:app/screens/timeline_dashboard_screen.dart';
import 'package:app/screens/trace_timeline_screen.dart';
import 'package:app/screens/welcome_screen.dart';
import 'package:app/services/auth_service.dart';
import 'package:app/services/batch_service.dart';
import 'package:app/services/disease_detection_service.dart';
import 'package:app/services/management_service.dart';
import 'package:app/services/notification_service.dart';
import 'package:app/services/trace_service.dart';
import 'package:app/widgets/app_tab_scaffold.dart';
import 'package:app/widgets/live_camera_section.dart';
import 'package:app/widgets/live_stream_embed.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as imglib;
import 'package:image_picker/image_picker.dart';

class _FakeAuthService extends AuthService {
  String? lastForgotEmail;
  String forgotResponse =
      'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được ghi nhận.';

  @override
  Future<String> forgotPassword(String email) async {
    lastForgotEmail = email;
    return forgotResponse;
  }

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'first_name': 'Quản trị',
    'last_name': 'Demo',
    'email': 'demo.admin@agritrace.vn',
    'role': 'admin',
    'avatar': '/uploads/sample-media/default-avatar.svg',
  };
}

void main() {
  group('Media URL & model edge cases', () {
    test(
      'resolveMediaUrl rewrites localhost API uploads to active host/port while preserving MediaMTX ports',
      () {
        const emulatorApi = 'http://10.0.2.2:5000/api/v1';

        expect(
          resolveMediaUrl(
            'http://localhost:3000/uploads/sample-media/fruit-packaging.png',
            baseUrl: emulatorApi,
          ),
          'http://10.0.2.2:5000/uploads/sample-media/fruit-packaging.png',
        );

        expect(
          resolveMediaUrl(
            'http://127.0.0.1:8888/farm-cam/index.m3u8',
            baseUrl: emulatorApi,
          ),
          'http://10.0.2.2:8888/farm-cam/index.m3u8',
        );

        expect(
          resolveMediaUrl(
            'https://cdn.example.com/photo.jpg',
            baseUrl: emulatorApi,
          ),
          'https://cdn.example.com/photo.jpg',
        );

        expect(resolveMediaUrl('', baseUrl: emulatorApi), '');
        expect(
          resolveMediaUrl('data:image/png;base64,abc', baseUrl: emulatorApi),
          'data:image/png;base64,abc',
        );
      },
    );

    test('LiveCamera preserves phone:// pairing scheme', () {
      final phoneCam = LiveCamera.fromJson({
        '_id': 'cam1',
        'name': 'Điện thoại vườn A',
        'stream_url': 'phone://a7k9m2qp',
        'location': 'Nhà màng 1',
        'is_active': true,
      });

      expect(phoneCam.isPhoneCamera, isTrue);
      expect(phoneCam.pairingCode, 'A7K9M2QP');
      expect(phoneCam.streamUrl, 'phone://a7k9m2qp');
    });

    test('FullTrace.fromJson parses quality_inspections and handles null lists', () {
      final trace = FullTrace.fromJson({
        'product': {
          '_id': 'p1',
          'name': 'Dưa lưới Taki',
          'category': 'Trái cây',
          'origin': 'Củ Chi',
          'type': 'Plant',
          'status': 'completed',
          'images': const [],
        },
        'events': null,
        'quality_inspections': [
          {
            'inspection_code': 'KN-2026-005',
            'inspector': 'QUATEST 3',
            'result': 'passed',
            'notes': 'Đạt chuẩn độ ngọt',
          },
        ],
      });

      expect(trace.events, isEmpty);
      expect(trace.qualityInspections, hasLength(1));
      expect(trace.qualityInspections.first['inspection_code'], 'KN-2026-005');
    });
  });

  group('Theme & Widget regressions', () {
    testWidgets(
      'ChoiceChip renders high-contrast dark text when unselected and white when selected',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: appTheme,
            home: Scaffold(
              body: Wrap(
                children: [
                  ChoiceChip(
                    label: const Text('Đang theo dõi (6)'),
                    selected: true,
                    onSelected: (_) {},
                  ),
                  ChoiceChip(
                    label: const Text('Tất cả (10)'),
                    selected: false,
                    onSelected: (_) {},
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final selectedText = tester.element(find.text('Đang theo dõi (6)'));
        final unselectedText = tester.element(find.text('Tất cả (10)'));

        expect(DefaultTextStyle.of(selectedText).style.color, Colors.white);
        expect(DefaultTextStyle.of(unselectedText).style.color, AppColors.ink);
      },
    );

    testWidgets(
      'LiveCameraSection renders image feed with LIVE badge instead of video error',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: appTheme,
            home: const Scaffold(
              body: LiveCameraSection(
                showHeader: false,
                embedded: true,
                cameras: [
                  LiveCamera(
                    id: 'cam-img',
                    name: 'Khu đóng gói',
                    streamUrl: 'http://10.0.2.2:5000/uploads/sample-media/fruit-packaging.png',
                    location: 'Nhà sơ chế',
                    isActive: true,
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pump();

        expect(find.text('LIVE'), findsOneWidget);
        expect(find.text('Nhà sơ chế'), findsNothing);
      },
    );

    testWidgets(
      'AccountScreen falls back to initials for .svg avatar and confirms logout',
      (tester) async {
        final fakeAuth = _FakeAuthService();

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authServiceProvider.overrideWithValue(fakeAuth),
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {
                    'first_name': 'Quản trị',
                    'last_name': 'Demo',
                    'email': 'demo.admin@agritrace.vn',
                    'role': 'admin',
                    'avatar': '/uploads/sample-media/default-avatar.svg',
                  },
                },
              ),
            ],
            child: MaterialApp(theme: appTheme, home: const AccountScreen()),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('QD'), findsOneWidget);
        expect(find.text('Chỉnh sửa hồ sơ'), findsOneWidget);
        expect(find.text('Đổi mật khẩu'), findsOneWidget);

        await tester.scrollUntilVisible(
          find.text('Đăng xuất'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Đăng xuất'));
        await tester.pumpAndSettle();

        expect(find.text('Đăng xuất?'), findsOneWidget);
        expect(find.text('Hủy'), findsOneWidget);
      },
    );

    testWidgets(
      'ForgotPasswordScreen validates email and submits to AuthService.forgotPassword',
      (tester) async {
        final fakeAuth = _FakeAuthService();

        await tester.pumpWidget(
          ProviderScope(
            overrides: [authServiceProvider.overrideWithValue(fakeAuth)],
            child: MaterialApp(
              theme: appTheme,
              home: const ForgotPasswordScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.text('Gửi yêu cầu đặt lại mật khẩu'));
        await tester.pumpAndSettle();
        expect(find.text('Vui lòng nhập email hợp lệ'), findsOneWidget);
        expect(fakeAuth.lastForgotEmail, isNull);

        await tester.enterText(
          find.byType(TextFormField),
          'demo.farmer@agritrace.vn',
        );
        await tester.tap(find.text('Gửi yêu cầu đặt lại mật khẩu'));
        await tester.pumpAndSettle();

        expect(fakeAuth.lastForgotEmail, 'demo.farmer@agritrace.vn');
        expect(find.text(fakeAuth.forgotResponse), findsOneWidget);
      },
    );

    testWidgets('LoginScreen toggles password visibility and validates empty submit', (
      tester,
    ) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(theme: appTheme, home: const LoginScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byTooltip('Hiện mật khẩu'), findsOneWidget);
      await tester.tap(find.byTooltip('Hiện mật khẩu'));
      await tester.pumpAndSettle();
      expect(find.byTooltip('Ẩn mật khẩu'), findsOneWidget);

      await tester.tap(find.widgetWithText(FilledButton, 'Đăng nhập'));
      await tester.pumpAndSettle();
      expect(find.text('Vui lòng nhập email'), findsOneWidget);
      expect(find.text('Mật khẩu tối thiểu 6 ký tự'), findsOneWidget);
    });

    testWidgets(
      'AppTabScaffold adapts tabs for consumer vs farmer roles',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'consumer', 'name': 'Người dùng'},
                },
              ),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const AppTabScaffold(
                selectedTab: AppTab.home,
                child: SizedBox.shrink(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Tra cứu'), findsOneWidget);
        expect(find.text('Nhật ký'), findsNothing);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('farmer-scope'),
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'farmer', 'name': 'Nông dân'},
                },
              ),
              unreadNotificationCountProvider.overrideWith((ref) async => 2),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const AppTabScaffold(
                selectedTab: AppTab.home,
                child: SizedBox.shrink(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Trang chủ'), findsOneWidget);
        expect(find.text('Nhật ký'), findsOneWidget);
        expect(find.text('2'), findsOneWidget);
      },
    );

    testWidgets(
      'Key screens render without RenderFlex overflow on compact 360x640 phone at 1.3x text scale',
      (tester) async {
        tester.view.physicalSize = const Size(360, 640);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        Widget wrap(Widget child) => MediaQuery(
          data: const MediaQueryData(
            size: Size(360, 640),
            textScaler: TextScaler.linear(1.3),
          ),
          child: MaterialApp(theme: appTheme, home: child),
        );

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('scale-welcome'),
            child: wrap(const WelcomeScreen()),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('scale-login'),
            child: wrap(const LoginScreen()),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        final sampleBatch = Batch(
          id: 'b-scale',
          batchId: 'b-scale',
          batchCode: 'DEMO-MANGO-A-2026',
          productName: 'Xoài Cát Chu - Khu A tháng 6',
          productType: 'Plant',
          origin: 'Cái Bè, Tiền Giang',
          description: 'Xoài Cát Chu trồng theo tiêu chuẩn VietGAP.',
          status: 'active',
          initialQuantity: 1000,
          currentQuantity: 760,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('scale-dashboard'),
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'admin', 'name': 'Quản trị Demo'},
                },
              ),
              batchListProvider.overrideWith((ref) async => [sampleBatch]),
              unreadNotificationCountProvider.overrideWith((ref) async => 3),
            ],
            child: wrap(
              const AppTabScaffold(
                selectedTab: AppTab.home,
                child: FarmerDashboardScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('scale-account'),
            overrides: [
              authServiceProvider.overrideWithValue(_FakeAuthService()),
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {
                    'first_name': 'Quản trị',
                    'last_name': 'Demo',
                    'email': 'demo.admin@agritrace.vn',
                    'role': 'admin',
                  },
                },
              ),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: wrap(
              const AppTabScaffold(
                selectedTab: AppTab.account,
                child: AccountScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('Audit & Lifecycle Regressions', () {
    test(
      'TraceService.getPublicProducts sends q query parameter instead of search',
      () async {
        Map<String, dynamic>? capturedQuery;
        final dio = Dio(BaseOptions(baseUrl: 'http://localhost:5000/api/v1'));
        dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              capturedQuery = Map<String, dynamic>.from(options.queryParameters);
              handler.resolve(
                Response(
                  requestOptions: options,
                  statusCode: 200,
                  data: {'products': []},
                ),
              );
            },
          ),
        );
        final service = TraceService(dio: dio);
        await service.getPublicProducts(search: 'Dưa lưới');
        expect(capturedQuery?['q'], 'Dưa lưới');
        expect(capturedQuery?.containsKey('search'), isFalse);
      },
    );

    test(
      'NotificationService returns Vietnamese error on network failure and Notification.fromJson is null-safe',
      () async {
        final dio = Dio(BaseOptions(baseUrl: 'http://localhost:5000/api/v1'));
        dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              handler.reject(
                DioException(
                  requestOptions: options,
                  type: DioExceptionType.connectionError,
                  message: 'SocketException: Connection refused',
                ),
              );
            },
          ),
        );
        final service = NotificationService(dio: dio);
        await expectLater(
          service.getNotifications(),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              allOf(
                contains('Không thể kết nối'),
                isNot(contains('SocketException')),
              ),
            ),
          ),
        );

        final parsed = model.NotificationResponse.fromJson({
          'notifications': [
            {'_id': null, 'title': null, 'createdAt': 'invalid-date'},
          ],
          'pagination': null,
        });
        expect(parsed.notifications, hasLength(1));
        expect(parsed.notifications.first.title, 'Thông báo');
        expect(parsed.pagination.page, 1);
      },
    );

    test(
      'DiseaseDetection.fromJson rewrites localhost upload URLs to emulator base host',
      () {
        final detection = DiseaseDetection.fromJson({
          '_id': 'd-emu',
          'product': {'_id': 'p1', 'name': 'Cà chua'},
          'images': [
            {'path': 'http://localhost:3000/uploads/disease-detections/leaf.jpg'},
          ],
          'candidates': const <Map<String, dynamic>>[],
          'top_disease': {
            'disease_code': 'tomato_healthy',
            'disease_name': 'Cây khỏe mạnh',
            'confidence': 0.9,
            'risk_level': 'low',
            'description': 'Ổn định',
            'recommendations': const <String>[],
          },
        }, mediaBaseUrl: 'http://10.0.2.2:5000/api/v1');

        expect(
          detection.imageUrls.single,
          'http://10.0.2.2:5000/uploads/disease-detections/leaf.jpg',
        );
      },
    );

    test(
      'DiseaseDetectionService UNSUPPORTED_CROP message does not hardcode only 2 crops',
      () async {
        final dio = Dio(BaseOptions(baseUrl: 'http://localhost:5000/api/v1'));
        dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              handler.reject(
                DioException(
                  requestOptions: options,
                  type: DioExceptionType.badResponse,
                  response: Response(
                    requestOptions: options,
                    statusCode: 400,
                    data: {'code': 'UNSUPPORTED_CROP'},
                  ),
                ),
              );
            },
          ),
        );
        final service = DiseaseDetectionService(dio: dio);
        await expectLater(
          service.getCapabilities(productId: 'p1'),
          throwsA(
            isA<DiseaseDetectionServiceException>().having(
              (e) => e.message,
              'message',
              allOf(
                contains('chưa nằm trong danh sách'),
                isNot(contains('chỉ hỗ trợ cà chua và ớt chuông')),
              ),
            ),
          ),
        );
      },
    );

    testWidgets(
      'AccountScreen Edit Profile and Change Password sheets dismiss cleanly while focused',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authServiceProvider.overrideWithValue(_FakeAuthService()),
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {
                    'first_name': 'Quản trị',
                    'last_name': 'Demo',
                    'email': 'demo.admin@agritrace.vn',
                    'role': 'admin',
                  },
                },
              ),
            ],
            child: MaterialApp(theme: appTheme, home: const AccountScreen()),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Sửa'), findsNothing);
        await tester.scrollUntilVisible(
          find.text('Chỉnh sửa hồ sơ'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Chỉnh sửa hồ sơ'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(TextFormField, 'Quản trị'));
        await tester.pump();
        Navigator.of(tester.element(find.text('Lưu thay đổi'))).pop();
        await tester.pump(const Duration(milliseconds: 50));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.scrollUntilVisible(
          find.text('Đổi mật khẩu'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Đổi mật khẩu'));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(TextFormField).first);
        await tester.pump();
        Navigator.of(tester.element(find.text('Cập nhật mật khẩu'))).pop();
        await tester.pump(const Duration(milliseconds: 50));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'ManagementHubScreen Area form sheet dismisses cleanly and partial errors stay visible per tab',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
              managementServiceProvider.overrideWithValue(_StubMgmtService()),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const ManagementHubScreen(initialTab: 1),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Thêm mới'));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(TextField).first);
        await tester.pump();
        Navigator.of(tester.element(find.text('Thêm vùng trồng'))).pop();
        await tester.pump(const Duration(milliseconds: 50));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('partial-error-mgmt'),
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'farmer'}}),
              managementServiceProvider.overrideWithValue(
                _StubMgmtService(failAreas: true),
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const ManagementHubScreen(initialTab: 1),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Không thể kết nối máy chủ vùng trồng.'), findsOneWidget);
        expect(find.text('Thử lại'), findsOneWidget);
      },
    );

    testWidgets(
      'Guest AppTabScaffold and AccountScreen render clean unauthenticated UI without fetching notifications',
      (tester) async {
        var unreadFetched = false;
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => null),
              unreadNotificationCountProvider.overrideWith((ref) async {
                unreadFetched = true;
                return 9;
              }),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const AppTabScaffold(
                selectedTab: AppTab.home,
                child: AccountScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(unreadFetched, isFalse);
        expect(find.text('Bạn chưa đăng nhập'), findsOneWidget);
        expect(find.text('Tra cứu'), findsOneWidget);
        expect(find.text('Nhật ký'), findsNothing);
      },
    );

    testWidgets(
      'FarmerDashboardScreen _WorkflowSheet shows inline error banner and recall warning inside sheet',
      (tester) async {
        final sampleBatch = _auditSampleBatch();
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin', 'name': 'Quản trị Demo'}},
              ),
              batchListProvider.overrideWith((ref) async => [sampleBatch]),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const AppTabScaffold(
                selectedTab: AppTab.home,
                child: FarmerDashboardScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.byTooltip('Tùy chọn lô'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.byTooltip('Tùy chọn lô'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Tùy chọn lô'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Tách, gộp, thu hồi'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Xác nhận'));
        await tester.pumpAndSettle();
        expect(find.text('Số lượng tách phải lớn hơn 0'), findsOneWidget);

        await tester.tap(find.text('Trạng thái'));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(DropdownButtonFormField<String>));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Đã thu hồi').last);
        await tester.pumpAndSettle();
        expect(find.textContaining('thu hồi'), findsWidgets);
      },
    );

    testWidgets(
      'FarmerDashboardScreen KPI Nhật ký replaces route cleanly without leaving a back arrow',
      (tester) async {
        final sampleBatch = _auditSampleBatch();
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin', 'name': 'Quản trị Demo'}},
              ),
              batchListProvider.overrideWith((ref) async => [sampleBatch]),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              onGenerateRoute: AppRouter.generateRoute,
              home: const AppTabScaffold(
                selectedTab: AppTab.home,
                child: FarmerDashboardScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.text('Nhật ký').first);
        await tester.pumpAndSettle();

        expect(find.byType(AddEventScreen), findsOneWidget);
        expect(find.byType(BackButton), findsNothing);
      },
    );

    testWidgets(
      'CreateProductScreen shows empty farming area CTA and validates quantity > 0',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'farmer'}}),
              managementServiceProvider.overrideWithValue(
                _StubMgmtService(emptyAreas: true),
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const CreateProductScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.textContaining('chưa có vùng trồng nào'),
          findsOneWidget,
        );
        expect(find.text('Tạo vùng trồng ngay'), findsOneWidget);

        await tester.enterText(
          find.widgetWithText(TextFormField, 'Tên lô / sản phẩm *'),
          'Xoài kiểm thử',
        );
        final qtyField = find.widgetWithText(
          TextFormField,
          'Số lượng ban đầu *',
        );
        await tester.scrollUntilVisible(
          qtyField,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.enterText(qtyField, '0');
        final submitBtn = find.text('Tạo lô mới');
        await tester.scrollUntilVisible(
          submitBtn,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(submitBtn);
        await tester.pumpAndSettle();

        expect(find.text('Số lượng phải lớn hơn 0'), findsOneWidget);
      },
    );

    testWidgets(
      'TraceTimelineScreen guards empty productId and renders inspection type & document link',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            child: MaterialApp(
              theme: appTheme,
              home: const TraceTimelineScreen(productId: '   '),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Thiếu mã truy xuất'), findsOneWidget);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('trace-inspection-doc'),
            overrides: [
              fullTraceProvider('b1').overrideWith(
                (ref) async => FullTrace(
                  product: Product(
                    id: 'b1',
                    batchCode: 'DL-CUCHI-2610-05',
                    name: 'Dưa lưới Taki',
                    category: 'Trái cây',
                    origin: 'Củ Chi',
                    type: 'Plant',
                    images: const [],
                    status: 'active',
                  ),
                  events: const [],
                  qualityInspections: const [
                    {
                      'report_number': 'KN-2026-005',
                      'laboratory': 'QUATEST 3',
                      'inspection_type': 'pesticide_residue',
                      'result': 'passed',
                      'document_url': '/uploads/reports/kn-005.pdf',
                      'summary': 'Đạt tiêu chuẩn an toàn.',
                    },
                  ],
                ),
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const TraceTimelineScreen(productId: 'b1'),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.text('Xem phiếu kiểm nghiệm'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.textContaining('Dư lượng thuốc BVTV'), findsOneWidget);
        expect(find.text('Xem phiếu kiểm nghiệm'), findsOneWidget);
      },
    );

    test(
      'ApiClient 401 interceptor triggers onUnauthorized once for protected routes and ignores /auth/login',
      () async {
        final originalAdapter = ApiClient.instance.dio.httpClientAdapter;
        final originalHandler = ApiClient.instance.onUnauthorized;
        var unauthorizedCount = 0;

        addTearDown(() {
          ApiClient.instance.dio.httpClientAdapter = originalAdapter;
          ApiClient.instance.onUnauthorized = originalHandler;
          ApiClient.instance.setToken(null);
        });

        ApiClient.instance.dio.httpClientAdapter = _StatusCodeAdapter(401);
        ApiClient.instance.onUnauthorized = () => unauthorizedCount++;
        ApiClient.instance.setToken('active-jwt-token');

        await expectLater(
          ApiClient.instance.dio.post('/auth/login'),
          throwsA(isA<DioException>()),
        );
        expect(unauthorizedCount, 0);

        await expectLater(
          ApiClient.instance.dio.get('/auth/me'),
          throwsA(isA<DioException>()),
        );
        expect(unauthorizedCount, 1);

        // Second 401 after token was cleared must not re-fire onUnauthorized
        await expectLater(
          ApiClient.instance.dio.get('/products'),
          throwsA(isA<DioException>()),
        );
        expect(unauthorizedCount, 1);
      },
    );

    for (final entry in <String, Widget Function()>{
      'RegisterScreen': () =>
          ProviderScope(child: _compactWrap(const RegisterScreen())),
      'ForgotPasswordScreen': () =>
          ProviderScope(child: _compactWrap(const ForgotPasswordScreen())),
      'AddEventScreen': () => ProviderScope(
        overrides: [
          batchListProvider.overrideWith((ref) async => [_auditSampleBatch()]),
        ],
        child: _compactWrap(const AddEventScreen()),
      ),
      'CreateProductScreen': () => ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
          managementServiceProvider.overrideWithValue(_StubMgmtService()),
        ],
        child: _compactWrap(const CreateProductScreen()),
      ),
      'EditProductScreen': () => ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
          managementServiceProvider.overrideWithValue(_StubMgmtService()),
        ],
        child: _compactWrap(EditProductScreen(batch: _auditSampleBatch())),
      ),
      'NotificationsScreen': () => ProviderScope(
        overrides: [
          notificationListProvider.overrideWith(
            (ref) async => model.NotificationResponse(
              notifications: [
                model.Notification(
                  id: 'n1',
                  recipient: 'u1',
                  title: 'Cảnh báo tồn kho lô Xoài Cát Chu sắp hết',
                  message: 'Lô còn dưới 20% tồn kho ban đầu.',
                  type: 'warning',
                  category: 'product',
                  isRead: false,
                  createdAt: DateTime.now(),
                  updatedAt: DateTime.now(),
                ),
              ],
              pagination: model.NotificationPagination(
                page: 1,
                limit: 20,
                total: 1,
                pages: 1,
              ),
            ),
          ),
        ],
        child: _compactWrap(const NotificationsScreen()),
      ),
      'TimelineDashboardScreen': () => ProviderScope(
        overrides: [
          batchTimelineProvider('b1').overrideWith(
            (ref) async => _auditSampleBatch(),
          ),
        ],
        child: _compactWrap(const TimelineDashboardScreen(initialBatchId: 'b1')),
      ),
      'TraceTimelineScreen': () => ProviderScope(
        overrides: [
          fullTraceProvider('b1').overrideWith(
            (ref) async => FullTrace(
              product: Product(
                id: 'b1',
                batchCode: 'DL-CUCHI-2610-05',
                name: 'Dưa lưới Taki ruột cam loại đặc biệt',
                category: 'Trái cây',
                origin: 'Củ Chi, TP.HCM',
                type: 'Plant',
                images: const [],
                status: 'active',
                farmingArea: const FarmingArea(
                  id: 'a1',
                  name: 'Trang trại dưa lưới công nghệ cao Củ Chi',
                  address: 'Xã Tân Thạnh Đông, Củ Chi, TP.HCM',
                  areaSize: 2.5,
                  certifications: [
                    FarmingAreaCertification(
                      name: 'VietGAP Rau Quả',
                      type: 'VietGAP',
                      status: 'valid',
                      certificateNumber: 'VG-2026-01',
                    ),
                  ],
                ),
              ),
              events: [
                TraceEvent(
                  id: 'e1',
                  product: 'b1',
                  batchId: 'b1',
                  eventType: 'HARVESTING',
                  description: 'Thu hoạch đợt 1 đạt chuẩn',
                  images: const [],
                  onChainStatus: 'confirmed',
                  txHash: '0x1234567890abcdef1234567890',
                  createdAt: DateTime(2026, 11, 16),
                ),
              ],
              qualityInspections: const [
                {
                  'report_number': 'KN-2026-005',
                  'laboratory': 'QUATEST 3',
                  'result': 'passed',
                  'summary': 'Không phát hiện dư lượng thuốc BVTV.',
                },
              ],
            ),
          ),
        ],
        child: _compactWrap(const TraceTimelineScreen(productId: 'b1')),
      ),
      'ManagementHubScreen': () => ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
          managementServiceProvider.overrideWithValue(_StubMgmtService()),
        ],
        child: _compactWrap(const ManagementHubScreen()),
      ),
      'DiseaseDetectionScreen': () => ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
          batchServiceProvider.overrideWithValue(_StubBatchService()),
          diseaseDetectionServiceProvider.overrideWithValue(_StubDiseaseService()),
        ],
        child: _compactWrap(const DiseaseDetectionScreen()),
      ),
      'ProductTrashScreen': () => ProviderScope(
        overrides: [
          authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
          batchServiceProvider.overrideWithValue(_StubBatchService()),
        ],
        child: _compactWrap(const ProductTrashScreen()),
      ),
      'LiveCameraSection-multi': () => ProviderScope(
        child: _compactWrap(
          Scaffold(
            body: SingleChildScrollView(
              child: LiveCameraSection(
                cameras: _auditSampleBatch().liveCameras,
              ),
            ),
          ),
        ),
      ),
      'LiveStreamEmbed': () => ProviderScope(
        child: _compactWrap(
          const Scaffold(
            body: AspectRatio(
              aspectRatio: 16 / 9,
              child: LiveStreamEmbed(
                url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              ),
            ),
          ),
        ),
      ),
      'PhoneCameraPublisherScreen': () => ProviderScope(
        child: _compactWrap(const PhoneCameraPublisherScreen()),
      ),
    }.entries) {
      testWidgets('Compact 360x640 @ 1.3x: ${entry.key}', (tester) async {
        tester.view.physicalSize = const Size(360, 640);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });
        await tester.pumpWidget(entry.value());
        await tester.pump(const Duration(milliseconds: 300));
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets(
      'Landscape 640x360 renders Welcome, Login, Dashboard, and Account without overflow',
      (tester) async {
        tester.view.physicalSize = const Size(640, 360);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        Widget landscapeWrap(Widget child) => MediaQuery(
          data: const MediaQueryData(size: Size(640, 360)),
          child: MaterialApp(theme: appTheme, home: child),
        );

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-welcome'),
            child: landscapeWrap(const WelcomeScreen()),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-login'),
            child: landscapeWrap(const LoginScreen()),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-dash'),
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin', 'name': 'Quản trị Demo'}},
              ),
              batchListProvider.overrideWith(
                (ref) async => [_auditSampleBatch()],
              ),
              unreadNotificationCountProvider.overrideWith((ref) async => 1),
            ],
            child: landscapeWrap(
              const AppTabScaffold(
                selectedTab: AppTab.home,
                child: FarmerDashboardScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('Round 2 UX & Deep Flow Regressions', () {
    testWidgets(
      'FarmerDashboardScreen shows multi-unit inventory clearly, opens unit breakdown sheet, and adapts heading by role',
      (tester) async {
        final batches = [
          Batch(
            id: 'b-fruit',
            batchId: 'b-fruit',
            batchCode: 'DL-01',
            productName: 'Dưa lưới Taki',
            productType: 'Dưa lưới',
            origin: 'Củ Chi',
            description: 'Dưa lưới',
            status: 'active',
            initialQuantity: 5000,
            currentQuantity: 4300,
            unit: 'quả',
            qrCodeUrl: '',
            liveCameras: const [],
            events: const [],
          ),
          Batch(
            id: 'b-mango',
            batchId: 'b-mango',
            batchCode: 'XOAI-01',
            productName: 'Xoài Cát Chu',
            productType: 'Xoài',
            origin: 'Tiền Giang',
            description: 'Xoài',
            status: 'active',
            initialQuantity: 1000,
            currentQuantity: 760,
            unit: 'kg',
            qrCodeUrl: '',
            liveCameras: const [],
            events: const [],
          ),
        ];

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin', 'name': 'Quản trị Demo'}},
              ),
              batchListProvider.overrideWith((ref) async => batches),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const Scaffold(body: FarmerDashboardScreen()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('4.300 quả'), findsOneWidget);
        expect(find.text('4.300 quả (+1)'), findsNothing);
        expect(find.text('Tổng tồn\n(+1 đv)'), findsOneWidget);

        await tester.scrollUntilVisible(
          find.text('Danh sách lô nông sản'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Danh sách lô nông sản'), findsOneWidget);
        expect(find.text('Lô nông sản của tôi'), findsNothing);

        await tester.scrollUntilVisible(
          find.text('Tổng tồn\n(+1 đv)'),
          -200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Tổng tồn\n(+1 đv)'));
        await tester.pumpAndSettle();

        expect(find.text('Tổng tồn theo đơn vị'), findsOneWidget);
        expect(find.text('760 kg'), findsOneWidget);
        await tester.tap(find.text('Xem tất cả lô'));
        await tester.pumpAndSettle();
        expect(find.text('Tổng tồn theo đơn vị'), findsNothing);

        // Farmer role sees "Lô nông sản của tôi"
        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('farmer-heading-check'),
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'farmer', 'name': 'Nông hộ A'}},
              ),
              batchListProvider.overrideWith((ref) async => batches),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const Scaffold(body: FarmerDashboardScreen()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.text('Lô nông sản của tôi'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Lô nông sản của tôi'), findsOneWidget);
      },
    );

    testWidgets(
      'AccountScreen removes duplicate AppBar Edit action and adapts batch link label by role',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authServiceProvider.overrideWithValue(_FakeAuthService()),
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {
                    'first_name': 'Quản trị',
                    'last_name': 'Demo',
                    'email': 'demo.admin@agritrace.vn',
                    'role': 'admin',
                  },
                },
              ),
            ],
            child: MaterialApp(theme: appTheme, home: const AccountScreen()),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Sửa'), findsNothing);
        expect(find.text('Chỉnh sửa hồ sơ'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Danh sách lô nông sản'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Danh sách lô nông sản'), findsOneWidget);
        expect(find.text('Lô nông sản của tôi'), findsNothing);
      },
    );

    testWidgets(
      'CreateProductScreen PopScope allows clean back and prompts discard when form is dirty',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
              managementServiceProvider.overrideWithValue(_StubMgmtService()),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: Builder(
                builder: (context) => Scaffold(
                  body: Center(
                    child: FilledButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute<void>(
                          builder: (_) => const CreateProductScreen(),
                        ),
                      ),
                      child: const Text('Open Create'),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );

        // Clean form pops directly without confirmation dialog
        await tester.tap(find.text('Open Create'));
        await tester.pumpAndSettle();
        expect(find.byType(CreateProductScreen), findsOneWidget);

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Hủy tạo lô mới?'), findsNothing);
        expect(find.byType(CreateProductScreen), findsNothing);

        // Dirty form prompts confirmation; "Ở lại" stays, "Rời đi" pops
        await tester.tap(find.text('Open Create'));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.widgetWithText(TextFormField, 'Tên lô / sản phẩm *'),
          'Lô nháp mới',
        );
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();

        expect(find.text('Hủy tạo lô mới?'), findsOneWidget);
        await tester.tap(find.text('Ở lại'));
        await tester.pumpAndSettle();
        expect(find.byType(CreateProductScreen), findsOneWidget);

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Rời đi'));
        await tester.pumpAndSettle();
        expect(find.byType(CreateProductScreen), findsNothing);
      },
    );

    testWidgets(
      'EditProductScreen PopScope guards dropdown changes (category, type, farmingArea) even when text is unchanged',
      (tester) async {
        final batch = Batch(
          id: 'b-edit',
          batchId: 'b-edit',
          batchCode: 'EDIT-01',
          productName: 'Xoài Cát',
          productType: 'Xoài',
          productKind: 'Plant',
          farmingAreaId: 'a1',
          farmingAreaName: 'Vùng Củ Chi',
          origin: 'Củ Chi, TP.HCM',
          description: 'Mô tả ban đầu',
          status: 'active',
          initialQuantity: 500,
          currentQuantity: 500,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
              managementServiceProvider.overrideWithValue(
                _StubMgmtService(includeSecondEmptyAddressArea: true),
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: Builder(
                builder: (context) => Scaffold(
                  body: Center(
                    child: FilledButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute<void>(
                          builder: (_) => EditProductScreen(batch: batch),
                        ),
                      ),
                      child: const Text('Open Edit'),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );

        // Untouched form pops immediately without prompt
        await tester.tap(find.text('Open Edit'));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ các thay đổi?'), findsNothing);
        expect(find.byType(EditProductScreen), findsNothing);

        // Changing ONLY category dropdown triggers discard dialog
        await tester.tap(find.text('Open Edit'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Xoài').first);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Lúa').last);
        await tester.pumpAndSettle();
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ các thay đổi?'), findsOneWidget);
        await tester.tap(find.text('Bỏ thay đổi'));
        await tester.pumpAndSettle();
        expect(find.byType(EditProductScreen), findsNothing);

        // Changing ONLY type dropdown triggers discard dialog
        await tester.tap(find.text('Open Edit'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Cây trồng').first);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Vật nuôi').last);
        await tester.pumpAndSettle();
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ các thay đổi?'), findsOneWidget);
        await tester.tap(find.text('Bỏ thay đổi'));
        await tester.pumpAndSettle();
        expect(find.byType(EditProductScreen), findsNothing);

        // Changing ONLY farmingArea dropdown (to area without address so origin stays identical) triggers discard dialog
        await tester.tap(find.text('Open Edit'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Vùng Củ Chi').first);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Vùng Mở Rộng').last);
        await tester.pumpAndSettle();
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ các thay đổi?'), findsOneWidget);
        await tester.tap(find.text('Ở lại'));
        await tester.pumpAndSettle();
        expect(find.byType(EditProductScreen), findsOneWidget);

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Bỏ thay đổi'));
        await tester.pumpAndSettle();
        expect(find.byType(EditProductScreen), findsNothing);
      },
    );

    testWidgets(
      'AddEventScreen PopScope guards unsaved notes and switching action chips while focused does not crash',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              batchListProvider.overrideWith(
                (ref) async => [_auditSampleBatch()],
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: Builder(
                builder: (context) => Scaffold(
                  body: Center(
                    child: FilledButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute<void>(
                          builder: (_) =>
                              const AddEventScreen(initialBatchId: 'b1'),
                        ),
                      ),
                      child: const Text('Open AddEvent'),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );

        // Untouched screen pops cleanly
        await tester.tap(find.text('Open AddEvent'));
        await tester.pumpAndSettle();
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ nhật ký đang ghi?'), findsNothing);
        expect(find.byType(AddEventScreen), findsNothing);

        // Focus 4th detail field in FERTILIZING, then switch to PACKAGING (2 fields)
        await tester.tap(find.text('Open AddEvent'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(ChoiceChip, 'Bón phân'));
        await tester.pumpAndSettle();
        final methodField = find.widgetWithText(TextFormField, 'Phương pháp');
        await tester.scrollUntilVisible(
          methodField,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(methodField);
        await tester.pumpAndSettle();
        await tester.tap(methodField);
        await tester.pump();
        await tester.enterText(methodField, 'Bón gốc');
        final packChip = find.widgetWithText(ChoiceChip, 'Đóng gói');
        await tester.scrollUntilVisible(
          packChip,
          -200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(packChip);
        await tester.pumpAndSettle();
        await tester.tap(packChip);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        // Entering note triggers discard confirmation on Back
        final noteField = find.widgetWithText(
          TextFormField,
          'Ghi chú chi tiết *',
        );
        await tester.scrollUntilVisible(
          noteField,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(noteField);
        await tester.pumpAndSettle();
        await tester.enterText(noteField, 'Đóng gói đợt 1');
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        expect(find.text('Bỏ nhật ký đang ghi?'), findsOneWidget);

        await tester.tap(find.text('Ở lại'));
        await tester.pumpAndSettle();
        expect(find.byType(AddEventScreen), findsOneWidget);

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Bỏ nhật ký'));
        await tester.pumpAndSettle();
        expect(find.byType(AddEventScreen), findsNothing);
      },
    );

    testWidgets(
      'NotificationsScreen routes consumer vs farmer deep-links properly and rolls back failed delete',
      (tester) async {
        final pushedRoutes = <String>[];
        final fakeNotifService = _StubNotificationService(failDelete: true);
        final notifications = [
          model.Notification(
            id: 'n-prod',
            recipient: 'u1',
            title: 'Cập nhật lô sản phẩm',
            message: 'Lô vừa thêm nhật ký mới.',
            type: 'info',
            category: 'product',
            isRead: false,
            relatedEntity: model.RelatedEntity(type: 'product', id: 'prod-42'),
            createdAt: DateTime.now(),
            updatedAt: DateTime.now(),
          ),
          model.Notification(
            id: 'n-cert',
            recipient: 'u1',
            title: 'Chứng nhận sắp hết hạn',
            message: 'VietGAP còn 15 ngày.',
            type: 'warning',
            category: 'certification',
            isRead: true,
            relatedEntity:
                model.RelatedEntity(type: 'certification', id: 'cert-1'),
            createdAt: DateTime.now(),
            updatedAt: DateTime.now(),
          ),
          model.Notification(
            id: 'n-cam',
            recipient: 'u1',
            title: 'Camera ngoại tuyến',
            message: 'Camera nhà màng 1 mất tín hiệu.',
            type: 'error',
            category: 'system',
            isRead: true,
            relatedEntity: model.RelatedEntity(type: 'camera', id: 'cam-1'),
            createdAt: DateTime.now(),
            updatedAt: DateTime.now(),
          ),
        ];

        Widget buildWithRole(String role) => ProviderScope(
          key: ValueKey('notif-$role'),
          overrides: [
            authStateProvider.overrideWith((ref) => {'user': {'role': role}}),
            notificationServiceProvider.overrideWithValue(fakeNotifService),
            notificationListProvider.overrideWith(
              (ref) async => model.NotificationResponse(
                notifications: notifications,
                pagination: model.NotificationPagination(
                  page: 1,
                  limit: 20,
                  total: notifications.length,
                  pages: 1,
                ),
              ),
            ),
            unreadNotificationCountProvider.overrideWith((ref) async => 1),
          ],
          child: MaterialApp(
            theme: appTheme,
            onGenerateRoute: (settings) {
              pushedRoutes.add(settings.name ?? '');
              return MaterialPageRoute<void>(
                settings: settings,
                builder: (_) => Scaffold(body: Text('Route: ${settings.name}')),
              );
            },
            home: const NotificationsScreen(),
          ),
        );

        // Consumer role -> product goes to /trace, certification & camera do not navigate
        await tester.pumpWidget(buildWithRole('consumer'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Cập nhật lô sản phẩm'));
        await tester.pumpAndSettle();
        expect(pushedRoutes.last, '${AppRouter.trace}?productId=prod-42');
        expect(fakeNotifService.markedReadIds, contains('n-prod'));
        Navigator.of(tester.element(find.textContaining('Route:'))).pop();
        await tester.pumpAndSettle();

        final beforeCert = pushedRoutes.length;
        await tester.tap(find.text('Chứng nhận sắp hết hạn'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Camera ngoại tuyến'));
        await tester.pumpAndSettle();
        expect(pushedRoutes.length, beforeCert);

        // Failed delete rolls back item and displays error SnackBar
        await tester.drag(
          find.text('Camera ngoại tuyến'),
          const Offset(-500, 0),
        );
        await tester.pumpAndSettle();
        expect(find.textContaining('Không thể xóa thông báo'), findsOneWidget);
        expect(find.text('Camera ngoại tuyến'), findsOneWidget);

        // Farmer role -> product goes to /timeline, certification to /management?tab=2, camera to /cameras
        pushedRoutes.clear();
        await tester.pumpWidget(buildWithRole('farmer'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Cập nhật lô sản phẩm'));
        await tester.pumpAndSettle();
        expect(pushedRoutes.last, '${AppRouter.timeline}?batchId=prod-42');
        Navigator.of(tester.element(find.textContaining('Route:'))).pop();
        await tester.pumpAndSettle();

        await tester.tap(find.text('Chứng nhận sắp hết hạn'));
        await tester.pumpAndSettle();
        expect(pushedRoutes.last, '${AppRouter.management}?tab=2');
        Navigator.of(tester.element(find.textContaining('Route:'))).pop();
        await tester.pumpAndSettle();

        await tester.tap(find.text('Camera ngoại tuyến'));
        await tester.pumpAndSettle();
        expect(pushedRoutes.last, AppRouter.cameras);
      },
    );

    test(
      'encodePhoneFrameToJpeg encodes YUV420 (planar & semi-planar), BGRA8888 (padded + offset), downscales >640px, and rejects invalid buffers',
      () {
        // 1. YUV420 planar (uvPixelStride = 1)
        const w = 32;
        const h = 24;
        final yPlane = Uint8List.fromList(List<int>.filled(w * h, 149));
        final uPlane = Uint8List.fromList(
          List<int>.filled((w ~/ 2) * (h ~/ 2), 43),
        );
        final vPlane = Uint8List.fromList(
          List<int>.filled((w ~/ 2) * (h ~/ 2), 21),
        );
        final yuvPlanarJpeg = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: w,
            height: h,
            isBgra: false,
            yBytes: yPlane,
            yRowStride: w,
            uBytes: uPlane,
            vBytes: vPlane,
            uvRowStride: w ~/ 2,
            uvPixelStride: 1,
          ),
        );
        expect(yuvPlanarJpeg, isNotNull);
        expect(yuvPlanarJpeg!.length, greaterThan(2));
        expect(yuvPlanarJpeg[0], 0xFF);
        expect(yuvPlanarJpeg[1], 0xD8);
        final decodedYuv = imglib.decodeJpg(yuvPlanarJpeg);
        expect(decodedYuv, isNotNull);
        expect(decodedYuv!.width, w);
        expect(decodedYuv.height, h);
        final greenPixel = decodedYuv.getPixel(16, 12);
        expect(greenPixel.g, greaterThan(200));
        expect(greenPixel.r, lessThan(40));

        // 2. YUV420 semi-planar (uvPixelStride = 2, Android interleaved UV)
        final interleavedU = Uint8List.fromList(
          List<int>.filled((w ~/ 2) * 2 * (h ~/ 2), 128),
        );
        final interleavedV = Uint8List.fromList(
          List<int>.filled((w ~/ 2) * 2 * (h ~/ 2), 128),
        );
        final yuvSemiJpeg = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: w,
            height: h,
            isBgra: false,
            yBytes: Uint8List.fromList(List<int>.filled(w * h, 235)),
            yRowStride: w,
            uBytes: interleavedU,
            vBytes: interleavedV,
            uvRowStride: w,
            uvPixelStride: 2,
          ),
        );
        expect(yuvSemiJpeg, isNotNull);
        expect(imglib.decodeJpg(yuvSemiJpeg!)?.width, w);

        // 3. BGRA8888 with row padding AND non-zero bytesOffset view (pure red: B=0, G=0, R=255, A=255)
        const bgraW = 16;
        const bgraH = 12;
        const bgraStride = bgraW * 4 + 8; // 8-byte row padding
        const leadingPrefix = 12;
        final backing = Uint8List(leadingPrefix + bgraStride * bgraH);
        for (var row = 0; row < bgraH; row++) {
          for (var col = 0; col < bgraW; col++) {
            final idx = leadingPrefix + row * bgraStride + col * 4;
            backing[idx] = 0; // B
            backing[idx + 1] = 0; // G
            backing[idx + 2] = 255; // R
            backing[idx + 3] = 255; // A
          }
        }
        final bgraView = Uint8List.sublistView(backing, leadingPrefix);
        final bgraJpeg = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: bgraW,
            height: bgraH,
            isBgra: true,
            yBytes: bgraView,
            yRowStride: bgraStride,
          ),
        );
        expect(bgraJpeg, isNotNull);
        final decodedBgra = imglib.decodeJpg(bgraJpeg!);
        expect(decodedBgra, isNotNull);
        expect(decodedBgra!.width, bgraW);
        expect(decodedBgra.height, bgraH);
        final redPixel = decodedBgra.getPixel(8, 6);
        expect(redPixel.r, greaterThan(220));
        expect(redPixel.b, lessThan(30));

        // 4. Oversized frame (>640px) downscales cleanly to 640px wide
        const bigW = 800;
        const bigH = 400;
        final bigBgra = Uint8List(bigW * bigH * 4)..fillRange(0, bigW * bigH * 4, 255);
        final resizedJpeg = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: bigW,
            height: bigH,
            isBgra: true,
            yBytes: bigBgra,
            yRowStride: bigW * 4,
          ),
        );
        expect(resizedJpeg, isNotNull);
        final decodedResized = imglib.decodeJpg(resizedJpeg!);
        expect(decodedResized?.width, 640);
        expect(decodedResized?.height, 320);

        // 5. Invalid / truncated payloads safely return null
        expect(
          encodePhoneFrameToJpeg(
            RawPhoneFramePayload(
              width: 0,
              height: 24,
              isBgra: true,
              yBytes: Uint8List(0),
              yRowStride: 0,
            ),
          ),
          isNull,
        );
        expect(
          encodePhoneFrameToJpeg(
            RawPhoneFramePayload(
              width: 16,
              height: 16,
              isBgra: true,
              yBytes: Uint8List(10),
              yRowStride: 64,
            ),
          ),
          isNull,
        );
        expect(
          encodePhoneFrameToJpeg(
            RawPhoneFramePayload(
              width: 16,
              height: 16,
              isBgra: false,
              yBytes: Uint8List(256),
              yRowStride: 16,
            ),
          ),
          isNull,
        );
      },
    );
  });

  group('Independent Audit & Edge-Case Regressions', () {
    testWidgets(
      'AddEventScreen shows empty-batch guidance and Create CTA when user has 0 batches',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              batchListProvider.overrideWith((ref) async => const []),
            ],
            child: MaterialApp(theme: appTheme, home: const AddEventScreen()),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('Chưa có lô nông sản để ghi nhật ký'),
          findsOneWidget,
        );
        expect(find.text('Tạo lô mới ngay'), findsOneWidget);
        expect(find.text('Lưu nhật ký & ghi blockchain'), findsNothing);
      },
    );

    testWidgets(
      'TimelineDashboardScreen lookup resolves single product name match to batch code on submit',
      (tester) async {
        final pushedRoutes = <String>[];
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              publicProductListProvider.overrideWith(
                (ref) async => [
                  Product(
                    id: 'p-mango',
                    batchCode: 'DEMO-MANGO-A-2026',
                    name: 'Xoài Cát Chu - Khu A tháng 6',
                    category: 'Trái cây',
                    origin: 'Cái Bè, Tiền Giang',
                    type: 'Plant',
                    images: const [],
                    status: 'active',
                  ),
                  Product(
                    id: 'p-melon',
                    batchCode: 'DL-CUCHI-2610-05',
                    name: 'Dưa lưới Taki ruột cam',
                    category: 'Trái cây',
                    origin: 'Củ Chi, TP.HCM',
                    type: 'Plant',
                    images: const [],
                    status: 'completed',
                  ),
                ],
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              onGenerateRoute: (settings) {
                pushedRoutes.add(settings.name ?? '');
                return MaterialPageRoute<void>(
                  settings: settings,
                  builder: (_) =>
                      Scaffold(body: Text('Route: ${settings.name}')),
                );
              },
              home: const TimelineDashboardScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(find.byType(TextField), 'Xoài');
        await tester.pumpAndSettle();
        await tester.tap(find.text('Tra mã lô'));
        await tester.pumpAndSettle();

        expect(
          pushedRoutes.last,
          '${AppRouter.trace}?productId=DEMO-MANGO-A-2026',
        );
      },
    );

    test(
      'TraceService and BatchService URL-encode path identifiers and allow clearing cultivation_time',
      () async {
        final paths = <String>[];
        Map<String, dynamic>? patchBody;
        final dio = Dio(BaseOptions(baseUrl: 'http://localhost:5000/api/v1'));
        dio.interceptors.add(
          InterceptorsWrapper(
            onRequest: (options, handler) {
              paths.add(options.path);
              if (options.method == 'PATCH' &&
                  options.data is Map<String, dynamic>) {
                patchBody = Map<String, dynamic>.from(
                  options.data as Map<String, dynamic>,
                );
              }
              handler.resolve(
                Response(
                  requestOptions: options,
                  statusCode: 200,
                  data: {
                    'product': {
                      '_id': 'p1',
                      'name': 'Xoài',
                      'category': 'Xoài',
                      'origin': 'Tiền Giang',
                      'type': 'Plant',
                      'status': 'active',
                      'images': const [],
                    },
                    'events': const [],
                  },
                ),
              );
            },
          ),
        );

        final traceService = TraceService(dio: dio);
        await traceService.getFullTrace('DL-01/A#2');
        expect(paths.last, '/public/trace/DL-01%2FA%232');

        final batchService = BatchService(dio: dio);
        await batchService.getTimeline('BATCH 1/2');
        expect(paths.last, '/trace/BATCH%201%2F2');

        await batchService.updateProduct(
          productId: 'p1',
          name: 'Xoài',
          category: 'Xoài',
          description: 'Mô tả',
          origin: 'Tiền Giang',
          cultivationTime: '',
          existingImageUrls: const [
            'http://10.0.2.2:5000/uploads/sample.png',
            'https://cdn.example.com/images/mango.jpg',
          ],
        );
        expect(patchBody?['cultivation_time'], '');
        final images = patchBody?['images'] as List<dynamic>?;
        expect(images, hasLength(2));
        expect((images![0] as Map)['path'], '/uploads/sample.png');
        expect(
          (images[1] as Map)['path'],
          'https://cdn.example.com/images/mango.jpg',
        );
      },
    );

    test('Product.statusLabel stays consistent with productStatusLabel across roles', () {
      Product make(String status) => Product(
        id: 'p1',
        name: 'Test',
        category: 'Xoài',
        origin: 'Tiền Giang',
        type: 'Plant',
        images: const [],
        status: status,
      );
      expect(make('active').statusLabel, 'Đang theo dõi');
      expect(make('completed').statusLabel, 'Hoàn thành');
      expect(make('draft').statusLabel, 'Bản nháp');
      expect(make('recalled').statusLabel, 'Đã thu hồi');
    });

    test(
      'encodePhoneFrameToJpeg rotates sensorOrientation (90/180/270) upright and rejects negative/zero UV stride',
      () {
        const w = 32;
        const h = 24;
        final bgra = Uint8List(w * h * 4)..fillRange(0, w * h * 4, 200);

        final rot90 = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: w,
            height: h,
            isBgra: true,
            yBytes: bgra,
            yRowStride: w * 4,
            rotationDegrees: 90,
          ),
        );
        final decoded90 = imglib.decodeJpg(rot90!);
        expect(decoded90?.width, h);
        expect(decoded90?.height, w);

        final rot270 = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: w,
            height: h,
            isBgra: true,
            yBytes: bgra,
            yRowStride: w * 4,
            rotationDegrees: 270,
          ),
        );
        final decoded270 = imglib.decodeJpg(rot270!);
        expect(decoded270?.width, h);
        expect(decoded270?.height, w);

        final rot180 = encodePhoneFrameToJpeg(
          RawPhoneFramePayload(
            width: w,
            height: h,
            isBgra: true,
            yBytes: bgra,
            yRowStride: w * 4,
            rotationDegrees: 180,
          ),
        );
        final decoded180 = imglib.decodeJpg(rot180!);
        expect(decoded180?.width, w);
        expect(decoded180?.height, h);

        // Negative or zero uvRowStride for height > 1 must safely return null (no RangeError)
        expect(
          encodePhoneFrameToJpeg(
            RawPhoneFramePayload(
              width: 16,
              height: 16,
              isBgra: false,
              yBytes: Uint8List(256),
              yRowStride: 16,
              uBytes: Uint8List(64),
              vBytes: Uint8List(64),
              uvRowStride: -8,
              uvPixelStride: 1,
            ),
          ),
          isNull,
        );
        expect(
          encodePhoneFrameToJpeg(
            RawPhoneFramePayload(
              width: 16,
              height: 16,
              isBgra: false,
              yBytes: Uint8List(256),
              yRowStride: 16,
              uBytes: Uint8List(64),
              vBytes: Uint8List(64),
              uvRowStride: 0,
              uvPixelStride: 1,
            ),
          ),
          isNull,
        );
      },
    );

    testWidgets(
      'QR dialogs and CreatedProductSheet render without overflow on landscape 640x360',
      (tester) async {
        tester.view.physicalSize = const Size(640, 360);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        Widget landscapeWrap(Widget child) => MediaQuery(
          data: const MediaQueryData(size: Size(640, 360)),
          child: MaterialApp(theme: appTheme, home: child),
        );

        // 1. TimelineDashboardScreen QR dialog in landscape
        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-qr-timeline'),
            overrides: [
              batchTimelineProvider('b1').overrideWith(
                (ref) async => _auditSampleBatch(),
              ),
            ],
            child: landscapeWrap(
              const TimelineDashboardScreen(initialBatchId: 'b1'),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Xem QR'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.ensureVisible(find.text('Đóng'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Đóng'));
        await tester.pumpAndSettle();

        // 2. TraceTimelineScreen QR dialog in landscape
        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-qr-trace'),
            overrides: [
              fullTraceProvider('b1').overrideWith(
                (ref) async => FullTrace(
                  product: Product(
                    id: 'b1',
                    batchCode: 'DL-CUCHI-2610-05',
                    name: 'Dưa lưới Taki ruột cam loại đặc biệt',
                    category: 'Trái cây',
                    origin: 'Củ Chi, TP.HCM',
                    type: 'Plant',
                    images: const [],
                    status: 'active',
                  ),
                  events: const [],
                ),
              ),
            ],
            child: landscapeWrap(const TraceTimelineScreen(productId: 'b1')),
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Xem mã QR'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.ensureVisible(find.text('Đóng'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Đóng'));
        await tester.pumpAndSettle();

        // 3. CreateProductScreen -> _CreatedProductSheet in landscape
        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('land-created-sheet'),
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
              managementServiceProvider.overrideWithValue(_StubMgmtService()),
              batchServiceProvider.overrideWithValue(_StubBatchService()),
            ],
            child: landscapeWrap(const CreateProductScreen()),
          ),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.widgetWithText(TextFormField, 'Tên lô / sản phẩm *'),
          'Xoài Landscape Test',
        );
        final qtyField = find.widgetWithText(
          TextFormField,
          'Số lượng ban đầu *',
        );
        await tester.scrollUntilVisible(
          qtyField,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.enterText(qtyField, '100');
        final descField = find.widgetWithText(
          TextFormField,
          'Mô tả lô nông sản *',
        );
        await tester.scrollUntilVisible(
          descField,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.enterText(descField, 'Mô tả kiểm thử');
        final submitBtn = find.text('Tạo lô mới');
        await tester.scrollUntilVisible(
          submitBtn,
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(submitBtn);
        await tester.pumpAndSettle();
        expect(find.text('Đã tạo lô mới'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'AccountScreen._refreshProfile does not resurrect auth state if user logs out mid-request',
      (tester) async {
        final completer = Completer<Map<String, dynamic>>();
        final slowAuth = _CompletableAuthService(completer);
        final container = ProviderContainer(
          overrides: [
            authServiceProvider.overrideWithValue(slowAuth),
            authStateProvider.overrideWith(
              (ref) => {
                'user': {
                  'first_name': 'Quản trị',
                  'last_name': 'Demo',
                  'email': 'demo.admin@agritrace.vn',
                  'role': 'admin',
                },
              },
            ),
          ],
        );
        addTearDown(container.dispose);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(theme: appTheme, home: const AccountScreen()),
          ),
        );
        await tester.pump();

        // Simulate logout while getProfile() is still awaiting
        container.read(authStateProvider.notifier).state = null;
        await tester.pump();

        completer.complete({
          'first_name': 'Quản trị',
          'last_name': 'Demo',
          'email': 'demo.admin@agritrace.vn',
          'role': 'admin',
        });
        await tester.pumpAndSettle();

        expect(container.read(authStateProvider), isNull);
        expect(find.text('Bạn chưa đăng nhập'), findsOneWidget);
      },
    );

    testWidgets(
      'ManagementHubScreen certification form ignores malformed empty-id areas and ProductTrashScreen adapts copy for manager',
      (tester) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith((ref) => {'user': {'role': 'admin'}}),
              managementServiceProvider.overrideWithValue(
                _StubMgmtService(includeMalformedAreas: true),
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const ManagementHubScreen(initialTab: 2),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.text('Thêm mới'));
        await tester.pumpAndSettle();
        expect(find.text('Thêm chứng nhận'), findsOneWidget);
        expect(tester.takeException(), isNull);
        Navigator.of(tester.element(find.text('Thêm chứng nhận'))).pop();
        await tester.pumpAndSettle();

        await tester.pumpWidget(
          ProviderScope(
            key: const ValueKey('trash-manager-copy'),
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'manager'}},
              ),
              batchServiceProvider.overrideWithValue(_StubBatchService()),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const ProductTrashScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Xóa hẳn'), findsNothing);
        expect(find.textContaining('xóa vĩnh viễn'), findsNothing);
      },
    );

    testWidgets(
      'CameraCenterScreen keeps direct playback_url for non-mediamtx cameras and clears phone:// when switching source_type',
      (tester) async {
        final previousAdapter = ApiClient.instance.dio.httpClientAdapter;
        Map<String, dynamic>? capturedPatch;
        ApiClient.instance.dio.httpClientAdapter = _CameraCenterStubAdapter(
          onPatch: (data) => capturedPatch = data,
        );
        addTearDown(() {
          ApiClient.instance.dio.httpClientAdapter = previousAdapter;
        });

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin'}},
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const CameraCenterScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Direct MJPEG camera uses its playback_url even if stream_urls is present
        final liveSection = tester.widget<LiveCameraSection>(
          find.byType(LiveCameraSection),
        );
        expect(
          liveSection.cameras.first.streamUrl,
          'http://127.0.0.1:5000/uploads/sample-media/cam.png',
        );

        // Select the phone camera and open edit dialog
        await tester.tap(find.text('Camera ĐT Test'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Cấu hình camera'));
        await tester.pumpAndSettle();

        // Switch source_type from phone -> mjpeg and enter a valid HTTP URL
        await tester.tap(find.text('Điện thoại (Camera trực tiếp)'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('MJPEG').last);
        await tester.pumpAndSettle();

        final urlField = find.widgetWithText(TextField, 'Playback URL');
        expect(tester.widget<TextField>(urlField).controller?.text, '');
        await tester.enterText(urlField, 'https://example.com/live.mjpg');
        await tester.tap(find.text('Lưu'));
        await tester.pumpAndSettle();

        expect(capturedPatch, isNotNull);
        expect(capturedPatch!['source_type'], 'mjpeg');
        expect(capturedPatch!['playback_url'], 'https://example.com/live.mjpg');
        expect(capturedPatch!.containsKey('snapshot_url'), isTrue);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'CameraCenterScreen preserves WebRTC playback_url when editing a mediamtx camera',
      (tester) async {
        final previousAdapter = ApiClient.instance.dio.httpClientAdapter;
        Map<String, dynamic>? capturedPatch;
        ApiClient.instance.dio.httpClientAdapter = _CameraCenterStubAdapter(
          onPatch: (data) => capturedPatch = data,
          includeMediaMtx: true,
        );
        addTearDown(() {
          ApiClient.instance.dio.httpClientAdapter = previousAdapter;
        });

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin'}},
              ),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const CameraCenterScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.text('Camera MediaMTX Test'));
        await tester.pump(const Duration(milliseconds: 200));
        await tester.tap(find.byTooltip('Cấu hình camera'));
        await tester.pump(const Duration(milliseconds: 300));

        final urlField = find.widgetWithText(TextField, 'Playback URL');
        expect(
          tester.widget<TextField>(urlField).controller?.text,
          'http://localhost:8889/greenhouse-1',
        );
        await tester.tap(find.text('Lưu'));
        await tester.pump(const Duration(milliseconds: 300));

        expect(capturedPatch, isNotNull);
        expect(capturedPatch!['source_type'], 'mediamtx');
        expect(
          capturedPatch!['playback_url'],
          'http://localhost:8889/greenhouse-1',
        );
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'FarmerDashboardScreen _WorkflowSheet blocks split/merge for draft batches and defaults to status tab',
      (tester) async {
        final draftBatch = Batch(
          id: 'b-draft',
          batchId: 'b-draft',
          batchCode: 'DRFT-01',
          productName: 'Lô Nháp Thử Nghiệm',
          productType: 'Rau củ',
          origin: 'Đà Lạt',
          description: 'Lô chưa kích hoạt',
          status: 'draft',
          initialQuantity: 50,
          currentQuantity: 50,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );
        final activeBatch = Batch(
          id: 'b-active',
          batchId: 'b-active',
          batchCode: 'ACT-01',
          productName: 'Lô Đang Theo Dõi',
          productType: 'Rau củ',
          origin: 'Đà Lạt',
          description: 'Lô đang hoạt động',
          status: 'active',
          initialQuantity: 50,
          currentQuantity: 50,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {'user': {'role': 'admin', 'name': 'Quản trị Demo'}},
              ),
              batchListProvider.overrideWith(
                (ref) async => [draftBatch, activeBatch],
              ),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: MaterialApp(
              theme: appTheme,
              home: const Scaffold(body: FarmerDashboardScreen()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Open workflow sheet on the draft batch
        await tester.scrollUntilVisible(
          find.byTooltip('Tùy chọn lô'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        final optionBtn = find.byTooltip('Tùy chọn lô').first;
        await tester.ensureVisible(optionBtn);
        await tester.pumpAndSettle();
        await tester.tap(optionBtn);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Tách, gộp, thu hồi'));
        await tester.pumpAndSettle();

        // Should default to Status tab for draft batch (showing status dropdown)
        expect(find.byType(DropdownButtonFormField<String>), findsOneWidget);

        // Switching to Tách must show draft block message
        await tester.tap(find.text('Tách'));
        await tester.pumpAndSettle();
        expect(find.textContaining('bản nháp'), findsOneWidget);

        // Switching to Gộp must also show draft block message
        await tester.tap(find.text('Gộp'));
        await tester.pumpAndSettle();
        expect(find.textContaining('bản nháp'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'TimelineDashboardScreen shows retry button for skipped/failed events and hides for pending or STATUS_UPDATE',
      (tester) async {
        Batch makeBatchWithEvent(String actionType, String status) => Batch(
          id: 'b-retry',
          batchId: 'b-retry',
          batchCode: 'RTY-01',
          productName: 'Lô kiểm thử retry',
          productType: 'Cà chua',
          origin: 'Đà Lạt',
          description: 'Test',
          status: 'active',
          initialQuantity: 50,
          currentQuantity: 50,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: [
            BatchEvent(
              id: 'ev-1',
              actionType: actionType,
              note: 'Sự kiện kiểm thử',
              details: const {},
              imageUrls: const [],
              videoUrls: const [],
              dataHash: '0x1234',
              transactionHash: '',
              blockNumber: null,
              actor: 'Nông hộ',
              onChainStatus: status,
              createdAt: DateTime(2026, 11, 16),
            ),
          ],
        );

        Future<void> pumpTimeline(Batch batch, Key key) async {
          await tester.pumpWidget(
            ProviderScope(
              key: key,
              overrides: [
                authStateProvider.overrideWith(
                  (ref) => {'user': {'role': 'admin'}},
                ),
                batchTimelineProvider('b-retry').overrideWith((ref) async => batch),
              ],
              child: MaterialApp(
                theme: appTheme,
                home: const TimelineDashboardScreen(initialBatchId: 'b-retry'),
              ),
            ),
          );
          await tester.pumpAndSettle();
          await tester.tap(find.text('Timeline'));
          await tester.pumpAndSettle();
        }

        // Skipped SEEDING event -> retry button MUST appear
        await pumpTimeline(makeBatchWithEvent('SEEDING', 'skipped'), const ValueKey('tl-skipped'));
        expect(find.text('Ghi lại lên blockchain'), findsOneWidget);

        // Pending SEEDING event -> retry button MUST NOT appear (backend rejects pending)
        await pumpTimeline(makeBatchWithEvent('SEEDING', 'pending'), const ValueKey('tl-pending'));
        expect(find.text('Ghi lại lên blockchain'), findsNothing);

        // Skipped STATUS_UPDATE -> retry button MUST NOT appear (contract doesn't support it)
        await pumpTimeline(makeBatchWithEvent('STATUS_UPDATE', 'skipped'), const ValueKey('tl-status'));
        expect(find.text('Ghi lại lên blockchain'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  });
}

class _CameraCenterStubAdapter implements HttpClientAdapter {
  _CameraCenterStubAdapter({required this.onPatch, this.includeMediaMtx = false});

  final void Function(Map<String, dynamic> data) onPatch;
  final bool includeMediaMtx;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final path = options.path;
    if (options.method == 'PATCH' && path.startsWith('/cameras/')) {
      if (options.data is Map) {
        onPatch(Map<String, dynamic>.from(options.data as Map));
      }
      return ResponseBody.fromString(
        '{"camera":{"_id":"cam-phone","name":"Camera ĐT Test","code":"CAM-PH-1","source_type":"mjpeg","playback_url":"https://example.com/live.mjpg","farming_area":{"_id":"a1","name":"Vùng Củ Chi"},"is_enabled":true,"status":"online"}}',
        200,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );
    }
    if (path == '/cameras') {
      final mediaMtxJson = includeMediaMtx
          ? ',{"_id":"cam-mtx","name":"Camera MediaMTX Test","code":"CAM-MTX-1","source_type":"mediamtx","stream_path":"greenhouse-1","playback_url":"http://localhost:8889/greenhouse-1","stream_urls":{"webrtc":"http://localhost:8889/greenhouse-1","hls":"http://localhost:8888/greenhouse-1/index.m3u8"},"farming_area":{"_id":"a1","name":"Vùng Củ Chi"},"is_enabled":true,"status":"online"}'
          : '';
      return ResponseBody.fromString(
        '{"cameras":[{"_id":"cam-mjpeg","name":"Camera MJPEG Test","code":"CAM-MJ-1","source_type":"mjpeg","playback_url":"http://127.0.0.1:5000/uploads/sample-media/cam.png","stream_urls":{"hls":"http://127.0.0.1:8888/wrong/index.m3u8"},"farming_area":{"_id":"a1","name":"Vùng Củ Chi"},"is_enabled":true,"status":"online"},{"_id":"cam-phone","name":"Camera ĐT Test","code":"CAM-PH-1","source_type":"phone","playback_url":"phone://CAM-PH-1","snapshot_url":"http://127.0.0.1:5000/uploads/old.jpg","farming_area":{"_id":"a1","name":"Vùng Củ Chi"},"is_enabled":true,"status":"online"}$mediaMtxJson]}',
        200,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );
    }
    if (path.contains('/runs')) {
      return ResponseBody.fromString(
        '{"runs":[]}',
        200,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );
    }
    return ResponseBody.fromString(
      '{"farmingAreas":[{"_id":"a1","name":"Vùng Củ Chi"}]}',
      200,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

class _CompletableAuthService extends AuthService {
  _CompletableAuthService(this._completer);
  final Completer<Map<String, dynamic>> _completer;

  @override
  Future<Map<String, dynamic>> getProfile() => _completer.future;
}

class _StubMgmtService extends ManagementService {
  _StubMgmtService({
    this.failAreas = false,
    this.emptyAreas = false,
    this.includeSecondEmptyAddressArea = false,
    this.includeMalformedAreas = false,
  });

  final bool failAreas;
  final bool emptyAreas;
  final bool includeSecondEmptyAddressArea;
  final bool includeMalformedAreas;

  @override
  Future<List<Map<String, dynamic>>> getFarmingAreas({bool all = false}) async {
    if (failAreas) throw Exception('Không thể kết nối máy chủ vùng trồng.');
    if (emptyAreas) return const [];
    return [
      {
        '_id': 'a1',
        'name': 'Vùng Củ Chi',
        'address': 'Củ Chi, TP.HCM',
        'area_size': 3.5,
        'status': 'active',
      },
      if (includeSecondEmptyAddressArea)
        {
          '_id': 'a2',
          'name': 'Vùng Mở Rộng',
          'address': '',
          'area_size': 1.2,
          'status': 'active',
        },
      if (includeMalformedAreas) ...[
        {'_id': '', 'name': 'Vùng thiếu ID'},
        {'_id': 'a1', 'name': 'Vùng trùng ID'},
      ],
    ];
  }

  @override
  Future<List<Map<String, dynamic>>> getQualityInspections({
    bool all = false,
  }) async => [
    {
      '_id': 'q1',
      'report_number': 'KN-2026-001',
      'laboratory': 'QUATEST 3',
      'result': 'passed',
      'product': {'name': 'Dưa lưới Taki'},
    },
  ];

  @override
  Future<List<Map<String, dynamic>>> getCertifications() async => [
    {
      '_id': 'c1',
      'name': 'VietGAP Trái Cây',
      'type': 'VietGAP',
      'issuing_authority': 'Sở NN&PTNT',
      'certificate_number': 'VG-2026-01',
      'status': 'valid',
      'expiry_date': '2028-01-01T00:00:00Z',
    },
  ];
}

class _StubNotificationService extends NotificationService {
  _StubNotificationService({this.failDelete = false});

  final bool failDelete;
  final List<String> markedReadIds = [];

  @override
  Future<model.Notification> markAsRead(String notificationId) async {
    markedReadIds.add(notificationId);
    return model.Notification(
      id: notificationId,
      recipient: 'u1',
      title: 'Thông báo',
      message: '',
      type: 'info',
      category: 'system',
      isRead: true,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
  }

  @override
  Future<void> deleteNotification(String notificationId) async {
    if (failDelete) {
      throw Exception('Máy chủ tạm thời gián đoạn');
    }
  }
}

class _StubDiseaseService extends DiseaseDetectionService {
  @override
  Future<DiseaseDetectionCapabilities> getCapabilities({
    String? productId,
  }) async {
    return DiseaseDetectionCapabilities(
      model: const DiseaseModelCapability(
        ready: true,
        version: 'v2',
        inputSize: 224,
        inputWidth: 224,
        inputHeight: 224,
        maxImages: 3,
        minConfidence: 0.65,
      ),
      supportedCrops: const [
        DiseaseSupportedCrop(
          code: 'tomato',
          label: 'Cà chua',
          aliases: ['cà chua'],
        ),
        DiseaseSupportedCrop(
          code: 'pepper',
          label: 'Ớt chuông',
          aliases: ['ớt chuông'],
        ),
        DiseaseSupportedCrop(
          code: 'potato',
          label: 'Khoai tây',
          aliases: ['khoai tây'],
        ),
        DiseaseSupportedCrop(
          code: 'strawberry',
          label: 'Dâu tây',
          aliases: ['dâu tây'],
        ),
      ],
      product: productId == null
          ? null
          : DiseaseProductCapability(
              id: productId,
              name: 'Cà chua',
              type: 'Plant',
              supported: true,
              cropCode: 'tomato',
            ),
    );
  }

  @override
  Future<List<DiseaseDetection>> getDetections({String? risk}) async => const [];
}

class _StubBatchService extends BatchService {
  @override
  Future<List<Batch>> getBatches() async => [_auditSampleBatch()];

  @override
  Future<Batch> createProduct({
    required String name,
    required String category,
    required String type,
    required String description,
    required String origin,
    String? cultivationTime,
    required double initialQuantity,
    required String unit,
    String? farmingArea,
    List<XFile> images = const [],
  }) async => Batch(
    id: 'b-created',
    batchId: 'b-created',
    batchCode: 'XOAI-2026-9999',
    productName: name,
    productType: category,
    origin: origin,
    description: description,
    status: 'active',
    initialQuantity: initialQuantity,
    currentQuantity: initialQuantity,
    unit: unit,
    qrCodeUrl:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    liveCameras: const [],
    events: const [],
  );

  @override
  Future<List<Product>> getTrashProducts() async => [
    Product(
      id: 't1',
      batchCode: 'TRASH-01',
      name: 'Lô xoài đã lưu trữ',
      category: 'Xoài',
      origin: 'Tiền Giang',
      type: 'Plant',
      images: const [],
      status: 'active',
    ),
  ];
}

Batch _auditSampleBatch() => Batch(
  id: 'b1',
  batchId: 'b1',
  batchCode: 'DL-CUCHI-2610-05',
  productName: 'Dưa lưới Taki ruột cam loại đặc biệt',
  productType: 'Cà chua',
  origin: 'Xã Tân Thạnh Đông, Củ Chi, TP. Hồ Chí Minh',
  description: 'Mô tả chi tiết sản phẩm đạt chuẩn VietGAP.',
  status: 'active',
  initialQuantity: 1000,
  currentQuantity: 760,
  unit: 'kg',
  qrCodeUrl: '',
  liveCameras: const [
    LiveCamera(
      id: 'c1',
      name: 'Camera Nhà Màng Số 1 Khu Canh Tác',
      streamUrl: 'http://10.0.2.2:5000/uploads/a.png',
      location: 'Nhà màng 1',
      isActive: true,
    ),
    LiveCamera(
      id: 'c2',
      name: 'Camera Khu Đóng Gói Thành Phẩm',
      streamUrl: 'http://10.0.2.2:5000/uploads/b.png',
      location: 'Kho đóng gói',
      isActive: true,
    ),
  ],
  events: [
    BatchEvent(
      id: 'e1',
      actionType: 'HARVESTING',
      note: 'Thu hoạch đợt 1',
      details: const {'yield': '2.5', 'qualityGrade': 'Loại A'},
      imageUrls: const [],
      videoUrls: const [],
      dataHash: '0x1234',
      transactionHash: '0xabcd',
      blockNumber: 12,
      actor: 'Nguyễn Văn A',
      onChainStatus: 'confirmed',
      createdAt: DateTime(2026, 11, 16),
    ),
  ],
);

Widget _compactWrap(Widget child) => MediaQuery(
  data: const MediaQueryData(
    size: Size(360, 640),
    textScaler: TextScaler.linear(1.3),
  ),
  child: MaterialApp(theme: appTheme, home: child),
);

class _StatusCodeAdapter implements HttpClientAdapter {
  const _StatusCodeAdapter(this.statusCode);

  final int statusCode;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      '{"msg":"Unauthorized"}',
      statusCode,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
