import 'dart:async';

import 'package:app/core/api_client.dart';
import 'package:app/models/batch.dart';
import 'package:app/models/farming_area.dart';
import 'package:app/models/trace_event.dart';
import 'package:app/providers/providers.dart';
import 'package:app/screens/edit_product_screen.dart';
import 'package:app/screens/farmer/farmer_dashboard_screen.dart';
import 'package:app/screens/management_hub_screen.dart';
import 'package:app/screens/timeline_dashboard_screen.dart';
import 'package:app/services/management_service.dart';
import 'package:app/utils/trace_formatters.dart';
import 'package:app/widgets/trace_timeline_item.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeManagementService extends ManagementService {
  bool? lastFarmingAreasAll;
  bool? lastInspectionsAll;
  List<Map<String, dynamic>> areas = const [];
  List<Map<String, dynamic>> inspections = const [];
  List<Map<String, dynamic>> certifications = const [];
  Completer<List<Map<String, dynamic>>>? areasCompleter;

  @override
  Future<List<Map<String, dynamic>>> getFarmingAreas({bool all = false}) async {
    lastFarmingAreasAll = all;
    if (areasCompleter != null) return areasCompleter!.future;
    return areas;
  }

  @override
  Future<List<Map<String, dynamic>>> getQualityInspections({
    bool all = false,
  }) async {
    lastInspectionsAll = all;
    return inspections;
  }

  @override
  Future<List<Map<String, dynamic>>> getCertifications() async {
    return certifications;
  }
}

void main() {
  group('trace_formatters', () {
    test('translates status/recall/inventory keys and strips raw ObjectIds', () {
      final details = readableTraceDetails({
        'operation': 'SPLIT_OUT',
        'oldStatus': 'active',
        'newStatus': 'recalled',
        'recalledQuantity': 12.5,
        'balance_before': 100,
        'balance_after': 87.5,
        'source_product_ids': ['6b2000000000000000000001'],
        'children': ['6b2000000000000000000002'],
        'source_product': '6b2000000000000000000003',
        'customInternalRef': '6b2000000000000000000004',
        'reason': 'Phát hiện lỗi bao bì',
        'loss': {'loss_quantity': 0, 'loss_rate': 0},
      });

      final asMap = {for (final entry in details) entry.$1: entry.$2};
      expect(asMap['Nghiệp vụ'], 'Tách khỏi lô gốc');
      expect(asMap['Trạng thái cũ'], 'Đang theo dõi');
      expect(asMap['Trạng thái mới'], 'Đã thu hồi');
      expect(asMap['Số lượng thu hồi'], '12.5');
      expect(asMap['Tồn trước'], '100');
      expect(asMap['Tồn sau'], '87.5');
      expect(asMap['Lý do'], 'Phát hiện lỗi bao bì');
      expect(
        details.any((entry) => entry.$2.contains('6b200000000000000000000')),
        isFalse,
      );
      expect(asMap.containsKey('Hao hụt'), isFalse);
    });

    test('shows non-zero loss details and formats decimal quantities cleanly', () {
      expect(formatQuantity(100), '100');
      expect(formatQuantity(12.5), '12.5');
      expect(formatQuantity(12.25), '12.25');
      expect(formatQuantity(0.75), '0.75');

      final details = readableTraceDetails({
        'loss': {
          'loss_quantity': 2.5,
          'loss_rate': 0.05,
          'loss_reason': 'Loại bỏ quả dập',
        },
      });
      final asMap = {for (final entry in details) entry.$1: entry.$2};
      expect(asMap['Hao hụt'], '2.5');
      expect(asMap['Tỷ lệ hao hụt'], '5%');
      expect(asMap['Lý do hao hụt'], 'Loại bỏ quả dập');
    });

    test('FarmingAreaCertification parses document_url and computes effective status', () {
      final expired = FarmingAreaCertification.fromJson({
        '_id': 'c1',
        'name': 'VietGAP 2024',
        'type': 'VietGAP',
        'status': 'valid',
        'expiry_date': '2020-01-01T00:00:00Z',
        'document_url': 'https://example.com/cert.pdf',
      });
      expect(expired.effectiveStatus, 'expired');
      expect(expired.isValid, isFalse);
      expect(expired.documentUrl, 'https://example.com/cert.pdf');

      final revoked = FarmingAreaCertification.fromJson({
        '_id': 'c2',
        'name': 'GlobalGAP',
        'type': 'GlobalGAP',
        'status': 'revoked',
        'expiry_date': '2099-01-01T00:00:00Z',
      });
      expect(revoked.effectiveStatus, 'revoked');
      expect(revoked.isValid, isFalse);
      expect(revoked.statusLabel, 'Đã thu hồi');
    });

    test('Batch.fromJson does not leak unpopulated ObjectId into farmingAreaName and resolveMediaUrl resolves relative paths', () {
      final batch = Batch.fromJson({
        '_id': '6b2000000000000000000099',
        'batchId': '6b2000000000000000000099',
        'productName': 'Dưa lưới',
        'productType': 'Dưa lưới',
        'origin': 'Củ Chi',
        'description': 'Mô tả',
        'status': 'active',
        'farming_area': '6b1000000000000000000001',
      });
      expect(batch.farmingAreaId, '6b1000000000000000000001');
      expect(batch.farmingAreaName, isEmpty);

      expect(
        resolveMediaUrl(
          '/uploads/cert.pdf',
          baseUrl: 'http://10.0.2.2:5000/api/v1',
        ),
        'http://10.0.2.2:5000/uploads/cert.pdf',
      );
    });
  });

  group('Flutter screen regressions', () {
    testWidgets('TraceTimelineItem hides raw English keys and ObjectIds', (
      tester,
    ) async {
      final event = TraceEvent(
        id: 'e1',
        product: 'p1',
        batchId: 'p1',
        eventType: 'STATUS_UPDATE',
        description: 'Thu hồi lô hàng',
        details: {
          'oldStatus': 'active',
          'newStatus': 'recalled',
          'recalledQuantity': 5.5,
          'source_product_ids': ['6b2000000000000000000001'],
        },
        images: const [],
        onChainStatus: 'skipped',
        createdAt: DateTime(2026, 12, 1, 10, 0),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: TraceTimelineItem(
                event: event,
                dateText: '01/12/2026 10:00',
                isLast: true,
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Thu hồi lô hàng'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Trạng thái cũ: Đang theo dõi'), findsOneWidget);
      expect(find.textContaining('Trạng thái mới: Đã thu hồi'), findsOneWidget);
      expect(find.textContaining('Số lượng thu hồi: 5.5'), findsOneWidget);
      expect(find.textContaining('oldStatus'), findsNothing);
      expect(find.textContaining('source_product_ids'), findsNothing);
      expect(find.textContaining('6b2000000000000000000001'), findsNothing);
    });

    testWidgets(
      'TimelineDashboardScreen selects latest event, hides QR for draft, preserves decimal inventory',
      (tester) async {
        final draftBatch = Batch(
          id: '6b2000000000000000000010',
          batchId: '6b2000000000000000000010',
          batchCode: 'XOAI-2026-0001',
          productName: 'Xoài Cát Hòa Lộc',
          productType: 'Xoài',
          origin: 'Đồng Tháp',
          description: 'Lô nháp thử nghiệm',
          status: 'draft',
          initialQuantity: 25.5,
          currentQuantity: 12.5,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: [
            BatchEvent(
              id: 'ev1',
              actionType: 'SEEDING',
              note: 'Mốc 1',
              details: const {},
              imageUrls: const [],
              videoUrls: const [],
              dataHash: null,
              transactionHash: null,
              blockNumber: null,
              actor: 'Nông dân A',
              onChainStatus: 'confirmed',
              createdAt: DateTime(2026, 10, 1),
            ),
            BatchEvent(
              id: 'ev2',
              actionType: 'WATERING',
              note: 'Mốc 2',
              details: const {},
              imageUrls: const [],
              videoUrls: const [],
              dataHash: null,
              transactionHash: null,
              blockNumber: null,
              actor: 'Nông dân A',
              onChainStatus: 'confirmed',
              createdAt: DateTime(2026, 10, 5),
            ),
            BatchEvent(
              id: 'ev3',
              actionType: 'HARVESTING',
              note: 'Mốc 3 cũ',
              details: const {},
              imageUrls: const [],
              videoUrls: const [],
              dataHash: null,
              transactionHash: null,
              blockNumber: null,
              actor: 'Nông dân A',
              onChainStatus: 'confirmed',
              createdAt: DateTime(2026, 10, 10),
            ),
            BatchEvent(
              id: 'ev4',
              actionType: 'PACKAGING',
              note: 'Mốc 4 mới nhất',
              details: const {},
              imageUrls: const [],
              videoUrls: const [],
              dataHash: null,
              transactionHash: null,
              blockNumber: null,
              actor: 'Nông dân A',
              onChainStatus: 'confirmed',
              createdAt: DateTime(2026, 10, 15),
            ),
          ],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              batchTimelineProvider(
                draftBatch.batchId,
              ).overrideWith((ref) async => draftBatch),
            ],
            child: MaterialApp(
              home: TimelineDashboardScreen(initialBatchId: draftBatch.batchId),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Draft batch must hide public QR action
        expect(find.text('Xem QR'), findsNothing);
        expect(find.text('QR bản nháp'), findsOneWidget);

        // Scroll down to detail card: latest event (ev4) must be selected, NOT ev3 (events[2])
        await tester.scrollUntilVisible(
          find.text('Mốc 4 mới nhất'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Mốc 4 mới nhất'), findsOneWidget);
        expect(find.text('Mốc 3 cũ'), findsNothing);

        // Scroll back up to switch to Tổng quan tab and verify decimal quantity 12.5 is preserved
        await tester.scrollUntilVisible(
          find.text('Tổng quan'),
          -250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Tổng quan'));
        await tester.pumpAndSettle();
        expect(find.text('12.5'), findsOneWidget);
      },
    );

    testWidgets(
      'EditProductScreen shows batchCode, loads all areas for admin, and actually selects farmer area after async load',
      (tester) async {
        final areasCompleter = Completer<List<Map<String, dynamic>>>();
        final fakeMgmt = _FakeManagementService()
          ..areasCompleter = areasCompleter;

        final batch = Batch(
          id: '6b2000000000000000000020',
          batchId: '6b2000000000000000000020',
          batchCode: 'XOAI-2026-0099',
          productName: 'Xoài Cát',
          productType: 'Xoài',
          farmingAreaId: 'area-farmer',
          farmingAreaName: 'Vùng Nông Hộ',
          origin: 'Đồng Tháp',
          description: 'Mô tả',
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
                (ref) => {
                  'user': {'role': 'admin'},
                },
              ),
              managementServiceProvider.overrideWithValue(fakeMgmt),
            ],
            child: MaterialApp(home: EditProductScreen(batch: batch)),
          ),
        );
        // Frame 1: areas still loading (_areas is empty)
        await tester.pump();

        // Complete async area loading after initial frame
        areasCompleter.complete([
          {'_id': 'area-admin', 'name': 'Vùng Admin', 'address': 'Hà Nội'},
          {
            '_id': 'area-farmer',
            'name': 'Vùng Nông Hộ',
            'address': 'Đồng Tháp',
          },
        ]);
        await tester.pumpAndSettle();

        expect(fakeMgmt.lastFarmingAreasAll, isTrue);
        expect(find.text('Mã lô: XOAI-2026-0099'), findsOneWidget);
        expect(find.text('Mã lô: 6b2000000000000000000020'), findsNothing);

        // Verify the DropdownButton actually has value == 'area-farmer' (not blank/null)
        final areaDropdownFinder = find.byWidgetPredicate(
          (widget) =>
              widget is DropdownButton<String> &&
              (widget.items?.any((item) => item.value == 'area-farmer') ??
                  false),
        );
        expect(areaDropdownFinder, findsOneWidget);
        final areaDropdown = tester.widget<DropdownButton<String>>(
          areaDropdownFinder,
        );
        expect(areaDropdown.value, 'area-farmer');
      },
    );

    testWidgets(
      'FarmerDashboardScreen hides journal and split/merge/recall actions for recalled batches',
      (tester) async {
        final recalledBatch = Batch(
          id: '6b2000000000000000000030',
          batchId: '6b2000000000000000000030',
          batchCode: 'CA-2026-0001',
          productName: 'Cà chua đã thu hồi',
          productType: 'Cà chua',
          origin: 'Đà Lạt',
          description: 'Lô đã thu hồi',
          status: 'recalled',
          initialQuantity: 50,
          currentQuantity: 0,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'farmer', 'name': 'Nông hộ A'},
                },
              ),
              batchListProvider.overrideWith((ref) async => [recalledBatch]),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: const MaterialApp(
              home: Scaffold(body: FarmerDashboardScreen()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.text('Tất cả (1)'),
          250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('Tất cả (1)'));
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.text('Cà chua đã thu hồi'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Cà chua đã thu hồi'), findsOneWidget);

        await tester.tap(find.byIcon(Icons.more_horiz_rounded));
        await tester.pumpAndSettle();

        expect(find.text('Mở timeline'), findsOneWidget);
        expect(find.text('Thêm nhật ký'), findsNothing);
        expect(find.text('Tách, gộp, thu hồi'), findsNothing);
      },
    );

    testWidgets(
      'ManagementHubScreen loads all data for admin, displays area status and certification document_url',
      (tester) async {
        final fakeMgmt = _FakeManagementService()
          ..areas = [
            {
              '_id': 'a1',
              'name': 'Vùng Củ Chi',
              'address': 'TP.HCM',
              'area_size': 2.5,
              'status': 'inactive',
            },
          ]
          ..inspections = const []
          ..certifications = [
            {
              '_id': 'cert1',
              'name': 'VietGAP Rau Sạch',
              'type': 'VietGAP',
              'issuing_authority': 'Sở NN&PTNT',
              'certificate_number': 'VG-001',
              'status': 'valid',
              'expiry_date': '2020-01-01T00:00:00Z',
              'document_url': 'https://example.com/vietgap.pdf',
            },
          ];

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'admin'},
                },
              ),
              managementServiceProvider.overrideWithValue(fakeMgmt),
            ],
            child: const MaterialApp(home: ManagementHubScreen(initialTab: 1)),
          ),
        );
        await tester.pumpAndSettle();

        expect(fakeMgmt.lastFarmingAreasAll, isTrue);
        expect(fakeMgmt.lastInspectionsAll, isTrue);
        expect(find.text('Vùng Củ Chi'), findsOneWidget);
        expect(find.text('TẠM NGƯNG'), findsOneWidget);

        await tester.tap(find.text('Chứng nhận'));
        await tester.pumpAndSettle();

        expect(find.text('VietGAP Rau Sạch'), findsOneWidget);
        expect(find.text('HẾT HẠN'), findsOneWidget);
        expect(find.text('Xem tài liệu'), findsOneWidget);
      },
    );

    testWidgets(
      'FarmerDashboardScreen renders draft status as Bản nháp and preserves decimal quantity',
      (tester) async {
        final draftBatch = Batch(
          id: '6b2000000000000000000040',
          batchId: '6b2000000000000000000040',
          batchCode: 'RAU-2026-0005',
          productName: 'Rau Cải Nháp',
          productType: 'Rau',
          origin: 'Đà Lạt',
          description: 'Lô nháp thử nghiệm tồn thập phân',
          status: 'draft',
          initialQuantity: 12.5,
          currentQuantity: 12.5,
          unit: 'kg',
          qrCodeUrl: '',
          liveCameras: const [],
          events: const [],
        );

        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              authStateProvider.overrideWith(
                (ref) => {
                  'user': {'role': 'farmer', 'name': 'Nông hộ B'},
                },
              ),
              batchListProvider.overrideWith((ref) async => [draftBatch]),
              unreadNotificationCountProvider.overrideWith((ref) async => 0),
            ],
            child: const MaterialApp(
              home: Scaffold(body: FarmerDashboardScreen()),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.text('Rau Cải Nháp'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text('Bản nháp'), findsOneWidget);
        expect(find.text('Sắp thu hoạch'), findsNothing);
        expect(find.text('12.5 kg'), findsAtLeastNWidgets(1));
        expect(find.text('13 kg'), findsNothing);
      },
    );
  });
}
