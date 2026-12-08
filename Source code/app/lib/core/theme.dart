import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AppColors {
  static const forest = Color(0xFF123222);
  static const pine = Color(0xFF1F7A3E);
  static const leaf = Color(0xFF56AD62);
  static const moss = Color(0xFFE8F4EA);
  static const wheat = Color(0xFFF5E8C6);
  static const canvas = Color(0xFFF5F7F4);
  static const surface = Color(0xFFFFFFFF);
  static const surfaceSubtle = Color(0xFFF0F4EF);
  static const border = Color(0xFFDFE6DF);
  static const inputBorder = Color(0xFFCBD5CD);
  static const ink = Color(0xFF16271E);
  static const muted = Color(0xFF52665B);
  static const warning = Color(0xFFB45309);
  static const warningBg = Color(0xFFFEF3C7);
  static const danger = Color(0xFFC83333);
  static const dangerBg = Color(0xFFFEE2E2);
  static const glassFill = Color(0xFFFFFFFF);
  static const glassLine = Color(0xFFDFE6DF);
}

const SystemUiOverlayStyle kLightSystemOverlay = SystemUiOverlayStyle(
  statusBarColor: Colors.transparent,
  statusBarIconBrightness: Brightness.dark,
  statusBarBrightness: Brightness.light,
  systemNavigationBarColor: Colors.white,
  systemNavigationBarIconBrightness: Brightness.dark,
);

const SystemUiOverlayStyle kDarkSystemOverlay = SystemUiOverlayStyle(
  statusBarColor: Colors.transparent,
  statusBarIconBrightness: Brightness.light,
  statusBarBrightness: Brightness.dark,
  systemNavigationBarColor: Colors.white,
  systemNavigationBarIconBrightness: Brightness.dark,
);

final appTheme = ThemeData(
  fontFamily: 'Roboto',
  useMaterial3: true,
  colorScheme: ColorScheme.fromSeed(
    seedColor: AppColors.pine,
    primary: AppColors.pine,
    onPrimary: Colors.white,
    secondary: AppColors.leaf,
    tertiary: AppColors.wheat,
    surface: AppColors.surface,
    onSurface: AppColors.ink,
    error: AppColors.danger,
    brightness: Brightness.light,
  ),
  scaffoldBackgroundColor: AppColors.canvas,
  canvasColor: AppColors.canvas,
  dividerColor: AppColors.border,
  dividerTheme: const DividerThemeData(
    color: AppColors.border,
    thickness: 1,
    space: 1,
  ),
  splashColor: AppColors.pine.withValues(alpha: 0.08),
  highlightColor: AppColors.pine.withValues(alpha: 0.04),
  textTheme: const TextTheme(
    displaySmall: TextStyle(
      fontSize: 30,
      fontWeight: FontWeight.w800,
      letterSpacing: -0.6,
      color: AppColors.ink,
      height: 1.12,
    ),
    headlineMedium: TextStyle(
      fontSize: 24,
      fontWeight: FontWeight.w800,
      letterSpacing: -0.4,
      color: AppColors.ink,
      height: 1.2,
    ),
    headlineSmall: TextStyle(
      fontSize: 20,
      fontWeight: FontWeight.w800,
      letterSpacing: -0.25,
      color: AppColors.ink,
      height: 1.25,
    ),
    titleLarge: TextStyle(
      fontSize: 18,
      fontWeight: FontWeight.w800,
      color: AppColors.ink,
      height: 1.28,
    ),
    titleMedium: TextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w700,
      color: AppColors.ink,
      height: 1.35,
    ),
    bodyLarge: TextStyle(
      fontSize: 15,
      height: 1.5,
      color: AppColors.ink,
    ),
    bodyMedium: TextStyle(
      fontSize: 14,
      height: 1.48,
      color: AppColors.muted,
    ),
    bodySmall: TextStyle(
      fontSize: 12,
      height: 1.4,
      color: AppColors.muted,
    ),
    labelLarge: TextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w700,
      color: Colors.white,
    ),
  ),
  appBarTheme: const AppBarTheme(
    backgroundColor: AppColors.surface,
    foregroundColor: AppColors.ink,
    surfaceTintColor: Colors.transparent,
    systemOverlayStyle: kLightSystemOverlay,
    centerTitle: false,
    elevation: 0,
    scrolledUnderElevation: 0.5,
    shadowColor: Color(0x14123222),
    titleTextStyle: TextStyle(
      fontSize: 19,
      fontWeight: FontWeight.w800,
      color: AppColors.ink,
      letterSpacing: -0.2,
    ),
    iconTheme: IconThemeData(color: AppColors.ink),
  ),
  tabBarTheme: const TabBarThemeData(
    labelColor: AppColors.pine,
    unselectedLabelColor: AppColors.muted,
    indicatorColor: AppColors.pine,
    indicatorSize: TabBarIndicatorSize.label,
    dividerColor: AppColors.border,
    labelStyle: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
    unselectedLabelStyle: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
  ),
  cardTheme: CardThemeData(
    color: AppColors.surface,
    elevation: 0,
    surfaceTintColor: Colors.transparent,
    shadowColor: const Color(0x1412291C),
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(16),
      side: const BorderSide(color: AppColors.border),
    ),
    margin: EdgeInsets.zero,
  ),
  dialogTheme: DialogThemeData(
    backgroundColor: AppColors.surface,
    surfaceTintColor: Colors.transparent,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    titleTextStyle: const TextStyle(
      fontSize: 18,
      fontWeight: FontWeight.w800,
      color: AppColors.ink,
    ),
    contentTextStyle: const TextStyle(
      fontSize: 14,
      height: 1.5,
      color: AppColors.muted,
    ),
  ),
  bottomSheetTheme: const BottomSheetThemeData(
    backgroundColor: AppColors.surface,
    surfaceTintColor: Colors.transparent,
    showDragHandle: false,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
  ),
  snackBarTheme: SnackBarThemeData(
    behavior: SnackBarBehavior.floating,
    backgroundColor: AppColors.forest,
    contentTextStyle: const TextStyle(
      color: Colors.white,
      fontSize: 14,
      fontWeight: FontWeight.w600,
    ),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
  ),
  floatingActionButtonTheme: FloatingActionButtonThemeData(
    backgroundColor: AppColors.pine,
    foregroundColor: Colors.white,
    elevation: 3,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
  ),
  inputDecorationTheme: InputDecorationTheme(
    filled: true,
    fillColor: AppColors.surface,
    isDense: false,
    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
    labelStyle: const TextStyle(
      color: AppColors.muted,
      fontSize: 14,
      fontWeight: FontWeight.w500,
    ),
    floatingLabelStyle: const TextStyle(
      color: AppColors.pine,
      fontSize: 13,
      fontWeight: FontWeight.w700,
    ),
    hintStyle: TextStyle(
      color: AppColors.muted.withValues(alpha: 0.72),
      fontSize: 14,
    ),
    prefixIconColor: AppColors.pine,
    suffixIconColor: AppColors.muted,
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.inputBorder),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.inputBorder),
    ),
    disabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.border),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.pine, width: 1.6),
    ),
    errorBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.danger),
    ),
    focusedErrorBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: const BorderSide(color: AppColors.danger, width: 1.6),
    ),
  ),
  filledButtonTheme: FilledButtonThemeData(
    style: FilledButton.styleFrom(
      backgroundColor: AppColors.pine,
      foregroundColor: Colors.white,
      disabledBackgroundColor: AppColors.pine.withValues(alpha: 0.36),
      disabledForegroundColor: Colors.white.withValues(alpha: 0.85),
      minimumSize: const Size(0, 50),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      elevation: 0,
    ),
  ),
  elevatedButtonTheme: ElevatedButtonThemeData(
    style: ElevatedButton.styleFrom(
      elevation: 0,
      backgroundColor: AppColors.moss,
      foregroundColor: AppColors.forest,
      minimumSize: const Size(0, 50),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
    ),
  ),
  outlinedButtonTheme: OutlinedButtonThemeData(
    style: OutlinedButton.styleFrom(
      minimumSize: const Size(0, 48),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      foregroundColor: AppColors.ink,
      backgroundColor: AppColors.surface,
      side: const BorderSide(color: AppColors.inputBorder),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
    ),
  ),
  textButtonTheme: TextButtonThemeData(
    style: TextButton.styleFrom(
      foregroundColor: AppColors.pine,
      minimumSize: const Size(44, 44),
      textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
    ),
  ),
  segmentedButtonTheme: SegmentedButtonThemeData(
    style: ButtonStyle(
      backgroundColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return AppColors.pine;
        return AppColors.surface;
      }),
      foregroundColor: WidgetStateProperty.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return Colors.white;
        return AppColors.ink;
      }),
      side: WidgetStatePropertyAll(const BorderSide(color: AppColors.inputBorder)),
      textStyle: const WidgetStatePropertyAll(
        TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
      ),
      shape: WidgetStatePropertyAll(
        RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
  ),
  chipTheme: ChipThemeData(
    backgroundColor: AppColors.surface,
    selectedColor: AppColors.pine,
    secondarySelectedColor: AppColors.pine,
    checkmarkColor: Colors.white,
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
    labelStyle: TextStyle(
      color: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return Colors.white;
        return AppColors.ink;
      }),
      fontSize: 13,
      fontWeight: FontWeight.w700,
    ),
    secondaryLabelStyle: const TextStyle(
      color: Colors.white,
      fontSize: 13,
      fontWeight: FontWeight.w700,
    ),
    side: WidgetStateBorderSide.resolveWith((states) {
      final selected = states.contains(WidgetState.selected);
      return BorderSide(
        color: selected ? AppColors.pine : AppColors.inputBorder,
      );
    }),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
  ),
);
