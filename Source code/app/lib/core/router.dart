import 'package:app/models/batch.dart';
import 'package:app/screens/account_screen.dart';
import 'package:app/screens/add_event_screen.dart';
import 'package:app/screens/camera_center_screen.dart';
import 'package:app/screens/camera_management_screen.dart';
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
import 'package:app/screens/qr_scanner_screen.dart';
import 'package:app/screens/register_screen.dart';
import 'package:app/screens/timeline_dashboard_screen.dart';
import 'package:app/screens/trace_timeline_screen.dart';
import 'package:app/screens/welcome_screen.dart';
import 'package:app/widgets/app_tab_scaffold.dart';
import 'package:flutter/material.dart';

class AppRouter {
  static const home = '/';
  static const timeline = '/timeline';
  static const trace = '/trace';
  static const login = '/login';
  static const register = '/register';
  static const forgotPassword = '/forgot-password';
  static const farmer = '/farmer';
  static const scanner = '/scanner';
  static const addEvent = '/add-event';
  static const createProduct = '/create-product';
  static const notifications = '/notifications';
  static const account = '/account';
  static const cameras = '/cameras';
  static const management = '/management';
  static const editProduct = '/edit-product';
  static const diseaseDetection = '/disease-detection';
  static const productTrash = '/product-trash';
  static const phoneCamera = '/phone-camera';

  static String? _stringArg(Object? arguments) =>
      arguments is String && arguments.trim().isNotEmpty ? arguments : null;

  static Route<dynamic> generateRoute(RouteSettings settings) {
    final uri = Uri.tryParse(settings.name ?? '/') ?? Uri(path: '/');

    switch (uri.path) {
      case home:
        return _page(const WelcomeScreen(), settings);

      case timeline:
        final batchId =
            uri.queryParameters['batchId'] ??
            uri.queryParameters['productId'] ??
            _stringArg(settings.arguments);
        // Consumer home lookup (no batchId) renders inside bottom tab shell.
        if (batchId == null || batchId.isEmpty) {
          return _tabPage(
            const TimelineDashboardScreen(),
            AppTab.home,
            settings,
          );
        }
        return _page(
          TimelineDashboardScreen(initialBatchId: batchId),
          settings,
        );

      case trace:
        final productId =
            uri.queryParameters['productId'] ??
            uri.queryParameters['batchId'] ??
            _stringArg(settings.arguments);
        return _page(TraceTimelineScreen(productId: productId ?? ''), settings);

      case phoneCamera:
        return _page(const PhoneCameraPublisherScreen(), settings);

      case login:
        return _page(const LoginScreen(), settings);

      case register:
        return _page(const RegisterScreen(), settings);

      case forgotPassword:
        return _page(const ForgotPasswordScreen(), settings);

      case farmer:
        return _tabPage(const FarmerDashboardScreen(), AppTab.home, settings);

      case scanner:
        return _page(const QrScannerScreen(), settings);

      case addEvent:
        final batchId =
            uri.queryParameters['batchId'] ??
            uri.queryParameters['productId'] ??
            _stringArg(settings.arguments);
        // Opened for a specific batch -> focused pushed form without bottom bar.
        if (batchId != null && batchId.isNotEmpty) {
          return _page(AddEventScreen(initialBatchId: batchId), settings);
        }
        return _tabPage(
          const AddEventScreen(),
          AppTab.journal,
          settings,
        );

      case createProduct:
        return _page(const CreateProductScreen(), settings);

      case notifications:
        return _tabPage(
          const NotificationsScreen(),
          AppTab.notifications,
          settings,
        );

      case account:
        return _tabPage(const AccountScreen(), AppTab.account, settings);

      case cameras:
        final batchId =
            uri.queryParameters['batchId'] ??
            uri.queryParameters['productId'] ??
            _stringArg(settings.arguments);
        if (batchId == null || batchId.isEmpty) {
          return _page(const CameraCenterScreen(), settings);
        }
        return _page(CameraManagementScreen(batchId: batchId), settings);

      case management:
        final tab = int.tryParse(uri.queryParameters['tab'] ?? '') ?? 0;
        return _page(ManagementHubScreen(initialTab: tab), settings);

      case editProduct:
        final batch = settings.arguments is Batch
            ? settings.arguments as Batch
            : null;
        if (batch == null) {
          return _tabPage(const FarmerDashboardScreen(), AppTab.home, settings);
        }
        return _page(EditProductScreen(batch: batch), settings);

      case diseaseDetection:
        return _page(const DiseaseDetectionScreen(), settings);

      case productTrash:
        return _page(const ProductTrashScreen(), settings);

      default:
        return _page(const WelcomeScreen(), settings);
    }
  }

  static MaterialPageRoute _page(Widget child, RouteSettings settings) {
    return MaterialPageRoute(settings: settings, builder: (_) => child);
  }

  static PageRoute _tabPage(
    Widget child,
    AppTab? selectedTab,
    RouteSettings settings,
  ) {
    return PageRouteBuilder(
      settings: settings,
      transitionDuration: const Duration(milliseconds: 160),
      reverseTransitionDuration: const Duration(milliseconds: 140),
      pageBuilder: (_, _, _) =>
          AppTabScaffold(selectedTab: selectedTab, child: child),
      transitionsBuilder: (_, animation, _, page) => FadeTransition(
        opacity: CurvedAnimation(parent: animation, curve: Curves.easeOut),
        child: page,
      ),
    );
  }
}
