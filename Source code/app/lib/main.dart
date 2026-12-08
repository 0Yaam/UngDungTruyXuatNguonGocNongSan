import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/providers/providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(kLightSystemOverlay);
  runApp(const ProviderScope(child: AgriTraceApp()));
}

class AgriTraceApp extends ConsumerStatefulWidget {
  const AgriTraceApp({super.key});

  @override
  ConsumerState<AgriTraceApp> createState() => _AgriTraceAppState();
}

class _AgriTraceAppState extends ConsumerState<AgriTraceApp> {
  final _navigatorKey = GlobalKey<NavigatorState>();
  final _scaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();
  bool _handlingUnauthorized = false;

  @override
  void initState() {
    super.initState();
    ApiClient.instance.onUnauthorized = _handleSessionExpired;
  }

  @override
  void dispose() {
    if (ApiClient.instance.onUnauthorized == _handleSessionExpired) {
      ApiClient.instance.onUnauthorized = null;
    }
    super.dispose();
  }

  void _handleSessionExpired() {
    if (_handlingUnauthorized) return;
    _handlingUnauthorized = true;
    ref.read(authStateProvider.notifier).state = null;
    ref.invalidate(batchListProvider);
    ref.invalidate(productListProvider);
    ref.invalidate(notificationListProvider);
    ref.invalidate(unreadNotificationCountProvider);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _handlingUnauthorized = false;
      if (!mounted) return;
      _scaffoldMessengerKey.currentState
        ?..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'),
          ),
        );
      _navigatorKey.currentState?.pushNamedAndRemoveUntil(
        AppRouter.login,
        (_) => false,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'AgriTrace',
      navigatorKey: _navigatorKey,
      scaffoldMessengerKey: _scaffoldMessengerKey,
      theme: appTheme,
      debugShowCheckedModeBanner: false,
      onGenerateRoute: AppRouter.generateRoute,
      initialRoute: AppRouter.home,
    );
  }
}
