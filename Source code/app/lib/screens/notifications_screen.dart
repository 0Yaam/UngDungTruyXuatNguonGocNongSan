import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/models/notification.dart' as model;
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  bool _markingAll = false;
  bool _handlingTap = false;

  Future<void> _refreshNotifications() async {
    ref.invalidate(unreadNotificationCountProvider);
    ref.invalidate(notificationListProvider);
    try {
      await ref.read(notificationListProvider.future);
    } catch (_) {}
  }

  Future<void> _markAllRead() async {
    if (_markingAll) return;
    setState(() => _markingAll = true);
    try {
      await ref.read(notificationServiceProvider).markAllAsRead();
      ref.invalidate(notificationListProvider);
      ref.invalidate(unreadNotificationCountProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Đã đánh dấu tất cả thông báo là đã đọc.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Không thể cập nhật: ${e.toString().replaceFirst('Exception: ', '')}'),
            backgroundColor: AppColors.danger,
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _markingAll = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final notificationsAsync = ref.watch(notificationListProvider);
    final hasUnread = notificationsAsync.maybeWhen(
      data: (res) => res.notifications.any((item) => !item.isRead),
      orElse: () => false,
    );

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: Navigator.canPop(context),
        title: const Text('Thông báo'),
        actions: [
          if (hasUnread)
            TextButton.icon(
              onPressed: _markingAll ? null : _markAllRead,
              icon: _markingAll
                  ? const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.done_all_rounded, size: 18),
              label: const Text('Đọc tất cả'),
            ),
        ],
      ),
      body: GlassPageBackground(
        child: notificationsAsync.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (error, _) => _ErrorState(
            message:
                'Không tải được thông báo.\n${error.toString().replaceFirst('Exception: ', '')}',
            onRetry: () => ref.invalidate(notificationListProvider),
          ),
          data: (response) {
            if (response.notifications.isEmpty) {
              return RefreshIndicator(
                onRefresh: _refreshNotifications,
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(24),
                  children: [
                    const SizedBox(height: 80),
                    GlassPanel(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 24,
                        vertical: 32,
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const GlassIconCapsule(
                            icon: Icons.notifications_none_rounded,
                            size: 56,
                            color: AppColors.pine,
                          ),
                          const SizedBox(height: 14),
                          Text(
                            'Chưa có thông báo nào',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Các cập nhật về lô hàng, nhật ký truy xuất, cảnh báo tồn kho và chứng nhận sẽ hiển thị tại đây.',
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            }

            return RefreshIndicator(
              onRefresh: _refreshNotifications,
              child: ListView.separated(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
                itemCount: response.notifications.length,
                separatorBuilder: (_, _) => const SizedBox(height: 10),
                itemBuilder: (context, index) {
                  final notification = response.notifications[index];
                  return _NotificationCard(
                    notification: notification,
                    onTap: () => _handleNotificationTap(notification),
                    onConfirmDismiss: () =>
                        _handleNotificationDismiss(notification),
                  );
                },
              ),
            );
          },
        ),
      ),
    );
  }

  Future<void> _handleNotificationTap(model.Notification notification) async {
    if (_handlingTap) return;
    _handlingTap = true;
    try {
      if (!notification.isRead) {
        try {
          await ref
              .read(notificationServiceProvider)
              .markAsRead(notification.id);
          ref.invalidate(notificationListProvider);
          ref.invalidate(unreadNotificationCountProvider);
        } catch (e) {
          debugPrint('Failed to mark notification as read: $e');
        }
      }

      if (!mounted) return;

      if (notification.relatedEntity != null) {
        final entity = notification.relatedEntity!;
        final auth = ref.read(authStateProvider);
        final role = (auth?['user']?['role'] ?? auth?['role'] ?? '')
            .toString()
            .toLowerCase();
        final isConsumer = role == 'consumer';
        switch (entity.type) {
          case 'product':
            if (entity.id.isEmpty) break;
            Navigator.pushNamed(
              context,
              isConsumer
                  ? '${AppRouter.trace}?productId=${Uri.encodeQueryComponent(entity.id)}'
                  : '${AppRouter.timeline}?batchId=${Uri.encodeQueryComponent(entity.id)}',
            );
            break;
          case 'certification':
            if (!isConsumer) {
              Navigator.pushNamed(context, '${AppRouter.management}?tab=2');
            }
            break;
          case 'camera':
            if (!isConsumer) {
              Navigator.pushNamed(context, AppRouter.cameras);
            }
            break;
          default:
            break;
        }
      }
    } finally {
      _handlingTap = false;
    }
  }

  Future<bool> _handleNotificationDismiss(
    model.Notification notification,
  ) async {
    try {
      await ref
          .read(notificationServiceProvider)
          .deleteNotification(notification.id);
      ref.invalidate(notificationListProvider);
      ref.invalidate(unreadNotificationCountProvider);
      return true;
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Không thể xóa thông báo: ${e.toString().replaceFirst('Exception: ', '')}',
            ),
            backgroundColor: AppColors.danger,
          ),
        );
      }
      return false;
    }
  }
}

class _NotificationCard extends StatelessWidget {
  const _NotificationCard({
    required this.notification,
    required this.onTap,
    required this.onConfirmDismiss,
  });

  final model.Notification notification;
  final VoidCallback onTap;
  final Future<bool> Function() onConfirmDismiss;

  @override
  Widget build(BuildContext context) {
    final iconData = _getIconForCategory(notification.category);
    final iconColor = _getColorForType(notification.type);
    final timeAgo = _formatTimeAgo(notification.createdAt);

    return Dismissible(
      key: Key(notification.id),
      direction: DismissDirection.endToStart,
      background: Container(
        alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: 20),
        decoration: BoxDecoration(
          color: AppColors.dangerBg,
          borderRadius: BorderRadius.circular(14),
        ),
        child: const Icon(Icons.delete_outline_rounded, color: AppColors.danger),
      ),
      confirmDismiss: (_) => onConfirmDismiss(),
      child: Material(
        color: notification.isRead ? AppColors.surface : const Color(0xFFF3FAF4),
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: notification.isRead
                    ? AppColors.border
                    : AppColors.pine.withValues(alpha: 0.35),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                GlassIconCapsule(
                  icon: iconData,
                  size: 42,
                  color: iconColor,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              notification.title,
                              style: TextStyle(
                                fontWeight: notification.isRead
                                    ? FontWeight.w700
                                    : FontWeight.w800,
                                fontSize: 14.5,
                                color: AppColors.ink,
                              ),
                            ),
                          ),
                          if (!notification.isRead)
                            Container(
                              width: 8,
                              height: 8,
                              margin: const EdgeInsets.only(left: 6),
                              decoration: const BoxDecoration(
                                color: AppColors.pine,
                                shape: BoxShape.circle,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        notification.message,
                        style: TextStyle(
                          color: notification.isRead
                              ? AppColors.muted
                              : AppColors.ink.withValues(alpha: 0.85),
                          fontSize: 13.5,
                          height: 1.4,
                        ),
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                      ),
                      const SizedBox(height: 6),
                      Text(
                        timeAgo,
                        style: const TextStyle(
                          color: AppColors.muted,
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  IconData _getIconForCategory(String category) {
    switch (category) {
      case 'product':
        return Icons.inventory_2_outlined;
      case 'trace_event':
        return Icons.timeline_rounded;
      case 'certification':
        return Icons.verified_outlined;
      case 'system':
      default:
        return Icons.info_outline_rounded;
    }
  }

  Color _getColorForType(String type) {
    switch (type) {
      case 'success':
        return AppColors.pine;
      case 'warning':
        return AppColors.warning;
      case 'error':
        return AppColors.danger;
      case 'info':
      default:
        return const Color(0xFF0369A1);
    }
  }

  String _formatTimeAgo(DateTime dateTime) {
    final now = DateTime.now();
    final difference = now.difference(dateTime);

    if (difference.inMinutes < 1) {
      return 'Vừa xong';
    } else if (difference.inMinutes < 60) {
      return '${difference.inMinutes} phút trước';
    } else if (difference.inHours < 24) {
      return '${difference.inHours} giờ trước';
    } else if (difference.inDays < 7) {
      return '${difference.inDays} ngày trước';
    } else {
      return DateFormat('dd/MM/yyyy').format(dateTime);
    }
  }
}

class _ErrorState extends StatelessWidget {
  const _ErrorState({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: GlassPanel(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const GlassIconCapsule(
                icon: Icons.cloud_off_rounded,
                size: 56,
                color: AppColors.danger,
              ),
              const SizedBox(height: 14),
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(height: 1.5),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_rounded),
                label: const Text('Thử lại'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
