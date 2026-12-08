import 'package:app/core/api_client.dart';
import 'package:app/core/router.dart';
import 'package:app/core/theme.dart';
import 'package:app/providers/providers.dart';
import 'package:app/widgets/liquid_glass.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class AccountScreen extends ConsumerStatefulWidget {
  const AccountScreen({super.key});

  @override
  ConsumerState<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends ConsumerState<AccountScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(_refreshProfile);
  }

  Future<void> _refreshProfile() async {
    if (ref.read(authStateProvider) == null) return;
    try {
      final freshUser = await ref.read(authServiceProvider).getProfile();
      if (!mounted) return;
      final latest = ref.read(authStateProvider);
      if (latest == null) return;
      final existingUser = latest['user'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(latest['user'] as Map<String, dynamic>)
          : <String, dynamic>{};
      final mergedUser = {...existingUser, ...freshUser};
      final first = (mergedUser['first_name'] ?? '').toString().trim();
      final last = (mergedUser['last_name'] ?? '').toString().trim();
      final combinedName = '$first $last'.trim();
      if (combinedName.isNotEmpty) {
        mergedUser['name'] = combinedName;
      }
      ref.read(authStateProvider.notifier).state = {
        ...latest,
        'user': mergedUser,
      };
    } catch (_) {
      // Keep cached session data when offline.
    }
  }

  Future<void> _openEditProfile(Map<String, dynamic> user) async {
    final updated = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => _EditProfileSheet(user: user),
    );

    if (updated != null && mounted) {
      final current = ref.read(authStateProvider) ?? {};
      final existingUser = current['user'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(current['user'] as Map<String, dynamic>)
          : <String, dynamic>{};
      final first = (updated['first_name'] ?? existingUser['first_name'] ?? '')
          .toString()
          .trim();
      final last = (updated['last_name'] ?? existingUser['last_name'] ?? '')
          .toString()
          .trim();
      ref.read(authStateProvider.notifier).state = {
        ...current,
        'user': {
          ...existingUser,
          ...updated,
          'name': '$first $last'.trim(),
        },
      };
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Đã cập nhật thông tin tài khoản.')),
      );
    }
  }

  Future<void> _openChangePassword() async {
    final message = await showModalBottomSheet<String>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (_) => const _ChangePasswordSheet(),
    );

    if (message != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
    }
  }

  Future<void> _confirmLogout() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Đăng xuất?'),
        content: const Text(
          'Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng tài khoản trên thiết bị này.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Hủy'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Đăng xuất'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    ref.read(authStateProvider.notifier).state = null;
    ApiClient.instance.setToken(null);
    ref.invalidate(batchListProvider);
    ref.invalidate(productListProvider);
    ref.invalidate(notificationListProvider);
    ref.invalidate(unreadNotificationCountProvider);
    Navigator.pushNamedAndRemoveUntil(context, AppRouter.home, (_) => false);
  }

  @override
  Widget build(BuildContext context) {
    final authData = ref.watch(authStateProvider);
    final user = authData?['user'] is Map<String, dynamic>
        ? authData!['user'] as Map<String, dynamic>
        : authData ?? const <String, dynamic>{};
    final firstName = (user['first_name'] ?? '').toString();
    final lastName = (user['last_name'] ?? '').toString();
    final displayName = (user['name'] ?? '$firstName $lastName')
        .toString()
        .trim();
    final effectiveName = displayName.isEmpty
        ? 'Người dùng AgriTrace'
        : displayName;
    final email = (user['email'] ?? 'Chưa cập nhật').toString();
    final role = (user['role'] ?? authData?['role'] ?? '')
        .toString()
        .toLowerCase();
    final isConsumer = role == 'consumer';
    final isPrivileged = role == 'admin' || role == 'manager';
    final canManageTrash = isPrivileged;
    final canUseDiseaseDetection = const {
      'admin',
      'manager',
      'farmer',
    }.contains(role);
    final rawPhone = (user['phone'] ?? '').toString().trim();
    final rawAddress = (user['address'] ?? '').toString().trim();
    final phone = rawPhone.isEmpty ? 'Chưa cập nhật' : rawPhone;
    final location = rawAddress.isEmpty ? 'Chưa cập nhật' : rawAddress;
    final rawAvatarUrl = resolveMediaUrl(user['avatar']?.toString());
    final canDecodeRasterAvatar = rawAvatarUrl.isNotEmpty &&
        !rawAvatarUrl.toLowerCase().split('?').first.endsWith('.svg');

    if (authData == null) {
      return Scaffold(
        appBar: AppBar(
          automaticallyImplyLeading: Navigator.canPop(context),
          title: const Text('Tài khoản'),
        ),
        body: GlassPageBackground(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: GlassPanel(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const GlassIconCapsule(
                      icon: Icons.person_outline_rounded,
                      color: AppColors.pine,
                      size: 56,
                    ),
                    const SizedBox(height: 14),
                    Text(
                      'Bạn chưa đăng nhập',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Đăng nhập để quản lý hồ sơ, theo dõi thông báo và sử dụng đầy đủ tính năng AgriTrace.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () =>
                            Navigator.pushNamed(context, AppRouter.login),
                        icon: const Icon(Icons.login_rounded),
                        label: const Text('Đăng nhập'),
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

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: Navigator.canPop(context),
        title: const Text('Tài khoản'),
      ),
      body: GlassPageBackground(
        child: RefreshIndicator(
          onRefresh: _refreshProfile,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
            children: [
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [Color(0xFF0E3F24), Color(0xFF1F7A3E)],
                  ),
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Row(
                  children: [
                    _ProfileAvatar(
                      name: effectiveName,
                      imageUrl: canDecodeRasterAvatar ? rawAvatarUrl : '',
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            effectiveName,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 20,
                              fontWeight: FontWeight.w900,
                              height: 1.15,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              _ProfileChip(
                                icon: Icons.badge_outlined,
                                label: _roleLabel(role),
                              ),
                              if (rawAddress.isNotEmpty)
                                _ProfileChip(
                                  icon: Icons.location_on_outlined,
                                  label: rawAddress,
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              GlassPanel(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    _AccountRow(
                      icon: Icons.mail_outline_rounded,
                      label: 'Email',
                      value: email,
                    ),
                    const Divider(indent: 56),
                    _AccountRow(
                      icon: Icons.phone_outlined,
                      label: 'Số điện thoại',
                      value: phone,
                    ),
                    const Divider(indent: 56),
                    _AccountRow(
                      icon: Icons.location_on_outlined,
                      label: 'Địa chỉ',
                      value: location,
                    ),
                    const Divider(indent: 56),
                    _AccountRow(
                      icon: Icons.verified_user_outlined,
                      label: 'Vai trò',
                      value: _roleLabel(role),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              GlassPanel(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    _AccountAction(
                      icon: Icons.edit_outlined,
                      label: 'Chỉnh sửa hồ sơ',
                      onTap: () => _openEditProfile(user),
                    ),
                    const Divider(indent: 56),
                    _AccountAction(
                      icon: Icons.lock_reset_rounded,
                      label: 'Đổi mật khẩu',
                      onTap: _openChangePassword,
                    ),
                    const Divider(indent: 56),
                    if (!isConsumer) ...[
                      _AccountAction(
                        icon: Icons.inventory_2_outlined,
                        label: isPrivileged
                            ? 'Danh sách lô nông sản'
                            : 'Lô nông sản của tôi',
                        onTap: () => Navigator.pushNamedAndRemoveUntil(
                          context,
                          AppRouter.farmer,
                          (_) => false,
                        ),
                      ),
                      const Divider(indent: 56),
                      _AccountAction(
                        icon: Icons.workspace_premium_outlined,
                        label: 'Hồ sơ chất lượng & chứng nhận',
                        onTap: () => Navigator.pushNamed(
                          context,
                          '${AppRouter.management}?tab=2',
                        ),
                      ),
                    ],
                    if (canUseDiseaseDetection) ...[
                      const Divider(indent: 56),
                      _AccountAction(
                        icon: Icons.health_and_safety_outlined,
                        label: 'Nhận diện bệnh cây AI',
                        onTap: () => Navigator.pushNamed(
                          context,
                          AppRouter.diseaseDetection,
                        ),
                      ),
                      const Divider(indent: 56),
                      _AccountAction(
                        icon: Icons.videocam_outlined,
                        label: 'Trung tâm camera',
                        onTap: () =>
                            Navigator.pushNamed(context, AppRouter.cameras),
                      ),
                    ],
                    if (canManageTrash) ...[
                      const Divider(indent: 56),
                      _AccountAction(
                        icon: Icons.delete_outline_rounded,
                        label: 'Thùng rác lô nông sản',
                        onTap: () => Navigator.pushNamed(
                          context,
                          AppRouter.productTrash,
                        ),
                      ),
                    ],
                    if (isConsumer)
                      _AccountAction(
                        icon: Icons.qr_code_scanner_rounded,
                        label: 'Quét mã QR truy xuất',
                        onTap: () =>
                            Navigator.pushNamed(context, AppRouter.scanner),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 50,
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.danger,
                    side: const BorderSide(color: Color(0xFFFCA5A5)),
                    backgroundColor: AppColors.dangerBg.withValues(alpha: 0.45),
                  ),
                  onPressed: _confirmLogout,
                  icon: const Icon(Icons.logout_rounded),
                  label: const Text('Đăng xuất'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ProfileAvatar extends StatelessWidget {
  const _ProfileAvatar({required this.name, required this.imageUrl});

  final String name;
  final String imageUrl;

  String get _initials {
    final parts =
        name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return 'A';
    if (parts.length == 1) return parts.first[0].toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final fallback = Container(
      width: 64,
      height: 64,
      alignment: Alignment.center,
      decoration: const BoxDecoration(
        color: AppColors.moss,
        shape: BoxShape.circle,
      ),
      child: Text(
        _initials,
        style: const TextStyle(
          color: AppColors.forest,
          fontSize: 22,
          fontWeight: FontWeight.w900,
        ),
      ),
    );

    return Container(
      padding: const EdgeInsets.all(2.5),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.9),
        shape: BoxShape.circle,
      ),
      child: imageUrl.isEmpty
          ? fallback
          : ClipOval(
              child: Image.network(
                imageUrl,
                width: 64,
                height: 64,
                fit: BoxFit.cover,
                cacheWidth: 192,
                errorBuilder: (_, _, _) => fallback,
              ),
            ),
    );
  }
}

class _ProfileChip extends StatelessWidget {
  const _ProfileChip({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(maxWidth: 210),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, color: Colors.white, size: 14),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _AccountRow extends StatelessWidget {
  const _AccountRow({
    required this.icon,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      dense: true,
      leading: Icon(icon, color: AppColors.pine, size: 22),
      title: Text(
        label,
        style: const TextStyle(
          fontSize: 12.5,
          color: AppColors.muted,
          fontWeight: FontWeight.w600,
        ),
      ),
      subtitle: Text(
        value,
        style: const TextStyle(
          fontSize: 14.5,
          color: AppColors.ink,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _AccountAction extends StatelessWidget {
  const _AccountAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      onTap: onTap,
      leading: Icon(icon, color: AppColors.pine, size: 22),
      title: Text(
        label,
        style: const TextStyle(
          fontSize: 14.5,
          color: AppColors.ink,
          fontWeight: FontWeight.w700,
        ),
      ),
      trailing: const Icon(
        Icons.chevron_right_rounded,
        color: AppColors.muted,
      ),
    );
  }
}

String _roleLabel(String role) {
  switch (role) {
    case 'admin':
      return 'Quản trị';
    case 'manager':
      return 'Quản lý';
    case 'farmer':
      return 'Nông dân';
    case 'consumer':
      return 'Người dùng';
    default:
      return 'Nông dân';
  }
}

class _EditProfileSheet extends ConsumerStatefulWidget {
  const _EditProfileSheet({required this.user});

  final Map<String, dynamic> user;

  @override
  ConsumerState<_EditProfileSheet> createState() => _EditProfileSheetState();
}

class _EditProfileSheetState extends ConsumerState<_EditProfileSheet> {
  late final TextEditingController _firstNameCtrl;
  late final TextEditingController _lastNameCtrl;
  late final TextEditingController _phoneCtrl;
  late final TextEditingController _addressCtrl;
  final _formKey = GlobalKey<FormState>();
  bool _saving = false;
  String? _formError;

  @override
  void initState() {
    super.initState();
    _firstNameCtrl = TextEditingController(
      text: (widget.user['first_name'] ?? '').toString(),
    );
    _lastNameCtrl = TextEditingController(
      text: (widget.user['last_name'] ?? '').toString(),
    );
    _phoneCtrl = TextEditingController(
      text: (widget.user['phone'] ?? '').toString(),
    );
    _addressCtrl = TextEditingController(
      text: (widget.user['address'] ?? '').toString(),
    );
  }

  @override
  void dispose() {
    _firstNameCtrl.dispose();
    _lastNameCtrl.dispose();
    _phoneCtrl.dispose();
    _addressCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_saving) return;
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _formError = null;
    });
    try {
      final fresh = await ref.read(authServiceProvider).updateProfile(
            firstName: _firstNameCtrl.text,
            lastName: _lastNameCtrl.text,
            phone: _phoneCtrl.text,
            address: _addressCtrl.text,
          );
      if (mounted) Navigator.pop(context, fresh);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _formError = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        14,
        20,
        MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: AppColors.inputBorder,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Chỉnh sửa hồ sơ',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                    ),
                    IconButton(
                      tooltip: 'Đóng',
                      onPressed: _saving ? null : () => Navigator.pop(context),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (_formError != null) ...[
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.dangerBg,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      _formError!,
                      style: const TextStyle(
                        color: AppColors.danger,
                        fontWeight: FontWeight.w700,
                        fontSize: 13,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                Row(
                  children: [
                    Expanded(
                      child: TextFormField(
                        controller: _firstNameCtrl,
                        enabled: !_saving,
                        textCapitalization: TextCapitalization.words,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(labelText: 'Họ *'),
                        validator: (v) =>
                            (v == null || v.trim().isEmpty) ? 'Nhập họ' : null,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextFormField(
                        controller: _lastNameCtrl,
                        enabled: !_saving,
                        textCapitalization: TextCapitalization.words,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(labelText: 'Tên *'),
                        validator: (v) =>
                            (v == null || v.trim().isEmpty) ? 'Nhập tên' : null,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _phoneCtrl,
                  enabled: !_saving,
                  keyboardType: TextInputType.phone,
                  textInputAction: TextInputAction.next,
                  decoration: const InputDecoration(
                    labelText: 'Số điện thoại',
                    hintText: 'VD: 0901234567',
                    prefixIcon: Icon(Icons.phone_outlined),
                  ),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _addressCtrl,
                  enabled: !_saving,
                  textInputAction: TextInputAction.done,
                  onFieldSubmitted: (_) => _submit(),
                  decoration: const InputDecoration(
                    labelText: 'Địa chỉ',
                    hintText: 'VD: Cái Bè, Tiền Giang',
                    prefixIcon: Icon(Icons.location_on_outlined),
                  ),
                ),
                const SizedBox(height: 18),
                FilledButton(
                  onPressed: _saving ? null : _submit,
                  child: Text(_saving ? 'Đang lưu...' : 'Lưu thay đổi'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ChangePasswordSheet extends ConsumerStatefulWidget {
  const _ChangePasswordSheet();

  @override
  ConsumerState<_ChangePasswordSheet> createState() =>
      _ChangePasswordSheetState();
}

class _ChangePasswordSheetState extends ConsumerState<_ChangePasswordSheet> {
  final _oldCtrl = TextEditingController();
  final _newCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _saving = false;
  bool _obscureOld = true;
  bool _obscureNew = true;
  String? _formError;

  @override
  void dispose() {
    _oldCtrl.dispose();
    _newCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_saving) return;
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _formError = null;
    });
    try {
      final msg = await ref.read(authServiceProvider).changePassword(
            oldPassword: _oldCtrl.text,
            newPassword: _newCtrl.text,
          );
      if (mounted) Navigator.pop(context, msg);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _formError = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        14,
        20,
        MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: AppColors.inputBorder,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Đổi mật khẩu',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                    ),
                    IconButton(
                      tooltip: 'Đóng',
                      onPressed: _saving ? null : () => Navigator.pop(context),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (_formError != null) ...[
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.dangerBg,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      _formError!,
                      style: const TextStyle(
                        color: AppColors.danger,
                        fontWeight: FontWeight.w700,
                        fontSize: 13,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                TextFormField(
                  controller: _oldCtrl,
                  enabled: !_saving,
                  obscureText: _obscureOld,
                  textInputAction: TextInputAction.next,
                  decoration: InputDecoration(
                    labelText: 'Mật khẩu hiện tại *',
                    prefixIcon: const Icon(Icons.lock_outline_rounded),
                    suffixIcon: IconButton(
                      tooltip: _obscureOld ? 'Hiện mật khẩu' : 'Ẩn mật khẩu',
                      onPressed: () =>
                          setState(() => _obscureOld = !_obscureOld),
                      icon: Icon(
                        _obscureOld
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                      ),
                    ),
                  ),
                  validator: (v) => (v == null || v.isEmpty)
                      ? 'Nhập mật khẩu hiện tại'
                      : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _newCtrl,
                  enabled: !_saving,
                  obscureText: _obscureNew,
                  textInputAction: TextInputAction.next,
                  decoration: InputDecoration(
                    labelText: 'Mật khẩu mới *',
                    hintText: 'Tối thiểu 6 ký tự',
                    prefixIcon: const Icon(Icons.key_outlined),
                    suffixIcon: IconButton(
                      tooltip: _obscureNew ? 'Hiện mật khẩu' : 'Ẩn mật khẩu',
                      onPressed: () =>
                          setState(() => _obscureNew = !_obscureNew),
                      icon: Icon(
                        _obscureNew
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined,
                      ),
                    ),
                  ),
                  validator: (v) => (v == null || v.length < 6)
                      ? 'Mật khẩu tối thiểu 6 ký tự'
                      : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _confirmCtrl,
                  enabled: !_saving,
                  obscureText: _obscureNew,
                  textInputAction: TextInputAction.done,
                  onFieldSubmitted: (_) => _submit(),
                  decoration: const InputDecoration(
                    labelText: 'Xác nhận mật khẩu mới *',
                    prefixIcon: Icon(Icons.key_outlined),
                  ),
                  validator: (v) {
                    if (v != _newCtrl.text) {
                      return 'Mật khẩu xác nhận không khớp';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 18),
                FilledButton(
                  onPressed: _saving ? null : _submit,
                  child: Text(_saving ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
