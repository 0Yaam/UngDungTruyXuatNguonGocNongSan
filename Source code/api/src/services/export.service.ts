import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import QRCode from 'qrcode';
import path from 'path';
import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import { BadRequestError, NotFoundError } from '../utils/errors';
import env from '../config/env';

interface ProductFilter {
  status?: string;
  category?: string;
  type?: string;
  created_by?: string;
}

const FONT_REGULAR = 'AgriTrace-Regular';
const FONT_BOLD = 'AgriTrace-Bold';
const dejavuPackageRoot = path.dirname(
  require.resolve('dejavu-fonts-ttf/package.json')
);
const fontRegularPath = path.join(dejavuPackageRoot, 'ttf', 'DejaVuSans.ttf');
const fontBoldPath = path.join(
  dejavuPackageRoot,
  'ttf',
  'DejaVuSans-Bold.ttf'
);

const registerPdfFonts = (doc: PDFKit.PDFDocument) => {
  doc.registerFont(FONT_REGULAR, fontRegularPath);
  doc.registerFont(FONT_BOLD, fontBoldPath);
  doc.font(FONT_REGULAR);
};

const formatDate = (date: Date): string => {
  return new Intl.DateTimeFormat('vi-VN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

const getBlockchainStatus = (event: any): string => {
  switch (event.onChainStatus) {
    case 'confirmed':
      return 'Đã xác thực trên Blockchain';
    case 'pending':
      return 'Đang chờ xác thực';
    case 'failed':
      return 'Xác thực thất bại';
    case 'skipped':
      return 'Không ghi Blockchain';
    default:
      return 'Không xác định';
  }
};

const sanitizeExcelCell = (value: string | undefined | null): string => {
  const str = String(value ?? '');
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
};

const PRODUCT_STATUS_LABELS: Record<string, string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Hoàn tất',
  recalled: 'Đã thu hồi',
};

const getEventTypeName = (eventType: string): string => {
  const typeNames: Record<string, string> = {
    SEEDING: 'Gieo hạt',
    FERTILIZING: 'Bón phân',
    WATERING: 'Tưới nước',
    PEST_CONTROL: 'Kiểm soát sâu bệnh',
    HARVESTING: 'Thu hoạch',
    PACKAGING: 'Đóng gói',
    SHIPPING: 'Vận chuyển',
    STATUS_UPDATE: 'Cập nhật trạng thái',
  };
  return typeNames[eventType] || eventType;
};

interface ExportActor {
  userId?: string;
  role?: string;
}

const buildExportProductQuery = (productId: string, actor?: ExportActor): Record<string, unknown> => {
  const query: Record<string, unknown> = { _id: productId, isDeleted: { $ne: true } };
  if (!actor?.role || actor.role === 'consumer') {
    query.status = { $ne: 'draft' };
  } else if (actor.role === 'farmer' && actor.userId) {
    query.$or = [{ status: { $ne: 'draft' } }, { created_by: actor.userId }];
  }
  return query;
};

const TIMELINE_DETAIL_LABELS: Record<string, string> = {
  operator: 'Người thực hiện',
  material: 'Vật tư / giống',
  dosage: 'Liều lượng',
  oldStatus: 'Trạng thái cũ',
  newStatus: 'Trạng thái mới',
  previousStatus: 'Trạng thái cũ',
  fromStatus: 'Trạng thái cũ',
  toStatus: 'Trạng thái mới',
  reason: 'Lý do',
  note: 'Ghi chú',
  quantity: 'Số lượng',
  unit: 'Đơn vị',
  recalledQuantity: 'SL thu hồi',
  balance_before: 'Tồn trước',
  balance_after: 'Tồn sau',
  operation: 'Nghiệp vụ',
  seedVariety: 'Giống',
  fertilizer: 'Phân bón',
  treatment: 'Xử lý',
  vehicle: 'Phương tiện',
  driver: 'Tài xế',
  destination: 'Điểm đến',
};

const OPERATION_LABELS: Record<string, string> = {
  SPLIT_OUT: 'Tách lô (xuất)',
  SPLIT_IN: 'Tách lô (nhận)',
  MERGE_OUT: 'Gộp lô (xuất)',
  MERGE_IN: 'Gộp lô (nhận)',
  RECALL: 'Thu hồi lô',
  INITIAL: 'Khởi tạo tồn kho',
  ADJUSTMENT: 'Điều chỉnh tồn kho',
  LOSS: 'Hao hụt',
};

const HIDDEN_TIMELINE_KEYS = new Set([
  'seed_key',
  'seedKey',
  'source',
  'children',
  'sources',
  'source_product',
  'target_product',
  'source_product_ids',
  'target_product_ids',
  'related_products',
  'loss',
  'completed',
  '__v',
  'batchId',
  'product',
  'recorded_by',
  'onChainBatchId',
]);

const isMongoObjectId = (value: unknown): boolean =>
  typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value.trim());

const isHiddenTimelineValue = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return true;
  if (isMongoObjectId(value)) return true;
  if (Array.isArray(value)) {
    const cleaned = value.filter((item) => !isMongoObjectId(item) && item !== null && item !== undefined && item !== '');
    return cleaned.length === 0;
  }
  if (typeof value === 'object') return true;
  return false;
};

const STATUS_DETAIL_KEYS = new Set(['oldStatus', 'newStatus', 'previousStatus', 'fromStatus', 'toStatus']);

const formatTimelineDetail = (key: string, value: unknown): string => {
  const label = TIMELINE_DETAIL_LABELS[key] || key;
  if (STATUS_DETAIL_KEYS.has(key) && typeof value === 'string') {
    return `${label}: ${PRODUCT_STATUS_LABELS[value] || value}`;
  }
  if (key === 'operation' && typeof value === 'string') {
    return `${label}: ${OPERATION_LABELS[value] || value}`;
  }
  if (typeof value === 'boolean') return `${label}: ${value ? 'Có' : 'Không'}`;
  if (Array.isArray(value)) {
    const cleaned = value.filter((item) => !isMongoObjectId(item) && item !== null && item !== undefined && item !== '');
    return `${label}: ${cleaned.map(String).join(', ')}`;
  }
  return `${label}: ${String(value)}`;
};

export const exportProductToPDF = async (productId: string, actor?: ExportActor): Promise<Buffer> => {
  const product = await Product.findOne(buildExportProductQuery(productId, actor))
    .populate('created_by', 'first_name last_name email')
    .populate('farming_area', 'name address');

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  const events = await TraceEvent.find({ product: productId })
    .populate('recorded_by', 'first_name last_name')
    .sort({ createdAt: 1 });

  const isDraft = product.status === 'draft';
  let qrCodeBuffer: Buffer | null = null;
  if (!isDraft) {
    const traceUrl = `${env.FRONTEND_URL}/trace/${product.batch_code || productId}`;
    const qrCodeDataUrl = await QRCode.toDataURL(traceUrl, { width: 150, margin: 1 });
    qrCodeBuffer = Buffer.from(qrCodeDataUrl.split(',')[1], 'base64');
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerPdfFonts(doc);

    // Header
    doc.fontSize(24).font(FONT_BOLD).text('BÁO CÁO TRUY XUẤT NGUỒN GỐC', { align: 'center' });
    doc.moveDown(0.5);
    doc.fontSize(10).font(FONT_REGULAR).text(`Ngày tạo: ${formatDate(new Date())}`, { align: 'center' });
    doc.moveDown(2);

    // QR Code (skip broken public QR for draft batches)
    const qrX = doc.page.width - 150 - 50;
    if (qrCodeBuffer) {
      doc.image(qrCodeBuffer, qrX, 100, { width: 100 });
      doc.fontSize(8).text('Quét để xem chi tiết', qrX, 205, { width: 100, align: 'center' });
    } else {
      doc.rect(qrX, 105, 110, 95).stroke('#94A3B8');
      doc.fontSize(8.5).font(FONT_BOLD).fillColor('#475569').text('BẢN NHÁP NỘI BỘ', qrX + 6, 124, { width: 98, align: 'center' });
      doc.fontSize(7.5).font(FONT_REGULAR).fillColor('#64748B').text(
        'QR công khai sẽ khả dụng sau khi kích hoạt lô.',
        qrX + 6,
        145,
        { width: 98, align: 'center' }
      );
      doc.fillColor('black');
    }

    // Product Information Section
    doc.fontSize(16).font(FONT_BOLD).text('THÔNG TIN SẢN PHẨM', 50, 150);
    doc.moveTo(50, 170).lineTo(350, 170).stroke();
    doc.moveDown(0.5);

    const farmingArea = product.farming_area as any;
    const productInfo = [
      ['Tên sản phẩm:', product.name],
      ['Mã lô:', product.batch_code || productId],
      ['Danh mục:', product.category],
      ['Loại:', product.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi'],
      ['Vùng trồng:', farmingArea?.name || product.origin || 'Việt Nam'],
      ['Nguồn gốc:', product.origin || 'Việt Nam'],
      ['Trạng thái:', PRODUCT_STATUS_LABELS[product.status] || product.status],
      ['Tồn hiện tại:', `${product.current_quantity ?? 0} / ${product.initial_quantity ?? 0} ${product.unit || 'kg'}`],
      ['Mã sản phẩm:', productId],
    ];

    if (product.cultivation_time) {
      productInfo.push(['Thời gian canh tác:', product.cultivation_time]);
    }

    const creator = product.created_by as any;
    if (creator) {
      productInfo.push(['Người tạo:', `${creator.first_name || ''} ${creator.last_name || ''}`.trim()]);
    }

    let yPos = 185;
    productInfo.forEach(([label, value]) => {
      const isProductId = label === 'Mã sản phẩm:';
      const valueWidth = yPos < 225 ? 215 : 335;
      doc.fontSize(10).font(FONT_BOLD).text(label, 50, yPos, {
        width: 135,
      });
      const textValue = String(value);
      const valueHeight = doc
        .fontSize(isProductId ? 9 : 10)
        .font(FONT_REGULAR)
        .heightOfString(textValue, { width: valueWidth });
      doc
        .fontSize(isProductId ? 9 : 10)
        .font(FONT_REGULAR)
        .text(textValue, 190, yPos, {
          width: valueWidth,
        });
      yPos += Math.max(18, Math.ceil(valueHeight) + 5);
    });

    // Description
    if (product.description) {
      yPos = Math.max(yPos + 10, 230);
      doc.fontSize(11).font(FONT_BOLD).text('Mô tả:', 50, yPos);
      const descHeight = doc.fontSize(10).font(FONT_REGULAR).heightOfString(product.description, { width: 495 });
      doc.fontSize(10).font(FONT_REGULAR).text(product.description, 50, yPos + 16, { width: 495 });
      yPos += 24 + Math.ceil(descHeight);
    }

    // Blockchain Status Section
    yPos = Math.max(yPos + 16, 240);
    if (yPos > 660) {
      doc.addPage();
      yPos = 50;
    }
    doc.fontSize(16).font(FONT_BOLD).text('TRẠNG THÁI BLOCKCHAIN', 50, yPos);
    doc.moveTo(50, yPos + 20).lineTo(350, yPos + 20).stroke();

    const confirmedEvents = events.filter(e => e.onChainStatus === 'confirmed').length;
    const blockchainStatus = product.onChainBatchId ? 'Đã đăng ký trên Blockchain' : 'Chưa đăng ký';

    yPos += 35;
    doc.fontSize(11).font(FONT_BOLD).text('Trạng thái:', 50, yPos);
    doc.font(FONT_REGULAR).text(blockchainStatus, 200, yPos);
    yPos += 18;

    if (product.onChainBatchId) {
      doc.font(FONT_BOLD).text('Batch ID:', 50, yPos);
      doc.font(FONT_REGULAR).text(product.onChainBatchId, 200, yPos);
      yPos += 18;
    }

    doc.font(FONT_BOLD).text('Sự kiện đã xác thực:', 50, yPos);
    doc.font(FONT_REGULAR).text(`${confirmedEvents}/${events.length}`, 200, yPos);

    // Timeline Section
    doc.addPage();
    doc.fontSize(16).font(FONT_BOLD).text('LỊCH SỬ TRUY XUẤT', 50, 50);
    doc.moveTo(50, 70).lineTo(545, 70).stroke();
    doc.moveDown(1);

    if (events.length === 0) {
      doc.fontSize(12).font(FONT_REGULAR).text('Chưa có sự kiện nào được ghi nhận.', 50, 90);
    } else {
      yPos = 90;
      events.forEach((event, index) => {
        const descText = event.description || 'Không có mô tả';
        const descHeight = doc.fontSize(9.5).font(FONT_REGULAR).heightOfString(descText, { width: 275 });
        const boxHeight = Math.max(82, 56 + Math.ceil(descHeight) + 12);

        if (yPos + boxHeight > 745) {
          doc.addPage();
          yPos = 50;
        }

        // Event box
        doc.rect(50, yPos, 495, boxHeight).stroke('#CBD5E1');

        // Event number circle
        doc.circle(72, yPos + 30, 14).fill('#0F6845');
        doc.fillColor('white').fontSize(11).font(FONT_BOLD).text(String(index + 1), 62, yPos + 24, { width: 20, align: 'center' });
        doc.fillColor('black');

        // Event details
        doc.fontSize(12).font(FONT_BOLD).text(getEventTypeName(event.eventType), 98, yPos + 10, { width: 265 });
        doc.fontSize(9).font(FONT_REGULAR).fillColor('#475569').text(formatDate(event.createdAt), 98, yPos + 26, { width: 265 });

        const recorder = event.recorded_by as any;
        if (recorder) {
          doc.text(`Người ghi: ${recorder.first_name || ''} ${recorder.last_name || ''}`.trim(), 98, yPos + 40, { width: 265 });
        }

        doc.fillColor('#0F172A').fontSize(9.5).text(descText, 98, yPos + 54, { width: 275 });

        // Blockchain status badge
        const statusText = getBlockchainStatus(event);
        const statusColor = event.onChainStatus === 'confirmed' ? '#15803D' : event.onChainStatus === 'pending' ? '#B45309' : '#B91C1C';
        doc.fillColor(statusColor).fontSize(8.5).font(FONT_BOLD).text(statusText, 382, yPos + 12, { width: 150, align: 'right' });
        doc.fillColor('#475569').font(FONT_REGULAR);

        if (event.txHash) {
          doc.fontSize(7.5).text(`TX: ${event.txHash.substring(0, 22)}...`, 382, yPos + 28, { width: 150, align: 'right' });
        }
        if (event.blockNumber !== undefined && event.blockNumber !== null) {
          doc.fontSize(7.5).text(`Block #${event.blockNumber}`, 382, yPos + 40, { width: 150, align: 'right' });
        }
        doc.fillColor('black');

        yPos += boxHeight + 12;
      });
    }

    // Footer on every page. bufferPages prevents the absolute footer position
    // from accidentally creating an extra blank page.
    const pageRange = doc.bufferedPageRange();
    for (let pageIndex = 0; pageIndex < pageRange.count; pageIndex += 1) {
      doc.switchToPage(pageIndex);
      doc.fontSize(8).font(FONT_REGULAR).fillColor('#555555').text(
        `Hệ thống truy xuất nguồn gốc nông sản - Trang ${pageIndex + 1}/${pageRange.count}`,
        50,
        doc.page.height - 65,
        { align: 'center', width: 495, lineBreak: false }
      );
    }
    doc.fillColor('black');

    doc.end();
  });
};

export const exportTraceTimeline = async (productId: string, actor?: ExportActor): Promise<Buffer> => {
  const product = await Product.findOne(buildExportProductQuery(productId, actor))
    .populate('farming_area', 'name address');

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  const events = await TraceEvent.find({ product: productId })
    .populate('recorded_by', 'first_name last_name email')
    .sort({ createdAt: 1 });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45, bufferPages: true });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerPdfFonts(doc);

    doc.fontSize(20).font(FONT_BOLD).fillColor('#0F5132').text('NHẬT KÝ CANH TÁC & ĐỐI CHIẾU BLOCKCHAIN', { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(10).font(FONT_REGULAR).fillColor('#475569').text(
      `Lô: ${product.name} (${product.batch_code || productId}) · Xuất bản: ${formatDate(new Date())}`,
      { align: 'center' }
    );
    doc.moveDown(1);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke('#CBD5E1');

    let yPos = doc.y + 14;
    if (events.length === 0) {
      doc.fontSize(11).fillColor('#334155').text('Chưa có sự kiện nào được ghi nhận cho lô này.', 45, yPos);
    } else {
      events.forEach((event, index) => {
        const detailPairs = Object.entries((event.details || {}) as Record<string, unknown>)
          .filter(([k, v]) => !HIDDEN_TIMELINE_KEYS.has(k) && !isHiddenTimelineValue(v))
          .map(([k, v]) => formatTimelineDetail(k, v));
        const detailsText = detailPairs.join(' · ');
        const descText = event.description || '';
        const hashLine = [
          event.txHash ? `TX: ${event.txHash}` : '',
          event.blockNumber != null ? `Block: #${event.blockNumber}` : '',
          event.dataHash ? `Hash: ${event.dataHash}` : '',
        ].filter(Boolean).join(' | ');
        const descH = doc.fontSize(9.5).font(FONT_REGULAR).heightOfString(descText, { width: 475 });
        const detailH = detailsText ? doc.fontSize(8.5).font(FONT_REGULAR).heightOfString(`Chi tiết: ${detailsText}`, { width: 475 }) + 8 : 0;
        const hashH = hashLine ? doc.fontSize(7.5).font(FONT_REGULAR).heightOfString(hashLine, { width: 475 }) + 8 : 0;
        const cardH = Math.max(76, 48 + Math.ceil(descH) + Math.ceil(detailH) + Math.ceil(hashH) + 14);

        if (yPos + cardH > 755) {
          doc.addPage();
          yPos = 45;
        }

        doc.rect(45, yPos, 505, cardH).stroke('#CBD5E1');
        doc.fontSize(11).font(FONT_BOLD).fillColor('#0F172A').text(
          `${index + 1}. ${getEventTypeName(event.eventType)}`,
          58,
          yPos + 10,
          { width: 310 }
        );
        const statusColor = event.onChainStatus === 'confirmed' ? '#15803D' : event.onChainStatus === 'pending' ? '#B45309' : '#B91C1C';
        doc.fontSize(8.5).font(FONT_BOLD).fillColor(statusColor).text(
          getBlockchainStatus(event),
          375,
          yPos + 11,
          { width: 162, align: 'right' }
        );

        const recorder = event.recorded_by as any;
        const recorderName = recorder ? `${recorder.first_name || ''} ${recorder.last_name || ''}`.trim() : 'Hệ thống';
        doc.fontSize(8.5).font(FONT_REGULAR).fillColor('#64748B').text(
          `${formatDate(event.createdAt)} · Người ghi: ${recorderName}`,
          58,
          yPos + 26,
          { width: 475 }
        );

        let innerY = yPos + 42;
        doc.fontSize(9.5).fillColor('#1E293B').text(descText, 58, innerY, { width: 475 });
        innerY += Math.ceil(descH) + 6;

        if (detailsText) {
          doc.fontSize(8.5).fillColor('#334155').text(`Chi tiết: ${detailsText}`, 58, innerY, { width: 475 });
          innerY += Math.ceil(detailH);
        }

        if (hashLine) {
          doc.fontSize(7.5).fillColor('#475569').text(hashLine, 58, innerY, { width: 475 });
        }

        yPos += cardH + 10;
      });
    }

    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i += 1) {
      doc.switchToPage(i);
      doc.fontSize(8).font(FONT_REGULAR).fillColor('#64748B').text(
        `AgriTrace · Nhật ký truy xuất lô ${product.batch_code || productId} — Trang ${i + 1}/${pageRange.count}`,
        45,
        doc.page.height - 55,
        { align: 'center', width: 505, lineBreak: false }
      );
    }
    doc.end();
  });
};

export const exportProductsToExcel = async (filters: ProductFilter = {}): Promise<Buffer> => {
  const query: any = { isDeleted: { $ne: true } };
  if (filters.status) query.status = filters.status;
  if (filters.category) query.category = filters.category;
  if (filters.type) query.type = filters.type;
  if (filters.created_by) query.created_by = filters.created_by;

  const products = await Product.find(query)
    .populate('created_by', 'first_name last_name email')
    .sort({ createdAt: -1 });

  const productIds = products.map(p => p._id);
  const eventCounts = await TraceEvent.aggregate([
    { $match: { product: { $in: productIds } } },
    { $group: { _id: '$product', count: { $sum: 1 } } },
  ]);

  const eventCountMap = new Map(eventCounts.map(e => [e._id.toString(), e.count]));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hệ thống truy xuất nguồn gốc nông sản';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Danh sách sản phẩm');

  // Define columns
  worksheet.columns = [
    { header: 'ID', key: 'id', width: 28 },
    { header: 'Tên sản phẩm', key: 'name', width: 30 },
    { header: 'Danh mục', key: 'category', width: 20 },
    { header: 'Loại', key: 'type', width: 15 },
    { header: 'Nguồn gốc', key: 'origin', width: 20 },
    { header: 'Trạng thái', key: 'status', width: 15 },
    { header: 'Ngày tạo', key: 'createdAt', width: 20 },
    { header: 'Số sự kiện', key: 'eventsCount', width: 12 },
  ];

  // Style header row
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF4A90A4' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 25;

  // Add data rows
  products.forEach((product) => {
    worksheet.addRow({
      id: product.batch_code || product._id.toString(),
      name: sanitizeExcelCell(product.name),
      category: sanitizeExcelCell(product.category),
      type: product.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi',
      origin: sanitizeExcelCell(product.origin || 'Việt Nam'),
      status: PRODUCT_STATUS_LABELS[product.status] || product.status,
      createdAt: formatDate((product as any).createdAt),
      eventsCount: eventCountMap.get(product._id.toString()) || 0,
    });
  });

  // Style data rows
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'middle' };
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });

      // Alternate row colors
      if (rowNumber % 2 === 0) {
        row.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF5F5F5' },
        };
      }
    }
  });

  // Add summary at the bottom
  worksheet.addRow([]);
  const summaryRow = worksheet.addRow(['Tổng số sản phẩm:', products.length]);
  summaryRow.font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};

export const generateQRCode = async (productId: string, actor?: ExportActor): Promise<Buffer> => {
  const product = await Product.findOne(buildExportProductQuery(productId, actor));

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  if (product.status === 'draft') {
    throw new BadRequestError(
      'Không thể xuất mã QR công khai cho lô đang ở trạng thái Bản nháp. Hãy kích hoạt lô trước.'
    );
  }

  const traceUrl = `${env.FRONTEND_URL}/trace/${product.batch_code || productId}`;
  const qrBuffer = await QRCode.toBuffer(traceUrl, {
    type: 'png',
    width: 400,
    margin: 2,
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });

  return qrBuffer;
};

export const generateQRCodesBatch = async (productIds: string[]): Promise<Map<string, Buffer>> => {
  const matched = await Product.find({ _id: { $in: productIds }, isDeleted: { $ne: true } });

  if (matched.length === 0) {
    throw new NotFoundError('Không tìm thấy sản phẩm nào');
  }

  const products = matched.filter((item) => item.status !== 'draft');
  if (products.length === 0) {
    throw new BadRequestError(
      'Không thể xuất mã QR công khai cho lô đang ở trạng thái Bản nháp. Hãy kích hoạt lô trước.'
    );
  }

  const qrCodes = new Map<string, Buffer>();

  for (const product of products) {
    const traceUrl = `${env.FRONTEND_URL}/trace/${product.batch_code || product._id}`;
    const qrBuffer = await QRCode.toBuffer(traceUrl, {
      type: 'png',
      width: 400,
      margin: 2,
    });
    qrCodes.set(product._id.toString(), qrBuffer);
  }

  return qrCodes;
};

export const generateQRCodesPDFBatch = async (
  productIds: string[],
  ownerFilter?: string
): Promise<Buffer> => {
  const query: Record<string, unknown> = { _id: { $in: productIds }, isDeleted: { $ne: true } };
  if (ownerFilter) {
    query.created_by = ownerFilter;
  }
  const matched = await Product.find(query);

  if (matched.length === 0) {
    throw new NotFoundError('Không tìm thấy sản phẩm nào');
  }

  const products = matched.filter((item) => item.status !== 'draft');
  if (products.length === 0) {
    throw new BadRequestError(
      'Không thể xuất mã QR công khai cho lô đang ở trạng thái Bản nháp. Hãy kích hoạt lô trước.'
    );
  }

  const qrSize = 150;
  const qrEntries = await Promise.all(
    products.map(async (product) => {
      const traceUrl = `${env.FRONTEND_URL}/trace/${product.batch_code || product._id}`;
      const qrDataUrl = await QRCode.toDataURL(traceUrl, { width: qrSize, margin: 1 });
      return {
        product,
        qrBuffer: Buffer.from(qrDataUrl.split(',')[1], 'base64'),
      };
    })
  );

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 30 });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      registerPdfFonts(doc);

      doc.fontSize(20).font(FONT_BOLD).text('MÃ QR SẢN PHẨM', { align: 'center' });
      doc.fontSize(10).font(FONT_REGULAR).text(`Ngày tạo: ${formatDate(new Date())}`, { align: 'center' });
      doc.moveDown(2);

      const colWidth = 180;
      const rowHeight = 200;
      const cols = 3;
      const startX = 30;
      let currentCol = 0;
      let currentY = doc.y;

      for (const { product, qrBuffer } of qrEntries) {
        if (currentY + rowHeight > doc.page.height - 50) {
          doc.addPage();
          currentY = 50;
          currentCol = 0;
        }

        const x = startX + currentCol * colWidth;
        doc.image(qrBuffer, x + 15, currentY, { width: qrSize });
        doc.fontSize(9).font(FONT_BOLD).text(
          product.name.substring(0, 20) + (product.name.length > 20 ? '...' : ''),
          x,
          currentY + qrSize + 5,
          { width: colWidth, align: 'center' }
        );
        doc.fontSize(7).font(FONT_REGULAR).text(
          product.batch_code || `${product._id.toString().substring(0, 15)}...`,
          x,
          currentY + qrSize + 18,
          { width: colWidth, align: 'center' }
        );

        currentCol++;
        if (currentCol >= cols) {
          currentCol = 0;
          currentY += rowHeight;
        }
      }

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
};
