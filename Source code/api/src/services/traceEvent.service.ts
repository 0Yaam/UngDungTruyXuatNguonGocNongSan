import { Types } from 'mongoose';
import TraceEvent, { ActionType } from '../models/TraceEvent';
import Product from '../models/Product';
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../utils/errors';
import {
  getBatchHistoryFromChain,
  recordActionOnChain,
  verifyActionOnChain,
  hashEventData,
  ensureBatchOnChain,
  assertContractDeployed,
} from './blockchain.service';
import { notifyTraceEventAdded } from './notification.service';
import { syncExpiredCertificationStatuses } from './certification.service';
import env from '../config/env';
import { sanitizeMediaItems } from '../utils/urlValidation';
import QualityInspection from '../models/QualityInspection';
import SupplyChainRecord from '../models/SupplyChainRecord';

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildProductLookupQuery = (identifier: string, userRole?: string) => {
  const normalized = (identifier || '').trim();
  const query: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (!userRole || userRole === 'consumer') {
    query.status = { $ne: 'draft' };
  }
  if (/^[a-fA-F0-9]{24}$/.test(normalized) && Types.ObjectId.isValid(normalized)) {
    query._id = normalized;
  } else {
    query.batch_code = new RegExp(`^${escapeRegex(normalized)}$`, 'i');
  }
  return query;
};

const isBlockchainConfigured = () =>
  !!(env.CONTRACT_ADDRESS && env.BLOCKCHAIN_PRIVATE_KEY);

const BLOCKCHAIN_READ_TIMEOUT_MS = 2500;

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number) => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race<T>([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const BLOCKCHAIN_NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'ECONNRESET',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export const isBlockchainUnavailable = (error: any): boolean => {
  const code = String(error?.code || error?.cause?.code || error?.error?.code || '').toUpperCase();
  const message = String(
    error?.shortMessage || error?.reason || error?.message || ''
  ).toLowerCase();
  return (
    BLOCKCHAIN_NETWORK_ERROR_CODES.has(code) ||
    message.includes('econnrefused') ||
    message.includes('enotfound') ||
    message.includes('eai_again') ||
    message.includes('ehostunreach') ||
    message.includes('etimedout') ||
    message.includes('econnreset') ||
    message.includes('fetch failed') ||
    message.includes('failed to detect network') ||
    message.includes('could not decode result data') ||
    message.includes('no data present')
  );
};

export const blockchainErrorMessage = (error: any): string => {
  const rawMessage = String(
    error?.shortMessage || error?.reason || error?.message || 'Lỗi blockchain không xác định'
  );
  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes('could not decode result data') ||
    normalized.includes('contract runner does not support') ||
    normalized.includes('no data present')
  ) {
    return 'Không tìm thấy smart contract tại địa chỉ đã cấu hình. Hãy deploy lại contract và cập nhật CONTRACT_ADDRESS.';
  }

  if (isBlockchainUnavailable(error)) {
    return 'Không kết nối được node blockchain. Vui lòng kiểm tra dịch vụ blockchain rồi thử ghi lại.';
  }

  if (normalized.includes('insufficient funds')) {
    return 'Ví ghi blockchain không đủ phí giao dịch.';
  }

  return rawMessage;
};

const buildCoreData = (event: {
  batchId: string;
  eventType: ActionType;
  description: string;
  details?: Record<string, unknown>;
  recorded_by: { toString(): string };
}): Record<string, unknown> => ({
  batchId: event.batchId,
  eventType: event.eventType,
  description: event.description,
  details: event.details || {},
  recordedBy: event.recorded_by.toString(),
});

const assertCanManageProduct = (
  productOwnerId: string,
  userId: string,
  userRole: string
) => {
  if (userRole === 'farmer' && productOwnerId !== userId) {
    throw new UnauthorizedError(
      'Bạn chỉ được ghi nhật ký cho lô nông sản do mình quản lý'
    );
  }
};

const normalizeMedia = (
  files?: Array<
    string | { path?: string; filename?: string; mimeType?: string }
  >,
  errorMessage = 'Đường dẫn tệp đính kèm không hợp lệ'
) => sanitizeMediaItems(files, errorMessage);

export const createTraceEvent = async (
  data: {
    product: string;
    eventType: ActionType;
    description: string;
    details?: Record<string, unknown>;
    images?: { path: string; filename: string }[];
    videos?: { path: string; filename: string; mimeType?: string }[];
  },
  userId: string,
  userRole: string
) => {
  const {
    product: productId,
    eventType,
    description,
    details,
    images,
    videos,
  } = data;
  const product = await Product.findOne({ _id: productId, isDeleted: { $ne: true } });

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  assertCanManageProduct(product.created_by.toString(), userId, userRole);

  if (eventType === 'STATUS_UPDATE') {
    throw new BadRequestError(
      'Vui lòng dùng chức năng chuyển trạng thái lô để ghi nhận sự kiện này.'
    );
  }

  if (product.status === 'completed') {
    throw new BadRequestError(
      'Lô nông sản đã hoàn thành, không thể thêm nhật ký mới. Vui lòng chuyển trạng thái lô về đang theo dõi nếu cần bổ sung hồ sơ.'
    );
  }

  if (product.status === 'recalled') {
    throw new BadRequestError(
      'Lô nông sản đã bị thu hồi, không thể ghi thêm hoạt động canh tác mới.'
    );
  }

  if (typeof description !== 'string' || !description.trim()) {
    throw new BadRequestError('Vui lòng nhập mô tả hoạt động canh tác');
  }

  const batchId = product._id.toString();
  const normalizedImages = normalizeMedia(images, 'Đường dẫn ảnh nhật ký không hợp lệ');
  const normalizedVideos = normalizeMedia(videos, 'Đường dẫn video nhật ký không hợp lệ');

  // Hash only core fields. Images stay off-chain.
  const coreData = buildCoreData({
    batchId,
    eventType,
    description,
    details: details || {},
    recorded_by: { toString: () => userId },
  });

  const traceEvent = await TraceEvent.create({
    product: productId,
    batchId,
    eventType,
    description,
    details: details || {},
    images: normalizedImages,
    videos: normalizedVideos,
    recorded_by: userId,
    onChainStatus: 'pending',
    dataHashVersion: 'v2',
  });

  // Notify product owner about the new trace event (if different from current user)
  const productOwnerId = product.created_by.toString();
  if (productOwnerId !== userId) {
    notifyTraceEventAdded(productOwnerId, product.name, eventType, productId).catch((err) => {
      console.error('Failed to send trace event notification:', err.message);
    });
  }

  if (!isBlockchainConfigured()) {
    traceEvent.onChainStatus = 'skipped';
    traceEvent.dataHash = hashEventData(coreData);
    await traceEvent.save();

    return {
      traceEvent,
      blockchain: null,
      warning: 'Blockchain chưa được cấu hình. Dữ liệu đã lưu off-chain với mã băm cục bộ.',
    };
  }

  try {
    await assertContractDeployed();
    const batchResult = await ensureBatchOnChain(batchId);
    if (batchResult.created || !product.onChainBatchId) {
      const productUpdate: Record<string, unknown> = { onChainBatchId: batchId };
      if (batchResult.txHash) {
        productUpdate.batchTxHash = batchResult.txHash;
      }
      await Product.updateOne({ _id: product._id }, { $set: productUpdate });
    }

    const chainResult = await recordActionOnChain(batchId, coreData, eventType);

    traceEvent.dataHash = chainResult.dataHash;
    traceEvent.txHash = chainResult.txHash;
    traceEvent.blockNumber = chainResult.blockNumber;
    traceEvent.actionIndex = chainResult.actionIndex;
    traceEvent.onChainStatus = 'confirmed';
    await traceEvent.save();

    return {
      traceEvent,
      blockchain: {
        txHash: chainResult.txHash,
        blockNumber: chainResult.blockNumber,
        dataHash: chainResult.dataHash,
        actionIndex: chainResult.actionIndex,
      },
    };
  } catch (error: any) {
    traceEvent.onChainStatus = 'failed';
    traceEvent.dataHash = hashEventData(coreData);
    await traceEvent.save();

    console.error('Blockchain recordAction failed:', error.message);

    return {
      traceEvent,
      blockchain: null,
      warning: 'Ghi blockchain thất bại, dữ liệu đã lưu off-chain.',
    };
  }
};

export const getEventsByProduct = async (productId: string, userRole?: string) => {
  const normalized = (productId || '').trim();
  if (!normalized) {
    throw new NotFoundError('Không tìm thấy sản phẩm');
  }
  const product = await Product.findOne(buildProductLookupQuery(normalized, userRole));
  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  return TraceEvent.find({ product: product._id })
    .populate('recorded_by', 'first_name last_name email')
    .sort({ createdAt: 1 });
};

export const getFullTrace = async (productId: string, userRole?: string) => {
  const normalized = (productId || '').trim();
  if (!normalized) {
    throw new NotFoundError('Không tìm thấy sản phẩm');
  }
  await syncExpiredCertificationStatuses();
  const product = await Product.findOne(buildProductLookupQuery(normalized, userRole))
    .populate('created_by', 'first_name last_name')
    .populate({
      path: 'farming_area',
      select: 'name address area_size status coordinates owner',
      populate: [
        {
          path: 'certifications',
          select: 'name type certificate_number status expiry_date issuing_authority scope document_url'
        },
        {
          path: 'owner',
          select: 'first_name last_name email'
        }
      ]
    });

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  const resolvedProductId = product._id;

  const [events, qualityInspections, supplyChainRecords] = await Promise.all([
    TraceEvent.find({ product: resolvedProductId })
      .populate('recorded_by', 'first_name last_name')
      .sort({ createdAt: 1 }),
    QualityInspection.find({ product: resolvedProductId })
      .populate('created_by', 'first_name last_name')
      .sort({ sample_date: -1 }),
    SupplyChainRecord.find({
      $or: [{ product: resolvedProductId }, { related_products: resolvedProductId }],
    })
      .populate('product', 'name category origin')
      .populate('related_products', 'name category origin')
      .populate('from_organization', 'name type address')
      .populate('to_organization', 'name type address')
      .sort({ occurred_at: 1 }),
  ]);

  let onChain = null;
  try {
    onChain = await withTimeout(
      getBatchHistoryFromChain(product._id.toString()),
      BLOCKCHAIN_READ_TIMEOUT_MS
    );
  } catch (error: any) {
    console.error('Blockchain getHistory failed:', error.message);
  }

  return { product, events, qualityInspections, supplyChainRecords, onChain };
};

export const verifyTraceEvent = async (eventId: string, userRole?: string) => {
  const event = await TraceEvent.findById(eventId);
  if (!event) {
    throw new NotFoundError(`Không tìm thấy sự kiện ${eventId}`);
  }

  const productQuery: Record<string, unknown> = {
    _id: event.product,
    isDeleted: { $ne: true },
  };
  if (!userRole || userRole === 'consumer') {
    productQuery.status = { $ne: 'draft' };
  }
  const productExists = await Product.exists(productQuery);
  if (!productExists) {
    throw new NotFoundError(`Không tìm thấy sự kiện ${eventId}`);
  }

  if (event.onChainStatus !== 'confirmed' || event.actionIndex === undefined) {
    return {
      verified: false,
      reason: 'Sự kiện chưa được ghi lên blockchain',
      event,
    };
  }

  const coreData = buildCoreData(event);

  try {
    const { verified, dataHash, dataHashVersion } = await verifyActionOnChain(
      event.batchId,
      event.actionIndex,
      coreData,
      event.dataHashVersion || 'v1'
    );

    return {
      verified,
      dataHash,
      dataHashVersion,
      txHash: event.txHash,
      blockNumber: event.blockNumber,
      event,
    };
  } catch (error: any) {
    return {
      verified: false,
      error: true,
      reason: `Lỗi khi kiểm tra blockchain: ${error.message}`,
      event,
    };
  }
};

export const retryTraceEvent = async (
  eventId: string,
  userId: string,
  userRole: string
) => {
  if (!isBlockchainConfigured()) {
    throw new BadRequestError('Blockchain chưa được cấu hình');
  }

  const event = await TraceEvent.findById(eventId);
  if (!event) {
    throw new NotFoundError(`Không tìm thấy sự kiện ${eventId}`);
  }

  const product = await Product.findOne({ _id: event.product, isDeleted: { $ne: true } });
  if (!product) {
    throw new NotFoundError(`Không tìm thấy lô của sự kiện ${eventId}`);
  }

  assertCanManageProduct(product.created_by.toString(), userId, userRole);

  if (event.eventType === 'STATUS_UPDATE') {
    throw new BadRequestError(
      'Sự kiện chuyển trạng thái chỉ lưu off-chain; smart contract hiện tại không hỗ trợ ghi loại sự kiện này.'
    );
  }

  if (!['failed', 'skipped'].includes(event.onChainStatus)) {
    throw new BadRequestError(
      'Chỉ có thể ghi lại sự kiện đang ở trạng thái failed hoặc skipped'
    );
  }

  const lockedEvent = await TraceEvent.findOneAndUpdate(
    { _id: eventId, onChainStatus: { $in: ['failed', 'skipped'] } },
    { onChainStatus: 'pending' },
    { new: true }
  );

  if (!lockedEvent) {
    throw new BadRequestError('Sự kiện đang được xử lý bởi một yêu cầu khác');
  }

  const coreData = buildCoreData(lockedEvent);

  try {
    await assertContractDeployed();
    const batchResult = await ensureBatchOnChain(lockedEvent.batchId);
    if (batchResult.created || !product.onChainBatchId) {
      const productUpdate: Record<string, unknown> = { onChainBatchId: lockedEvent.batchId };
      if (batchResult.txHash) {
        productUpdate.batchTxHash = batchResult.txHash;
      }
      await Product.updateOne({ _id: product._id }, { $set: productUpdate });
    }

    const chainResult = await recordActionOnChain(
      lockedEvent.batchId,
      coreData,
      lockedEvent.eventType
    );

    lockedEvent.dataHash = chainResult.dataHash;
    lockedEvent.dataHashVersion = 'v2';
    lockedEvent.txHash = chainResult.txHash;
    lockedEvent.blockNumber = chainResult.blockNumber;
    lockedEvent.actionIndex = chainResult.actionIndex;
    lockedEvent.onChainStatus = 'confirmed';
    await lockedEvent.save();

    return lockedEvent;
  } catch (error: any) {
    lockedEvent.onChainStatus = 'failed';
    lockedEvent.dataHash = hashEventData(coreData);
    await lockedEvent.save();
    const message = blockchainErrorMessage(error);
    if (isBlockchainUnavailable(error)) {
      throw new ServiceUnavailableError(message);
    }
    throw new BadRequestError(`Ghi lại blockchain thất bại: ${message}`);
  }
};
