final RegExp _mongoObjectIdPattern = RegExp(r'^[a-fA-F0-9]{24}$');

const Set<String> _hiddenDetailKeys = {
  'seed_key',
  'seedKey',
  'source',
  '__v',
  'completed',
  'source_product',
  'target_product',
  'source_product_ids',
  'target_product_ids',
  'related_products',
  'children',
  'sources',
};

const Set<String> _statusDetailKeys = {
  'oldStatus',
  'previousStatus',
  'fromStatus',
  'newStatus',
  'toStatus',
  'status',
};

const Map<String, String> _detailLabels = {
  'operation': 'Nghiệp vụ',
  'oldStatus': 'Trạng thái cũ',
  'previousStatus': 'Trạng thái cũ',
  'fromStatus': 'Trạng thái cũ',
  'newStatus': 'Trạng thái mới',
  'toStatus': 'Trạng thái mới',
  'status': 'Trạng thái',
  'reason': 'Lý do',
  'recall_reason': 'Lý do thu hồi',
  'note': 'Ghi chú',
  'recalledQuantity': 'Số lượng thu hồi',
  'recalled_quantity': 'Số lượng thu hồi',
  'quantity': 'Số lượng',
  'unit': 'Đơn vị',
  'balance_before': 'Tồn trước',
  'balance_after': 'Tồn sau',
  'loss_quantity': 'Hao hụt',
  'loss_loss_quantity': 'Hao hụt',
  'loss_rate': 'Tỷ lệ hao hụt',
  'loss_loss_rate': 'Tỷ lệ hao hụt',
  'loss_reason': 'Lý do hao hụt',
  'loss_loss_reason': 'Lý do hao hụt',
  'seedType': 'Loại giống',
  'seedVariety': 'Giống',
  'seedLot': 'Lô hạt giống',
  'seedAmount': 'Lượng giống',
  'seedUnit': 'Đơn vị giống',
  'material': 'Vật tư / giống',
  'germinationRate': 'Tỷ lệ nảy mầm',
  'fertilizerType': 'Loại phân bón',
  'fertilizer': 'Phân bón',
  'feed': 'Thức ăn',
  'amount': 'Lượng dùng',
  'dosage': 'Liều lượng',
  'dosageUnit': 'Đơn vị liều lượng',
  'method': 'Phương pháp',
  'ec': 'EC',
  'ph': 'pH',
  'operator': 'Người thực hiện',
  'wateringMethod': 'Phương pháp tưới',
  'waterVolume': 'Lượng nước',
  'waterUnit': 'Đơn vị nước',
  'waterSource': 'Nguồn nước',
  'soilMoisture': 'Độ ẩm đất',
  'humidity': 'Độ ẩm',
  'pestName': 'Đối tượng sâu bệnh',
  'treatment': 'Biện pháp xử lý',
  'chemicalFree': 'Không dùng hóa chất',
  'preHarvestIntervalDays': 'Thời gian cách ly (ngày)',
  'inspector': 'Người kiểm tra',
  'harvestTeam': 'Tổ thu hoạch',
  'yield': 'Sản lượng',
  'yieldUnit': 'Đơn vị sản lượng',
  'yieldPerHa': 'Năng suất',
  'brix': 'Độ Brix',
  'avgWeightKg': 'Khối lượng trung bình (kg)',
  'qualityGrade': 'Phân hạng',
  'grade': 'Phân hạng',
  'gradeA': 'Tỷ lệ loại A',
  'packageType': 'Quy cách đóng gói',
  'package': 'Quy cách đóng gói',
  'packageCount': 'Số kiện',
  'packageWeightKg': 'Khối lượng kiện (kg)',
  'qcStaff': 'Nhân viên QC',
  'storageTemperatureC': 'Nhiệt độ bảo quản (°C)',
  'temperatureC': 'Nhiệt độ (°C)',
  'temperature': 'Nhiệt độ',
  'vehicle': 'Phương tiện',
  'driver': 'Tài xế',
  'destination': 'Điểm đến',
  'distanceKm': 'Quãng đường (km)',
  'weather': 'Thời tiết',
  'stage': 'Giai đoạn',
  'colorRatio': 'Tỷ lệ màu',
  'flockSize': 'Quy mô đàn',
  'vaccine': 'Vắc-xin',
  'veterinarian': 'Bác sĩ thú y',
  'disinfectant': 'Chất khử trùng',
  'collected': 'Số thu nhặt',
  'rejected': 'Số loại bỏ',
  'trapCount': 'Số bẫy',
  'aiConfidence': 'Độ tin cậy AI',
  'action': 'Biện pháp',
  'result': 'Kết quả',
  'harvestDate': 'Ngày thu hoạch',
  'batch_code': 'Mã lô',
  'nutrientSolution': 'Dung dịch dinh dưỡng',
};

const Map<String, String> _operationLabels = {
  'SPLIT_OUT': 'Tách khỏi lô gốc',
  'SPLIT_IN': 'Nhận từ tách lô',
  'MERGE_OUT': 'Gộp sang lô đích',
  'MERGE_IN': 'Nhận từ gộp lô',
  'SPLIT': 'Tách lô',
  'MERGE': 'Gộp lô',
  'RECALL': 'Thu hồi lô',
};

const Map<String, String> _actionTypeLabels = {
  'SEEDING': 'Gieo hạt',
  'FERTILIZING': 'Bón phân',
  'WATERING': 'Tưới nước',
  'PEST_CONTROL': 'Phòng trừ sâu bệnh',
  'PESTICIDE': 'Phun thuốc BVTV',
  'HARVESTING': 'Thu hoạch',
  'PROCESSING': 'Chế biến',
  'PACKAGING': 'Đóng gói',
  'SHIPPING': 'Vận chuyển',
  'QUALITY_CHECK': 'Kiểm tra chất lượng',
  'STATUS_UPDATE': 'Cập nhật trạng thái',
};

bool isMongoObjectId(dynamic value) {
  if (value is! String) return false;
  return _mongoObjectIdPattern.hasMatch(value.trim());
}

String formatQuantity(num value) {
  final asDouble = value.toDouble();
  if (!asDouble.isFinite) return '0';
  if (asDouble == asDouble.roundToDouble()) {
    return asDouble.toStringAsFixed(0);
  }
  final fixed = asDouble.toStringAsFixed(2);
  return fixed.replaceFirst(RegExp(r'\.?0+$'), '');
}

String productStatusLabel(String value) {
  switch (value.toLowerCase()) {
    case 'draft':
      return 'Bản nháp';
    case 'active':
      return 'Đang theo dõi';
    case 'completed':
      return 'Hoàn thành';
    case 'recalled':
      return 'Đã thu hồi';
    default:
      return value.isEmpty ? 'Chưa cập nhật' : value;
  }
}

String actionTypeLabel(String actionType) {
  return _actionTypeLabels[actionType] ??
      (actionType.isEmpty ? 'Nhật ký' : actionType);
}

String operationLabel(String value) {
  return _operationLabels[value] ?? value;
}

String effectiveCertificationStatus(String? rawStatus, dynamic rawExpiryDate) {
  final status = (rawStatus ?? '').trim().toLowerCase();
  if (status == 'revoked') return 'revoked';
  if (status == 'expired') return 'expired';
  final expiry = rawExpiryDate is DateTime
      ? rawExpiryDate
      : rawExpiryDate != null
      ? DateTime.tryParse(rawExpiryDate.toString())
      : null;
  if (expiry != null && expiry.isBefore(DateTime.now())) {
    return 'expired';
  }
  return status.isEmpty ? 'valid' : status;
}

String certificationStatusLabel(String status) {
  switch (status.toLowerCase()) {
    case 'valid':
      return 'Còn hiệu lực';
    case 'expired':
      return 'Hết hạn';
    case 'revoked':
      return 'Đã thu hồi';
    default:
      return status;
  }
}

String farmingAreaStatusLabel(String? status) {
  switch ((status ?? 'active').toLowerCase()) {
    case 'inactive':
      return 'Tạm ngưng';
    case 'active':
    default:
      return 'Đang hoạt động';
  }
}

String detailLabel(String key) {
  final mapped = _detailLabels[key];
  if (mapped != null) return mapped;
  final spaced = key
      .replaceAllMapped(
        RegExp(r'([a-z0-9])([A-Z])'),
        (match) => '${match.group(1)} ${match.group(2)}',
      )
      .replaceAll('_', ' ')
      .trim();
  if (spaced.isEmpty) return key;
  return spaced[0].toUpperCase() + spaced.substring(1);
}

String? _formatDetailValue(String key, dynamic value) {
  if (value == null) return null;
  if (value is bool) return value ? 'Có' : 'Không';
  if (value is num) {
    if (key == 'loss_rate' || key == 'loss_loss_rate') {
      final percent = value <= 1 ? value * 100 : value;
      return '${formatQuantity(percent)}%';
    }
    return formatQuantity(value);
  }
  if (value is String) {
    final trimmed = value.trim();
    if (trimmed.isEmpty || isMongoObjectId(trimmed)) return null;
    if (_statusDetailKeys.contains(key)) {
      return productStatusLabel(trimmed);
    }
    if (key == 'operation') {
      return operationLabel(trimmed);
    }
    return trimmed;
  }
  if (value is List) {
    final formattedItems = value
        .map((item) => _formatDetailValue(key, item))
        .whereType<String>()
        .where((item) => item.isNotEmpty)
        .toList();
    if (formattedItems.isEmpty) return null;
    return formattedItems.join(', ');
  }
  if (value is Map) {
    final parts = <String>[];
    for (final entry in value.entries) {
      final entryKey = entry.key.toString();
      if (_hiddenDetailKeys.contains(entryKey)) continue;
      final formatted = _formatDetailValue(entryKey, entry.value);
      if (formatted != null && formatted.isNotEmpty) {
        parts.add('${detailLabel(entryKey)}: $formatted');
      }
    }
    return parts.isEmpty ? null : parts.join(' • ');
  }
  final text = value.toString().trim();
  if (text.isEmpty || isMongoObjectId(text)) return null;
  return text;
}

/// Converts raw event `details` into localized, user-facing `(label, value)` pairs,
/// filtering out internal metadata keys, empty values, zero-loss noise, and raw MongoDB ObjectIds.
List<(String, String)> readableTraceDetails(Map<String, dynamic>? details) {
  if (details == null || details.isEmpty) return const [];

  final items = <(String, String)>[];
  final operation = details['operation']?.toString().trim();
  if (operation != null && operation.isNotEmpty && !isMongoObjectId(operation)) {
    items.add((detailLabel('operation'), operationLabel(operation)));
  }

  void addEntry(String key, dynamic value) {
    if (value == null || key == 'operation' || _hiddenDetailKeys.contains(key)) {
      return;
    }

    if (key == 'loss' && value is Map) {
      final qty = value['loss_quantity'];
      final numQty = qty is num ? qty.toDouble() : double.tryParse('$qty') ?? 0;
      if (numQty <= 0) return;
      for (final entry in value.entries) {
        addEntry('loss_${entry.key}', entry.value);
      }
      return;
    }

    if (value is Map) {
      for (final entry in value.entries) {
        addEntry('${key}_${entry.key}', entry.value);
      }
      return;
    }

    final formatted = _formatDetailValue(key, value);
    if (formatted == null || formatted.isEmpty) return;
    items.add((detailLabel(key), formatted));
  }

  for (final entry in details.entries) {
    addEntry(entry.key, entry.value);
  }

  return items;
}
