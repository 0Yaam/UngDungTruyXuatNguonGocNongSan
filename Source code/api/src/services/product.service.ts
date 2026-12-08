import { randomBytes } from 'crypto';
import Product, { ILiveCamera } from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import FarmingArea from '../models/FarmingArea';
import InventoryTransaction from '../models/InventoryTransaction';
import QualityInspection from '../models/QualityInspection';
import DiseaseDetection from '../models/DiseaseDetection';
import SupplyChainRecord from '../models/SupplyChainRecord';
import Camera from '../models/Camera';
import Certification from '../models/Certification';
import env from '../config/env';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors';
import { sanitizeMediaItems, validateSafeDocumentUrl, validateSafeStreamUrl } from '../utils/urlValidation';
import generateQR from '../utils/qrcode';
import { createBatchOnChain } from './blockchain';
import { syncExpiredCertificationStatuses } from './certification.service';
import { notifyProductStatusChanged } from './notification.service';
import { recallProduct } from './inventory.service';

const isBlockchainConfigured = () =>
  !!(env.CONTRACT_ADDRESS && env.BLOCKCHAIN_PRIVATE_KEY);

const activeProductQuery = { isDeleted: { $ne: true } };
const PRODUCT_STATUSES = ['draft', 'active', 'completed', 'recalled'] as const;
type ProductStatus = (typeof PRODUCT_STATUSES)[number];

const statusLabels: Record<ProductStatus, string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Hoàn tất',
  recalled: 'Thu hồi',
};

const allowedStatusTransitions: Record<ProductStatus, ProductStatus[]> = {
  draft: ['active', 'recalled'],
  active: ['completed', 'recalled'],
  completed: [],
  recalled: [],
};

const privilegedStatusTransitions: Record<ProductStatus, ProductStatus[]> = {
  draft: ['active', 'recalled'],
  active: ['completed', 'recalled'],
  completed: ['active'],
  recalled: [],
};

const isProductStatus = (value: unknown): value is ProductStatus =>
  typeof value === 'string' && PRODUCT_STATUSES.includes(value as ProductStatus);

const makeBatchPrefix = (value: string) => {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  return (normalized || 'LO').slice(0, 4).padEnd(4, 'X');
};

const reservedBatchSequences = new Map<string, number>();

export const generateBatchCode = async (name: string, category: string, attempt = 0) => {
  const year = new Date().getFullYear();
  const prefix = makeBatchPrefix(category || name);
  const scopeKey = `${prefix}-${year}`;
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  const existing = await Product.find({ batch_code: pattern })
    .select('batch_code')
    .sort({ batch_code: -1 })
    .limit(20)
    .lean();

  let maxSeq = reservedBatchSequences.get(scopeKey) || 0;
  for (const item of existing) {
    const match = item.batch_code?.match(pattern);
    if (match) {
      const seq = Number.parseInt(match[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  const nextSeq = maxSeq + 1;
  reservedBatchSequences.set(scopeKey, nextSeq);

  const baseCandidate = `${prefix}-${year}-${nextSeq.toString().padStart(4, '0')}`;
  if (attempt === 0) {
    const collision = await Product.exists({ batch_code: baseCandidate });
    if (!collision) return baseCandidate;
  }

  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `${baseCandidate}-${suffix}`;
};

const isDuplicateBatchCodeError = (error: any) =>
  error?.code === 11000 &&
  (Boolean(error?.keyPattern?.batch_code) || String(error?.message || '').includes('batch_code'));

export const createProductWithUniqueBatchCode = async <T extends Record<string, unknown>>(
  name: string,
  category: string,
  buildPayload: (batchCode: string) => T
) => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const batchCode = await generateBatchCode(name, category, attempt);
    try {
      return await Product.create(buildPayload(batchCode));
    } catch (error) {
      if (!isDuplicateBatchCodeError(error) || attempt === 4) {
        throw error;
      }
      lastError = error;
    }
  }
  throw lastError;
};

const assertFarmingAreaAccess = async (
  farmingAreaId: string | undefined,
  userId: string,
  userRole: string
) => {
  if (!farmingAreaId) return null;

  const farmingArea = await FarmingArea.findById(farmingAreaId);
  if (!farmingArea) {
    throw new NotFoundError(`Không tìm thấy vùng trồng ${farmingAreaId}`);
  }

  if (userRole === 'farmer' && farmingArea.owner.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được gắn lô vào vùng trồng của mình');
  }

  return farmingArea;
};

export const sanitizeLiveCameras = (liveCameras: ILiveCamera[]): ILiveCamera[] => {
  if (!Array.isArray(liveCameras)) {
    throw new BadRequestError('Danh sách camera không hợp lệ');
  }
  return liveCameras.map((camera) => {
    const name = camera?.name?.trim() || '';
    const streamUrlRaw = camera?.stream_url?.trim() || '';
    if (!name || !streamUrlRaw) {
      throw new BadRequestError('Mỗi camera cần có tên và URL live stream');
    }
    const stream_url = validateSafeStreamUrl(
      streamUrlRaw,
      'URL live stream phải dùng http://, https:// hoặc phone://'
    );
    const thumbnail = validateSafeDocumentUrl(
      camera.thumbnail,
      'Đường dẫn ảnh thu nhỏ camera không hợp lệ'
    );
    return {
      name,
      stream_url,
      location: camera.location?.trim() || '',
      is_active: camera.is_active !== false,
      ...(thumbnail ? { thumbnail } : {}),
    };
  });
};

const pickProductUpdate = (
  data: Partial<{
    name: string;
    category: string;
    type: 'Plant' | 'Animal';
    description: string;
    origin: string;
    cultivation_time: string;
    farming_area: string;
    images: { path: string; filename: string }[];
    live_cameras: ILiveCamera[];
  }>
) => {
  const allowed: Record<string, unknown> = {};
  const keys = [
    'name',
    'category',
    'type',
    'description',
    'origin',
    'cultivation_time',
    'farming_area',
    'images',
    'live_cameras',
  ] as const;

  for (const key of keys) {
    if (key in data) allowed[key] = data[key];
  }

  return allowed;
};

export const getAllProducts = async (userRole?: string) => {
  await syncExpiredCertificationStatuses();
  const query: Record<string, unknown> =
    userRole === 'consumer'
      ? { ...activeProductQuery, status: { $ne: 'draft' } }
      : activeProductQuery;
  return Product.find(query)
    .populate('created_by', 'first_name last_name email')
    .populate({
      path: 'farming_area',
      select: 'name address area_size coordinates status',
      populate: {
        path: 'certifications',
        select: 'name type certificate_number status expiry_date issuing_authority document_url'
      }
    });
};

export const getProductsForUser = async (userId: string, userRole: string) => {
  const query =
    userRole === 'farmer'
      ? { ...activeProductQuery, created_by: userId }
      : userRole === 'consumer'
        ? { ...activeProductQuery, status: { $ne: 'draft' } }
        : activeProductQuery;
  const products = await Product.find(query)
    .populate('created_by', 'first_name last_name email')
    .populate('farming_area', 'name address area_size status')
    .lean();

  const productIds = products.map((product) => product._id);
  const events = await TraceEvent.find({ product: { $in: productIds } })
    .select(
      'product eventType description details images videos dataHash txHash blockNumber actionIndex recorded_by onChainStatus createdAt'
    )
    .populate('recorded_by', 'first_name last_name')
    .sort({ createdAt: 1 })
    .lean();

  const eventsByProduct = new Map<string, typeof events>();
  for (const event of events) {
    const productId = event.product.toString();
    const current = eventsByProduct.get(productId) || [];
    current.push(event);
    eventsByProduct.set(productId, current);
  }

  return products.map((product) => ({
    ...product,
    events: eventsByProduct.get(product._id.toString()) || [],
  }));
};

export const getProductById = async (productId: string, userRole?: string) => {
  await syncExpiredCertificationStatuses();
  const query: Record<string, unknown> =
    userRole === 'consumer'
      ? { _id: productId, ...activeProductQuery, status: { $ne: 'draft' } }
      : { _id: productId, ...activeProductQuery };
  const product = await Product.findOne(query)
    .populate('created_by', 'first_name last_name email')
    .populate({
      path: 'farming_area',
      select: 'name address area_size coordinates status owner',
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

  return product;
};

export const getDeletedProducts = async () => {
  return Product.find({ isDeleted: true })
    .populate('created_by', 'first_name last_name email')
    .populate('deleted_by', 'first_name last_name email')
    .populate('farming_area', 'name address area_size')
    .sort({ deletedAt: -1, updatedAt: -1 });
};

export const createProduct = async (
  data: {
    name: string;
    category: string;
    type: 'Plant' | 'Animal';
    description: string;
    origin?: string;
    cultivation_time?: string;
    initial_quantity?: number;
    current_quantity?: number;
    unit?: string;
    images?: { path: string; filename: string }[];
    live_cameras?: ILiveCamera[];
    farming_area?: string;
  },
  userId: string,
  userRole: string
) => {
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const category = typeof data.category === 'string' ? data.category.trim() : '';
  const description = typeof data.description === 'string' ? data.description.trim() : '';
  if (!name || !category || !data.type || !description) {
    throw new BadRequestError('Vui lòng điền đầy đủ thông tin sản phẩm');
  }
  if (data.unit !== undefined && data.unit !== null && typeof data.unit !== 'string') {
    throw new BadRequestError('Đơn vị tính không hợp lệ');
  }
  if (
    data.cultivation_time !== undefined &&
    data.cultivation_time !== null &&
    typeof data.cultivation_time !== 'string'
  ) {
    throw new BadRequestError('Thời gian canh tác không hợp lệ');
  }
  if (!data.farming_area) {
    throw new BadRequestError('Vui lòng chọn vùng trồng từ danh sách có sẵn');
  }

  const farmingArea = await assertFarmingAreaAccess(
    data.farming_area,
    userId,
    userRole
  );
  if (!farmingArea) {
    throw new BadRequestError('Vui lòng chọn vùng trồng từ danh sách có sẵn');
  }

  const origin = farmingArea.address;

  const initialQuantity = Number(data.initial_quantity ?? data.current_quantity ?? 0);
  if (!Number.isFinite(initialQuantity) || initialQuantity < 0) {
    throw new BadRequestError('Số lượng ban đầu không hợp lệ');
  }
  const currentQuantity = Number(data.current_quantity ?? initialQuantity);
  if (!Number.isFinite(currentQuantity) || currentQuantity < 0) {
    throw new BadRequestError('Số lượng tồn không hợp lệ');
  }
  if (
    data.initial_quantity !== undefined &&
    data.current_quantity !== undefined &&
    currentQuantity > initialQuantity
  ) {
    throw new BadRequestError('Số lượng tồn hiện tại không được vượt quá số lượng ban đầu');
  }

  const sanitizedImages = Array.isArray(data.images)
    ? sanitizeMediaItems(data.images, 'Đường dẫn ảnh sản phẩm không hợp lệ')
    : [];

  const sanitizedCameras = Array.isArray(data.live_cameras)
    ? sanitizeLiveCameras(data.live_cameras)
    : [];

  const product = await createProductWithUniqueBatchCode(
    name,
    category,
    (batchCode) => ({
      name,
      category,
      type: data.type,
      description,
      cultivation_time: typeof data.cultivation_time === 'string' ? data.cultivation_time.trim() : undefined,
      images: sanitizedImages,
      live_cameras: sanitizedCameras,
      farming_area: data.farming_area,
      batch_code: batchCode,
      origin: origin || 'Việt Nam',
      initial_quantity: initialQuantity,
      current_quantity: currentQuantity,
      unit: typeof data.unit === 'string' && data.unit.trim() ? data.unit.trim() : 'kg',
      status: 'draft',
      created_by: userId,
    })
  );
  const batchId = product._id.toString();
  let batchTxHash = '';

  if (isBlockchainConfigured()) {
    try {
      const result = await createBatchOnChain(batchId);
      batchTxHash = result.txHash;
      product.onChainBatchId = batchId;
      product.batchTxHash = result.txHash;
      product.status = 'active';
    } catch (error: any) {
      console.error('Blockchain createBatch failed:', error.message);
    }
  }

  const traceUrl = `${env.FRONTEND_URL || 'http://localhost:3000'}/trace/${batchId}`;
  const qrcode = await generateQR(traceUrl);

  product.qrcode = qrcode;
  await product.save();

  if (currentQuantity > 0) {
    await InventoryTransaction.create({
      product: product._id,
      type: 'INITIAL',
      quantity: currentQuantity,
      unit: product.unit || 'kg',
      balance_before: 0,
      balance_after: currentQuantity,
      note: 'Tạo lô ban đầu',
      created_by: userId,
    });
  }

  // Populate farming_area for response
  await product.populate({
    path: 'farming_area',
    select: 'name address area_size status',
    populate: {
      path: 'certifications',
      select: 'name type certificate_number status document_url'
    }
  });

  return { product, batchId, batchTxHash };
};

export const updateProduct = async (
  productId: string,
  data: Partial<{
    name: string;
    category: string;
    type: 'Plant' | 'Animal';
    description: string;
    origin: string;
    cultivation_time: string;
    initial_quantity: number;
    current_quantity: number;
    unit: string;
    status: string;
    farming_area: string;
    images: { path: string; filename: string }[];
    live_cameras: ILiveCamera[];
  }>,
  userId: string,
  userRole: string
) => {
  // Get the current product to check for status change
  const currentProduct = await Product.findOne({ _id: productId, ...activeProductQuery });
  if (!currentProduct) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  if (userRole === 'farmer' && currentProduct.created_by.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được chỉnh sửa lô do mình quản lý');
  }

  if ('farming_area' in data && !data.farming_area) {
    throw new BadRequestError('Vui lòng chọn vùng trồng từ danh sách có sẵn');
  }
  const farmingArea = await assertFarmingAreaAccess(data.farming_area, userId, userRole);

  if (
    'initial_quantity' in data ||
    'current_quantity' in data ||
    'unit' in data
  ) {
    throw new BadRequestError(
      'Vui lòng cập nhật số lượng qua chức năng tồn kho để hệ thống ghi nhận lịch sử'
    );
  }

  if ('status' in data) {
    throw new BadRequestError(
      'Vui lòng dùng chức năng chuyển trạng thái để hệ thống ghi nhận lý do và lịch sử'
    );
  }

  const safeData = pickProductUpdate(data);
  if ('name' in safeData) {
    const trimmedName = typeof safeData.name === 'string' ? safeData.name.trim() : '';
    if (!trimmedName) throw new BadRequestError('Vui lòng nhập tên sản phẩm');
    safeData.name = trimmedName;
  }
  if ('category' in safeData) {
    const trimmedCategory = typeof safeData.category === 'string' ? safeData.category.trim() : '';
    if (!trimmedCategory) throw new BadRequestError('Vui lòng nhập danh mục');
    safeData.category = trimmedCategory;
  }
  if ('description' in safeData) {
    const trimmedDesc = typeof safeData.description === 'string' ? safeData.description.trim() : '';
    if (!trimmedDesc) throw new BadRequestError('Vui lòng nhập mô tả');
    safeData.description = trimmedDesc;
  }
  if ('cultivation_time' in safeData && typeof safeData.cultivation_time === 'string') {
    safeData.cultivation_time = safeData.cultivation_time.trim();
  }
  if ('images' in safeData && safeData.images !== undefined) {
    safeData.images = sanitizeMediaItems(safeData.images, 'Đường dẫn ảnh sản phẩm không hợp lệ');
  }
  if ('live_cameras' in safeData && safeData.live_cameras !== undefined) {
    safeData.live_cameras = sanitizeLiveCameras(safeData.live_cameras as ILiveCamera[]);
  }
  if (farmingArea) {
    safeData.origin = farmingArea.address;
  }
  await syncExpiredCertificationStatuses();
  const product = await Product.findOneAndUpdate(
    { _id: productId, ...activeProductQuery },
    safeData,
    {
      new: true,
      runValidators: true,
    }
  )
    .populate('created_by', 'first_name last_name email')
    .populate({
      path: 'farming_area',
      select: 'name address area_size coordinates status',
      populate: {
        path: 'certifications',
        select: 'name type certificate_number status expiry_date issuing_authority document_url',
      },
    });

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  return product;
};

export const updateProductStatus = async (
  productId: string,
  data: {
    status?: string;
    reason?: string;
    note?: string;
  },
  userId: string,
  userRole: string
) => {
  const product = await Product.findOne({ _id: productId, ...activeProductQuery });
  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  if (userRole === 'farmer' && product.created_by.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được đổi trạng thái lô do mình quản lý');
  }

  if (!isProductStatus(data.status)) {
    throw new BadRequestError('Trạng thái lô không hợp lệ');
  }

  const nextStatus = data.status;
  const currentStatus = product.status as ProductStatus;
  if (nextStatus === currentStatus) {
    throw new BadRequestError('Lô đã ở trạng thái này');
  }

  const isPrivileged = ['admin', 'manager'].includes(userRole);
  const transitions = isPrivileged
    ? privilegedStatusTransitions[currentStatus]
    : allowedStatusTransitions[currentStatus];
  if (!transitions.includes(nextStatus)) {
    throw new BadRequestError(
      `Không thể chuyển trạng thái từ "${statusLabels[currentStatus]}" sang "${statusLabels[nextStatus]}"`
    );
  }

  if (data.reason !== undefined && data.reason !== null && typeof data.reason !== 'string') {
    throw new BadRequestError('Lý do chuyển trạng thái không hợp lệ');
  }
  if (data.note !== undefined && data.note !== null && typeof data.note !== 'string') {
    throw new BadRequestError('Ghi chú chuyển trạng thái không hợp lệ');
  }
  const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
  const note = typeof data.note === 'string' ? data.note.trim() : '';
  if (!reason) {
    throw new BadRequestError('Vui lòng nhập lý do chuyển trạng thái');
  }
  if (reason.length > 3000) {
    throw new BadRequestError('Lý do chuyển trạng thái không được vượt quá 3000 ký tự');
  }
  if (note.length > 1000) {
    throw new BadRequestError('Ghi chú chuyển trạng thái không được vượt quá 1000 ký tự');
  }
  if (nextStatus === 'recalled' && reason.length < 10) {
    throw new BadRequestError('Lý do thu hồi cần rõ ràng hơn');
  }

  if (nextStatus === 'recalled') {
    const recalled = await recallProduct(
      productId,
      {
        reason,
        note: note || undefined,
      },
      userId,
      userRole
    );
    return recalled.product.populate('farming_area', 'name address area_size status');
  }

  const updated = await Product.findOneAndUpdate(
    { _id: product._id, ...activeProductQuery, status: currentStatus },
    { $set: { status: nextStatus } },
    { new: true }
  );
  if (!updated) {
    throw new BadRequestError('Trạng thái lô hàng vừa thay đổi, vui lòng thử lại');
  }

  await TraceEvent.create({
    product: updated._id,
    batchId: updated._id.toString(),
    eventType: 'STATUS_UPDATE',
    description: `Chuyển trạng thái từ "${statusLabels[currentStatus]}" sang "${statusLabels[nextStatus]}": ${reason}`,
    details: {
      oldStatus: currentStatus,
      newStatus: nextStatus,
      reason,
      note,
    },
    images: [],
    videos: [],
    recorded_by: userId,
    onChainStatus: 'skipped',
    dataHashVersion: 'v2',
  });

  notifyProductStatusChanged(
    updated.created_by.toString(),
    updated.name,
    currentStatus,
    nextStatus,
    productId
  ).catch((err) => {
    console.error('Failed to send product status notification:', err.message);
  });

  return updated.populate('farming_area', 'name address area_size status');
};

export const updateProductCameras = async (
  productId: string,
  liveCameras: ILiveCamera[],
  userId: string,
  userRole: string
) => {
  const product = await Product.findOne({ _id: productId, ...activeProductQuery });
  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  if (userRole === 'farmer' && product.created_by.toString() !== userId) {
    throw new UnauthorizedError('Bạn không có quyền quản lý camera của lô này');
  }

  const sanitized = sanitizeLiveCameras(liveCameras);
  const updated = await Product.findOneAndUpdate(
    { _id: product._id, ...activeProductQuery },
    { $set: { live_cameras: sanitized } },
    { new: true, runValidators: true }
  );
  if (!updated) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }
  return updated;
};

export const deleteProduct = async (productId: string, userId: string) => {
  const product = await Product.findOneAndUpdate(
    { _id: productId, ...activeProductQuery },
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deleted_by: userId,
      },
    },
    { new: true }
  );

  if (!product) {
    throw new NotFoundError(`Không tìm thấy sản phẩm ${productId}`);
  }

  return product;
};

export const restoreProduct = async (productId: string) => {
  const product = await Product.findOneAndUpdate(
    { _id: productId, isDeleted: true },
    {
      $set: { isDeleted: false },
      $unset: { deletedAt: 1, deleted_by: 1 },
    },
    { new: true, runValidators: true }
  )
    .populate('created_by', 'first_name last_name email')
    .populate('farming_area', 'name address area_size');

  if (!product) {
    throw new NotFoundError(`Không tìm thấy lô đã lưu trữ ${productId}`);
  }

  return product;
};

export const permanentlyDeleteProduct = async (productId: string) => {
  const product = await Product.findOne({ _id: productId, isDeleted: true });
  if (!product) {
    throw new NotFoundError(`Không tìm thấy lô đã lưu trữ ${productId}`);
  }

  const [
    traceEventCount,
    qualityInspectionCount,
    diseaseDetectionCount,
    supplyChainRecordCount,
    inventoryTransactionCount,
    cameraCount,
    certificationCount,
    derivedProductCount,
  ] = await Promise.all([
    TraceEvent.countDocuments({ product: productId }),
    QualityInspection.countDocuments({ product: productId }),
    DiseaseDetection.countDocuments({ product: productId }),
    SupplyChainRecord.countDocuments({
      $or: [{ product: productId }, { related_products: productId }],
    }),
    InventoryTransaction.countDocuments({
      $or: [{ product: productId }, { related_products: productId }],
    }),
    Camera.countDocuments({ product: productId }),
    Certification.countDocuments({ products: productId }),
    Product.countDocuments({
      $or: [{ parent_product: productId }, { source_products: productId }],
    }),
  ]);

  const totalRelated =
    traceEventCount +
    qualityInspectionCount +
    diseaseDetectionCount +
    supplyChainRecordCount +
    inventoryTransactionCount +
    cameraCount +
    certificationCount +
    derivedProductCount;

  if (totalRelated > 0 || product.onChainBatchId) {
    throw new BadRequestError(
      'Không thể xóa vĩnh viễn lô đã có lịch sử truy xuất, tồn kho, kiểm nghiệm, nhận diện bệnh, chuỗi cung ứng hoặc dữ liệu blockchain. Hãy giữ ở thùng rác để bảo toàn hồ sơ.'
    );
  }

  await Product.deleteOne({ _id: productId, isDeleted: true });
  return product;
};
