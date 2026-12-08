import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/providers/providers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class AppTabScaffold extends StatelessWidget {
  const AppTabScaffold({
    super.key,
    required this.child,
    required this.selectedTab,
  });

  final Widget child;
  final AppTab? selectedTab;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: child,
      bottomNavigationBar: AppBottomTabBar(selectedTab: selectedTab),
    );
  }
}

enum AppTab { home, scanner, journal, notifications, account }

class AppBottomTabBar extends ConsumerWidget {
  const AppBottomTabBar({super.key, required this.selectedTab});

  final AppTab? selectedTab;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authStateProvider);
    final isAuthenticated = auth != null;
    final role = (auth?['user']?['role'] ?? auth?['role'] ?? '')
        .toString()
        .toLowerCase();
    final isConsumer = !isAuthenticated || role == 'consumer';
    final unreadCount = isAuthenticated
        ? ref.watch(unreadNotificationCountProvider).maybeWhen(
              data: (count) => count,
              orElse: () => 0,
            )
        : 0;

    final tabs = [
      _AppTabItemData(
        tab: AppTab.home,
        icon: isConsumer ? Icons.search_rounded : Icons.home_outlined,
        activeIcon: isConsumer ? Icons.search_rounded : Icons.home_rounded,
        label: isConsumer ? 'Tra cứu' : 'Trang chủ',
        route: isConsumer ? AppRouter.timeline : AppRouter.farmer,
      ),
      const _AppTabItemData(
        tab: AppTab.scanner,
        icon: Icons.qr_code_scanner_rounded,
        activeIcon: Icons.qr_code_scanner_rounded,
        label: 'Quét QR',
        route: AppRouter.scanner,
      ),
      if (!isConsumer)
        const _AppTabItemData(
          tab: AppTab.journal,
          icon: Icons.edit_note_outlined,
          activeIcon: Icons.edit_note_rounded,
          label: 'Nhật ký',
          route: AppRouter.addEvent,
        ),
      if (isAuthenticated)
        _AppTabItemData(
          tab: AppTab.notifications,
          icon: Icons.notifications_none_rounded,
          activeIcon: Icons.notifications_rounded,
          label: 'Thông báo',
          route: AppRouter.notifications,
          badge: unreadCount,
        ),
      _AppTabItemData(
        tab: AppTab.account,
        icon: isAuthenticated
            ? Icons.person_outline_rounded
            : Icons.login_rounded,
        activeIcon: isAuthenticated
            ? Icons.person_rounded
            : Icons.login_rounded,
        label: isAuthenticated ? 'Tài khoản' : 'Đăng nhập',
        route: isAuthenticated ? AppRouter.account : AppRouter.login,
      ),
    ];

    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: AppColors.border)),
        boxShadow: [
          BoxShadow(
            color: Color(0x0E123222),
            blurRadius: 12,
            offset: Offset(0, -3),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
          child: Row(
            children: [
              for (final tab in tabs)
                Expanded(
                  child: _AppBottomTabItem(
                    item: tab,
                    selected: tab.tab == selectedTab,
                    onTap: () => _openTab(context, tab),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  void _openTab(BuildContext context, _AppTabItemData item) {
    if (item.tab == selectedTab) return;
    if (item.tab == AppTab.scanner || item.route == AppRouter.login) {
      Navigator.pushNamed(context, item.route);
    } else {
      Navigator.pushNamedAndRemoveUntil(context, item.route, (_) => false);
    }
  }
}

class _AppTabItemData {
  const _AppTabItemData({
    required this.tab,
    required this.icon,
    required this.activeIcon,
    required this.label,
    required this.route,
    this.badge = 0,
  });

  final AppTab tab;
  final IconData icon;
  final IconData activeIcon;
  final String label;
  final String route;
  final int badge;
}

class _AppBottomTabItem extends StatelessWidget {
  const _AppBottomTabItem({
    required this.item,
    required this.selected,
    required this.onTap,
  });

  final _AppTabItemData item;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final foreground = selected ? AppColors.pine : AppColors.muted;

    return Semantics(
      button: true,
      selected: selected,
      excludeSemantics: true,
      label: item.badge > 0
          ? '${item.label}, ${item.badge} chưa đọc'
          : item.label,
      onTap: onTap,
      child: Tooltip(
        message: item.label,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 2),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    curve: Curves.easeOut,
                    width: 48,
                    height: 30,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: selected ? AppColors.moss : Colors.transparent,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Stack(
                      clipBehavior: Clip.none,
                      alignment: Alignment.center,
                      children: [
                        Icon(
                          selected ? item.activeIcon : item.icon,
                          color: foreground,
                          size: 22,
                        ),
                        if (item.badge > 0)
                          Positioned(
                            right: -8,
                            top: -4,
                            child: Container(
                              constraints: const BoxConstraints(
                                minWidth: 18,
                                minHeight: 18,
                              ),
                              padding: const EdgeInsets.symmetric(horizontal: 4),
                              alignment: Alignment.center,
                              decoration: const BoxDecoration(
                                color: AppColors.danger,
                                shape: BoxShape.rectangle,
                                borderRadius: BorderRadius.all(
                                  Radius.circular(999),
                                ),
                              ),
                              child: Text(
                                item.badge > 9 ? '9+' : '${item.badge}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w800,
                                  height: 1,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 3),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      item.label,
                      maxLines: 1,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: foreground,
                        fontSize: 11.5,
                        fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                        height: 1.15,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
