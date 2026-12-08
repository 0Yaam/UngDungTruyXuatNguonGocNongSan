import Product from '../models/Product';
import FarmingArea from '../models/FarmingArea';
import InventoryTransaction, {
  InventoryTransactionType,
} from '../models/InventoryTransaction';
import SupplyChainRecord from '../models/SupplyChainRecord';
import TraceEvent from '../models/TraceEvent';
import env from '../config/env';
import generateQR from '../utils/qrcode';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors';
import { sanitizeMediaItems } from '../utils/urlValidation';
import { createProductWithUniqueBatchCode, sanitizeLiveCameras } from './product.service';
import { notifyProductStatusChanged } from './notification.service';

const EPSILON = 0.000001;
const INVENTORY_NOTE_MAX_LENGTH = 1000;
const PRODUCT_NAME_MAX_LENGTH = 200;
const PRODUCT_UNIT_MAX_LENGTH = 30;
const LOCATION_MAX_LENGTH = 500;
const RECALL_REASON_MAX_LENGTH = 3000;

const roundQuantity = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const normalizeUnit = (value?: string) => (value || 'kg').trim().toLowerCase();

const normalizeOptionalText = (
  value: unknown,
  fieldLabel: string,
  maxLength: number
): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestError(`${fieldLabel} không hợp lệ`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) {
    throw new BadRequestError(`${fieldLabel} không được vượt quá ${maxLength} ký tự`);
  }
  return trimmed;
};

const populateSupplyChainRecord = (query: any) =>
  query
    .populate('product', 'name category origin status current_quantity unit')
    .populate('related_products', 'name category origin status current_quantity unit')
    .populate('created_by', 'first_name last_name');

const assertPositiveQuantity = (value: unknown, field = 'Số lượng') => {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    throw new BadRequestError(`${field} phải lớn hơn 0`);
  }
  const quantity = Number(value);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new BadRequestError(`${field} phải lớn hơn 0`);
  }
  return roundQuantity(quantity);
};

const assertOutputWithinInput = (input: number, output: number, message: string) => {
  if (output - input > EPSILON) {
    throw new BadRequestError(message);
  }
};

const buildLossMetadata = (input: number, output: number, reason?: string) => {
  const lossQuantity = roundQuantity(Math.max(input - output, 0));
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  return {
    loss_quantity: lossQuantity,
    loss_rate: input > 0 ? roundQuantity(lossQuantity / input) : 0,
    loss_reason:
      trimmedReason ||
      (lossQuantity > EPSILON ? 'Hao hụt khi phân loại, sơ chế hoặc đóng gói' : undefined),
  };
};

const assertProductAccess = async (productId: string, userId: string, role: string) => {
  const product = await Product.findOne({ _id: productId, isDeleted: { $ne: true } });
  if (!product) throw new NotFoundError(`Không tìm thấy lô ${productId}`);
  if (role === 'farmer' && product.created_by.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được thao tác trên lô do mình quản lý');
  }
  return product;
};

const assertFarmingAreaAccess = async (
  farmingAreaId: string | undefined,
  userId: string,
  role: string
) => {
  if (!farmingAreaId) return;
  const farmingArea = await FarmingArea.findById(farmingAreaId);
  if (!farmingArea) throw new NotFoundError(`Không tìm thấy vùng trồng ${farmingAreaId}`);
  if (role === 'farmer' && farmingArea.owner.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được gắn lô vào vùng trồng của mình');
  }
};

const createTransaction = async (data: {
  product: string;
  type: InventoryTransactionType;
  quantity: number;
  unit: string;
  balance_before: number;
  balance_after: number;
  related_products?: string[];
  note?: string;
  metadata?: Record<string, unknown>;
  created_by: string;
}) =>
  InventoryTransaction.create({
    ...data,
    related_products: data.related_products || [],
  });

const createTimelineEvent = async (data: {
  product: any;
  description: string;
  details?: Record<string, unknown>;
  recorded_by: string;
}) =>
  TraceEvent.create({
    product: data.product._id,
    batchId: data.product._id.toString(),
    eventType: 'STATUS_UPDATE',
    description: data.description,
    details: data.details || {},
    images: [],
    videos: [],
    recorded_by: data.recorded_by,
    onChainStatus: 'skipped',
  });

const assignQRCode = async (product: any) => {
  const batchId = product._id.toString();
  const traceUrl = `${env.FRONTEND_URL || 'http://localhost:3000'}/trace/${batchId}`;
  product.qrcode = await generateQR(traceUrl);
  await Product.updateOne({ _id: product._id }, { $set: { qrcode: product.qrcode } });
};

const assertMutableStatus = (product: any, actionLabel: string) => {
  if (product.status === 'recalled') {
    throw new BadRequestError(`Không thể ${actionLabel} đối với lô "${product.name}" đã bị thu hồi`);
  }
  if (product.status === 'completed') {
    throw new BadRequestError(`Không thể ${actionLabel} đối với lô "${product.name}" đã hoàn tất`);
  }
  if (product.status === 'draft' && (actionLabel === 'tách lô' || actionLabel === 'gộp lô' || actionLabel === 'nhận gộp lô')) {
    throw new BadRequestError(`Không thể ${actionLabel} đối với lô "${product.name}" đang ở trạng thái bản nháp. Hãy kích hoạt lô trước.`);
  }
};

const buildChildProductPayload = (source: any, child: any, userId: string, batchCode: string) => ({
  name: child.name || `${source.name} - lô tách`.slice(0, PRODUCT_NAME_MAX_LENGTH),
  batch_code: batchCode,
  category: child.category || source.category,
  type: child.type || source.type,
  description: child.description || source.description,
  origin: child.origin || source.origin,
  cultivation_time: child.cultivation_time || source.cultivation_time,
  images: child.images || source.images || [],
  live_cameras: child.live_cameras || [],
  farming_area: child.farming_area || source.farming_area,
  initial_quantity: child.quantity,
  current_quantity: child.quantity,
  unit: child.unit || source.unit || 'kg',
  parent_product: source._id,
  source_products: [source._id],
  status: 'active',
  created_by: userId,
});

export const getInventoryByProduct = async (productId: string, userId: string, role: string) => {
  const product = await assertProductAccess(productId, userId, role);
  const transactions = await InventoryTransaction.find({ product: productId })
    .populate('related_products', 'name category current_quantity unit status')
    .populate('created_by', 'first_name last_name')
    .sort({ occurred_at: -1, createdAt: -1 });

  return { product, transactions };
};

export const adjustInventory = async (
  productId: string,
  data: {
    type: 'IN' | 'OUT';
    quantity: number;
    note?: string;
  },
  userId: string,
  role: string
) => {
  const product = await assertProductAccess(productId, userId, role);
  assertMutableStatus(product, 'điều chỉnh tồn kho');
  const quantity = assertPositiveQuantity(data.quantity);
  const isOut = data.type === 'OUT';

  if (!['IN', 'OUT'].includes(data.type)) {
    throw new BadRequestError('Loại điều chỉnh tồn kho phải là IN hoặc OUT');
  }
  const note = normalizeOptionalText(data.note, 'Ghi chú điều chỉnh tồn kho', INVENTORY_NOTE_MAX_LENGTH);

  const delta = isOut ? -quantity : quantity;
  const filter: Record<string, unknown> = {
    _id: product._id,
    isDeleted: { $ne: true },
    status: { $nin: ['recalled', 'completed'] },
  };
  if (isOut) {
    filter.current_quantity = { $gte: quantity - EPSILON };
  }

  const beforeDoc = await Product.findOneAndUpdate(
    filter,
    [
      {
        $set: {
          current_quantity: {
            $round: [
              { $max: [0, { $add: [{ $ifNull: ['$current_quantity', 0] }, delta] }] },
              6,
            ],
          },
          initial_quantity: {
            $cond: [
              { $gt: [{ $ifNull: ['$initial_quantity', 0] }, 0] },
              '$initial_quantity',
              {
                $round: [
                  {
                    $max: [
                      { $max: [0, { $ifNull: ['$current_quantity', 0] }] },
                      { $max: [0, { $add: [{ $ifNull: ['$current_quantity', 0] }, delta] }] },
                    ],
                  },
                  6,
                ],
              },
            ],
          },
          updatedAt: '$$NOW',
        },
      },
    ],
    { new: false }
  );

  if (!beforeDoc) {
    throw new BadRequestError(
      `Không đủ tồn kho. Tồn hiện tại: ${product.current_quantity || 0} ${product.unit || 'kg'}, yêu cầu xuất: ${quantity} ${product.unit || 'kg'}`
    );
  }

  const current = roundQuantity(Math.max(0, beforeDoc.current_quantity || 0));
  const next = roundQuantity(Math.max(0, current + delta));
  const nextInitial =
    beforeDoc.initial_quantity && beforeDoc.initial_quantity > 0
      ? beforeDoc.initial_quantity
      : Math.max(current, next);
  beforeDoc.current_quantity = next;
  beforeDoc.initial_quantity = nextInitial;

  const transaction = await createTransaction({
    product: beforeDoc._id.toString(),
    type: isOut ? 'ADJUST_OUT' : 'ADJUST_IN',
    quantity,
    unit: beforeDoc.unit || 'kg',
    balance_before: current,
    balance_after: next,
    note,
    created_by: userId,
  });

  return { product: beforeDoc, transaction };
};

export const splitProduct = async (
  sourceProductId: string,
  data: {
    quantity: number;
    children: Array<{
      name?: string;
      category?: string;
      type?: 'Plant' | 'Animal';
      description?: string;
      origin?: string;
      cultivation_time?: string;
      farming_area?: string;
      images?: { path: string; filename: string }[];
      live_cameras?: any[];
      quantity: number;
      unit?: string;
      status?: 'draft' | 'active' | 'completed' | 'recalled';
    }>;
    note?: string;
    loss_reason?: string;
  },
  userId: string,
  role: string
) => {
  const source = await assertProductAccess(sourceProductId, userId, role);
  assertMutableStatus(source, 'tách lô');
  const splitQuantity = assertPositiveQuantity(data.quantity, 'Số lượng tách');
  const children = Array.isArray(data.children) ? data.children : [];

  if (!children.length) {
    throw new BadRequestError('Vui lòng khai báo ít nhất một lô con');
  }
  if ((source.current_quantity || 0) + EPSILON < splitQuantity) {
    throw new BadRequestError(
      `Không đủ tồn để tách. Tồn hiện tại: ${source.current_quantity || 0} ${source.unit || 'kg'}`
    );
  }

  const normalizedChildren = children.map((child, index) => ({
    ...child,
    quantity: assertPositiveQuantity(child.quantity, `Số lượng lô con #${index + 1}`),
  }));
  const childrenTotal = roundQuantity(
    normalizedChildren.reduce((sum, child) => sum + child.quantity, 0)
  );
  assertOutputWithinInput(
    splitQuantity,
    childrenTotal,
    `Tổng số lượng lô con (${childrenTotal}) không được lớn hơn số lượng tách (${splitQuantity})`
  );
  const note = normalizeOptionalText(data.note, 'Ghi chú tách lô', INVENTORY_NOTE_MAX_LENGTH);
  const lossReason = normalizeOptionalText(data.loss_reason, 'Lý do hao hụt', INVENTORY_NOTE_MAX_LENGTH);
  const loss = buildLossMetadata(splitQuantity, childrenTotal, lossReason);

  for (const child of normalizedChildren) {
    await assertFarmingAreaAccess(child.farming_area, userId, role);
    if (child.name !== undefined) {
      child.name = normalizeOptionalText(child.name, 'Tên lô con', PRODUCT_NAME_MAX_LENGTH);
    }
    if (child.category !== undefined) {
      child.category = normalizeOptionalText(child.category, 'Danh mục lô con', 200);
    }
    if (child.description !== undefined) {
      child.description = normalizeOptionalText(child.description, 'Mô tả lô con', 5000);
    }
    if (child.origin !== undefined) {
      child.origin = normalizeOptionalText(child.origin, 'Nguồn gốc lô con', 300);
    }
    if (child.cultivation_time !== undefined) {
      child.cultivation_time = normalizeOptionalText(child.cultivation_time, 'Thời gian canh tác lô con', 200);
    }
    if (child.unit !== undefined) {
      child.unit = normalizeOptionalText(child.unit, 'Đơn vị lô con', PRODUCT_UNIT_MAX_LENGTH);
    }
    if (child.type && !['Plant', 'Animal'].includes(child.type)) {
      throw new BadRequestError(`Loại sản phẩm lô con không hợp lệ: ${child.type}`);
    }
    if (child.images !== undefined) {
      child.images = sanitizeMediaItems(child.images, 'Đường dẫn ảnh lô con không hợp lệ');
    }
    if (child.live_cameras !== undefined) {
      child.live_cameras = sanitizeLiveCameras(child.live_cameras);
    }
    const childUnit = child.unit || source.unit || 'kg';
    if (normalizeUnit(childUnit) !== normalizeUnit(source.unit)) {
      throw new BadRequestError('Đơn vị của lô con phải giống đơn vị lô cha');
    }
  }

  const beforeDoc = await Product.findOneAndUpdate(
    {
      _id: source._id,
      isDeleted: { $ne: true },
      status: { $nin: ['recalled', 'completed', 'draft'] },
      current_quantity: { $gte: splitQuantity - EPSILON },
    },
    [
      {
        $set: {
          initial_quantity: {
            $cond: [
              { $gt: [{ $ifNull: ['$initial_quantity', 0] }, 0] },
              '$initial_quantity',
              { $round: [{ $max: [0, { $ifNull: ['$current_quantity', 0] }] }, 6] },
            ],
          },
          current_quantity: {
            $let: {
              vars: {
                raw: {
                  $round: [
                    { $max: [0, { $subtract: [{ $ifNull: ['$current_quantity', 0] }, splitQuantity] }] },
                    6,
                  ],
                },
              },
              in: { $cond: [{ $lte: ['$$raw', EPSILON] }, 0, '$$raw'] },
            },
          },
        },
      },
      {
        $set: {
          status: {
            $cond: [{ $lte: ['$current_quantity', EPSILON] }, 'completed', '$status'],
          },
          updatedAt: '$$NOW',
        },
      },
    ],
    { new: false }
  );

  if (!beforeDoc) {
    throw new BadRequestError(
      `Không đủ tồn để tách. Tồn hiện tại: ${source.current_quantity || 0} ${source.unit || 'kg'}`
    );
  }

  const previousStatus = beforeDoc.status;
  const before = roundQuantity(Math.max(0, beforeDoc.current_quantity || 0));
  const rawAfter = roundQuantity(Math.max(0, before - splitQuantity));
  const after = rawAfter <= EPSILON ? 0 : rawAfter;
  const markedCompleted = after === 0 && previousStatus !== 'completed';
  const nextInitial =
    beforeDoc.initial_quantity && beforeDoc.initial_quantity > 0
      ? beforeDoc.initial_quantity
      : before;
  const nextStatus = after === 0 ? 'completed' : previousStatus;

  const createdChildren: any[] = [];
  try {
    for (const child of normalizedChildren) {
      const product = await createProductWithUniqueBatchCode(
        child.name || beforeDoc.name,
        child.category || beforeDoc.category,
        (childBatchCode) => buildChildProductPayload(beforeDoc, child, userId, childBatchCode)
      );
      await assignQRCode(product);
      createdChildren.push(product);
    }
  } catch (error) {
    if (createdChildren.length) {
      await Product.deleteMany({ _id: { $in: createdChildren.map((c) => c._id) } }).catch(() => undefined);
    }
    await Product.updateOne(
      { _id: beforeDoc._id },
      [
        {
          $set: {
            current_quantity: {
              $round: [{ $add: [{ $ifNull: ['$current_quantity', 0] }, splitQuantity] }, 6],
            },
            ...(markedCompleted
              ? {
                  status: {
                    $cond: [{ $eq: ['$status', 'completed'] }, previousStatus, '$status'],
                  },
                }
              : {}),
            updatedAt: '$$NOW',
          },
        },
      ]
    ).catch(() => undefined);
    throw error;
  }

  source.current_quantity = after;
  source.initial_quantity = nextInitial;
  source.status = nextStatus as any;

  const relatedIds = createdChildren.map((product) => product._id.toString());
  const sourceTransaction = await createTransaction({
    product: source._id.toString(),
    type: 'SPLIT_OUT',
    quantity: splitQuantity,
    unit: source.unit || 'kg',
    balance_before: before,
    balance_after: source.current_quantity,
    related_products: relatedIds,
    note,
    metadata: { operation: 'SPLIT' },
    created_by: userId,
  });

  await Promise.all(
    createdChildren.map((product) =>
      createTransaction({
        product: product._id.toString(),
        type: 'SPLIT_IN',
        quantity: product.current_quantity,
        unit: product.unit || source.unit || 'kg',
        balance_before: 0,
        balance_after: product.current_quantity,
        related_products: [source._id.toString()],
        note,
        metadata: { operation: 'SPLIT' },
        created_by: userId,
      })
    )
  );

  const supplyChainRecord = await SupplyChainRecord.create({
    product: source._id,
    related_products: createdChildren.map((product) => product._id),
    operation_type: 'SPLIT',
    title: 'Tách lô',
    description: note || `Tách ${splitQuantity} ${source.unit || 'kg'} từ lô ${source.name}`,
    status: 'COMPLETED',
    quantity: splitQuantity,
    unit: source.unit || 'kg',
    metadata: {
      balance_check: {
        input: splitQuantity,
        output: childrenTotal,
        balanced: Math.abs(splitQuantity - childrenTotal) <= EPSILON,
        ...loss,
      },
      source: {
        product: source._id,
        balance_before: before,
        balance_after: source.current_quantity,
      },
      children: createdChildren.map((product) => ({
        product: product._id,
        quantity: product.current_quantity,
      })),
      loss,
    },
    created_by: userId,
  });
  const populatedSupplyChainRecord = await populateSupplyChainRecord(
    SupplyChainRecord.findById(supplyChainRecord._id)
  );

  await Promise.all([
    createTimelineEvent({
      product: source,
      description:
        note || `Tách ${splitQuantity} ${source.unit || 'kg'} từ lô ${source.name}`,
      details: {
        operation: 'SPLIT_OUT',
        quantity: splitQuantity,
        unit: source.unit || 'kg',
        balance_before: before,
        balance_after: source.current_quantity,
        children: createdChildren.map((product) => product._id.toString()),
        loss,
      },
      recorded_by: userId,
    }),
    ...createdChildren.map((product) =>
      createTimelineEvent({
        product,
        description:
          note ||
          `Lô được tách từ ${source.name}: ${product.current_quantity} ${product.unit || source.unit || 'kg'}`,
        details: {
          operation: 'SPLIT_IN',
          source_product: source._id.toString(),
          quantity: product.current_quantity,
          unit: product.unit || source.unit || 'kg',
        },
        recorded_by: userId,
      })
    ),
  ]);

  return {
    source,
    children: createdChildren,
    transaction: sourceTransaction,
    supplyChainRecord: populatedSupplyChainRecord,
    balance: {
      input: splitQuantity,
      output: childrenTotal,
      balanced: Math.abs(splitQuantity - childrenTotal) <= EPSILON,
      ...loss,
    },
  };
};

export const mergeProducts = async (
  data: {
    sources: Array<{ product: string; quantity?: number }>;
    target?: {
      product?: string;
      name?: string;
      category?: string;
      type?: 'Plant' | 'Animal';
      description?: string;
      origin?: string;
      cultivation_time?: string;
      farming_area?: string;
      images?: { path: string; filename: string }[];
      live_cameras?: any[];
      unit?: string;
      status?: 'draft' | 'active' | 'completed' | 'recalled';
    };
    target_quantity?: number;
    note?: string;
    loss_reason?: string;
  },
  userId: string,
  role: string
) => {
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const mergeIntoExisting = Boolean(data.target?.product);

  if (sources.length < (mergeIntoExisting ? 1 : 2)) {
    throw new BadRequestError(
      mergeIntoExisting
        ? 'Vui lòng chọn ít nhất 1 lô nguồn để gộp vào lô đích'
        : 'Gộp lô cần ít nhất 2 lô nguồn'
    );
  }
  const uniqueSourceIds = new Set(sources.map((source) => source.product));
  if (uniqueSourceIds.size !== sources.length) {
    throw new BadRequestError('Không được chọn trùng lô nguồn khi gộp');
  }

  const existingTarget = mergeIntoExisting
    ? await assertProductAccess(data.target!.product!, userId, role)
    : null;
  if (existingTarget) {
    assertMutableStatus(existingTarget, 'nhận gộp lô');
  }
  if (existingTarget && uniqueSourceIds.has(existingTarget._id.toString())) {
    throw new BadRequestError('Lô nhận gộp không được đồng thời là lô nguồn bị trừ tồn');
  }

  const sourceProducts: any[] = [];
  for (const source of sources) {
    const product = await assertProductAccess(source.product, userId, role);
    assertMutableStatus(product, 'gộp lô');
    sourceProducts.push(product);
  }

  const targetUnitOverride = normalizeOptionalText(data.target?.unit, 'Đơn vị lô sau gộp', PRODUCT_UNIT_MAX_LENGTH);
  const targetName = normalizeOptionalText(data.target?.name, 'Tên lô sau gộp', PRODUCT_NAME_MAX_LENGTH);
  const targetCategory = normalizeOptionalText(data.target?.category, 'Danh mục lô sau gộp', 200);
  const targetDescription = normalizeOptionalText(data.target?.description, 'Mô tả lô sau gộp', 5000);
  const targetOrigin = normalizeOptionalText(data.target?.origin, 'Nguồn gốc lô sau gộp', 300);
  const targetCultivationTime = normalizeOptionalText(
    data.target?.cultivation_time,
    'Thời gian canh tác lô sau gộp',
    200
  );
  const note = normalizeOptionalText(data.note, 'Ghi chú gộp lô', INVENTORY_NOTE_MAX_LENGTH);
  const lossReason = normalizeOptionalText(data.loss_reason, 'Lý do hao hụt', INVENTORY_NOTE_MAX_LENGTH);

  const unit = (targetUnitOverride || existingTarget?.unit || sourceProducts[0].unit || 'kg').trim();
  const normalizedTargetUnit = normalizeUnit(unit);
  if (existingTarget && normalizeUnit(existingTarget.unit) !== normalizedTargetUnit) {
    throw new BadRequestError('Lô nhận gộp phải cùng đơn vị tính với lô nguồn');
  }
  for (const product of sourceProducts) {
    if (normalizeUnit(product.unit) !== normalizedTargetUnit) {
      throw new BadRequestError('Các lô gộp phải cùng đơn vị tính');
    }
  }

  const quantities = sources.map((source, index) => {
    const available = sourceProducts[index].current_quantity || 0;
    const quantity =
      source.quantity === undefined
        ? assertPositiveQuantity(available, `Số lượng tồn lô nguồn #${index + 1}`)
        : assertPositiveQuantity(source.quantity, `Số lượng lô nguồn #${index + 1}`);
    if (available + EPSILON < quantity) {
      throw new BadRequestError(
        `Lô ${sourceProducts[index].name} không đủ tồn. Tồn hiện tại: ${available} ${unit}`
      );
    }
    return quantity;
  });

  const totalInput = roundQuantity(quantities.reduce((sum, quantity) => sum + quantity, 0));
  const targetQuantity =
    data.target_quantity === undefined
      ? totalInput
      : assertPositiveQuantity(data.target_quantity, 'Số lượng lô sau gộp');
  assertOutputWithinInput(
    totalInput,
    targetQuantity,
    `Số lượng lô sau gộp (${targetQuantity}) không được lớn hơn tổng số lượng lô nguồn (${totalInput})`
  );
  const loss = buildLossMetadata(totalInput, targetQuantity, lossReason);

  const first = sourceProducts[0];
  if (data.target?.type && !['Plant', 'Animal'].includes(data.target.type)) {
    throw new BadRequestError(`Loại sản phẩm lô sau gộp không hợp lệ: ${data.target.type}`);
  }
  const sanitizedTargetImages =
    data.target?.images !== undefined
      ? sanitizeMediaItems(data.target.images, 'Đường dẫn ảnh lô sau gộp không hợp lệ')
      : undefined;
  const sanitizedTargetCameras =
    data.target?.live_cameras !== undefined
      ? sanitizeLiveCameras(data.target.live_cameras)
      : [];
  await assertFarmingAreaAccess(data.target?.farming_area, userId, role);

  const debitedSnapshots: Array<{
    product: any;
    index: number;
    quantity: number;
    before: number;
    previousStatus: string;
    after: number;
    markedCompleted: boolean;
  }> = [];

  const rollbackDebitedSources = async () => {
    await Promise.all(
      debitedSnapshots.map((snap) =>
        Product.updateOne(
          { _id: snap.product._id },
          [
            {
              $set: {
                current_quantity: {
                  $round: [{ $add: [{ $ifNull: ['$current_quantity', 0] }, snap.quantity] }, 6],
                },
                ...(snap.markedCompleted
                  ? {
                      status: {
                        $cond: [{ $eq: ['$status', 'completed'] }, snap.previousStatus, '$status'],
                      },
                    }
                  : {}),
                updatedAt: '$$NOW',
              },
            },
          ]
        ).catch(() => undefined)
      )
    );
  };

  try {
    for (let index = 0; index < sourceProducts.length; index++) {
      const product = sourceProducts[index];
      const quantity = quantities[index];
      const beforeDoc = await Product.findOneAndUpdate(
        {
          _id: product._id,
          isDeleted: { $ne: true },
          status: { $nin: ['recalled', 'completed', 'draft'] },
          current_quantity: { $gte: quantity - EPSILON },
        },
        [
          {
            $set: {
              initial_quantity: {
                $cond: [
                  { $gt: [{ $ifNull: ['$initial_quantity', 0] }, 0] },
                  '$initial_quantity',
                  { $round: [{ $max: [0, { $ifNull: ['$current_quantity', 0] }] }, 6] },
                ],
              },
              current_quantity: {
                $let: {
                  vars: {
                    raw: {
                      $round: [
                        { $max: [0, { $subtract: [{ $ifNull: ['$current_quantity', 0] }, quantity] }] },
                        6,
                      ],
                    },
                  },
                  in: { $cond: [{ $lte: ['$$raw', EPSILON] }, 0, '$$raw'] },
                },
              },
            },
          },
          {
            $set: {
              status: {
                $cond: [{ $lte: ['$current_quantity', EPSILON] }, 'completed', '$status'],
              },
              updatedAt: '$$NOW',
            },
          },
        ],
        { new: false }
      );
      if (!beforeDoc) {
        throw new BadRequestError(
          `Lô ${product.name} không đủ tồn hoặc không thể gộp. Tồn hiện tại: ${product.current_quantity || 0} ${unit}`
        );
      }
      const previousStatus = beforeDoc.status;
      const before = roundQuantity(Math.max(0, beforeDoc.current_quantity || 0));
      const rawAfter = roundQuantity(Math.max(0, before - quantity));
      const after = rawAfter <= EPSILON ? 0 : rawAfter;
      const markedCompleted = after === 0 && previousStatus !== 'completed';
      product.current_quantity = after;
      product.status = after === 0 ? 'completed' : previousStatus;
      debitedSnapshots.push({
        product,
        index,
        quantity,
        before,
        previousStatus,
        after,
        markedCompleted,
      });
    }
  } catch (error) {
    await rollbackDebitedSources();
    throw error;
  }

  let targetBefore = existingTarget?.current_quantity || 0;
  let targetProduct: any;
  let createdNewTarget = false;
  try {
    if (existingTarget) {
      const sourceIds = sourceProducts.map((product) => product._id);
      const beforeTarget = await Product.findOneAndUpdate(
        {
          _id: existingTarget._id,
          isDeleted: { $ne: true },
          status: { $nin: ['recalled', 'completed', 'draft'] },
        },
        [
          {
            $set: {
              initial_quantity: {
                $cond: [
                  { $gt: [{ $ifNull: ['$initial_quantity', 0] }, 0] },
                  '$initial_quantity',
                  {
                    $round: [
                      {
                        $max: [
                          { $max: [0, { $ifNull: ['$current_quantity', 0] }] },
                          { $add: [{ $max: [0, { $ifNull: ['$current_quantity', 0] }] }, targetQuantity] },
                        ],
                      },
                      6,
                    ],
                  },
                ],
              },
              current_quantity: {
                $round: [
                  { $add: [{ $max: [0, { $ifNull: ['$current_quantity', 0] }] }, targetQuantity] },
                  6,
                ],
              },
              source_products: {
                $setUnion: [
                  { $ifNull: ['$source_products', []] },
                  sourceIds,
                ],
              },
              ...(targetName ? { name: targetName } : {}),
              updatedAt: '$$NOW',
            },
          },
        ],
        { new: false }
      );
      if (!beforeTarget) {
        throw new BadRequestError(`Lô nhận gộp "${existingTarget.name}" không còn ở trạng thái hợp lệ`);
      }
      targetBefore = roundQuantity(Math.max(0, beforeTarget.current_quantity || 0));
      const targetAfter = roundQuantity(Math.max(0, targetBefore + targetQuantity));
      beforeTarget.current_quantity = targetAfter;
      beforeTarget.initial_quantity =
        beforeTarget.initial_quantity && beforeTarget.initial_quantity > 0
          ? beforeTarget.initial_quantity
          : Math.max(targetBefore, targetAfter);
      if (targetName) beforeTarget.name = targetName;
      beforeTarget.source_products = Array.from(
        new Set([
          ...(beforeTarget.source_products || []).map((id: any) => id.toString()),
          ...sourceProducts.map((product) => product._id.toString()),
        ])
      ) as any;
      targetProduct = beforeTarget;
    } else {
      targetProduct = await createProductWithUniqueBatchCode(
        targetName || first.name,
        targetCategory || first.category,
        (targetBatchCode) => ({
          name: targetName || `${first.name} - lô gộp`.slice(0, PRODUCT_NAME_MAX_LENGTH),
          batch_code: targetBatchCode,
          category: targetCategory || first.category,
          type: data.target?.type || first.type,
          description: targetDescription || first.description,
          origin: targetOrigin || first.origin,
          cultivation_time: targetCultivationTime || first.cultivation_time,
          images: sanitizedTargetImages ?? first.images ?? [],
          live_cameras: sanitizedTargetCameras,
          farming_area: data.target?.farming_area || first.farming_area,
          initial_quantity: targetQuantity,
          current_quantity: targetQuantity,
          unit,
          source_products: sourceProducts.map((product) => product._id),
          status: 'active',
          created_by: userId,
        })
      );
      createdNewTarget = true;
      await assignQRCode(targetProduct);
    }
  } catch (error) {
    if (createdNewTarget && targetProduct?._id) {
      await Product.deleteOne({ _id: targetProduct._id }).catch(() => undefined);
    }
    await rollbackDebitedSources();
    throw error;
  }

  await Promise.all(
    debitedSnapshots.map((snap) =>
      createTransaction({
        product: snap.product._id.toString(),
        type: 'MERGE_OUT',
        quantity: quantities[snap.index],
        unit,
        balance_before: snap.before,
        balance_after: snap.after,
        related_products: [targetProduct._id.toString()],
        note,
        metadata: { operation: 'MERGE' },
        created_by: userId,
      })
    )
  );

  const targetTransaction = await createTransaction({
    product: targetProduct._id.toString(),
    type: 'MERGE_IN',
    quantity: targetQuantity,
    unit,
    balance_before: targetBefore,
    balance_after: existingTarget ? targetProduct.current_quantity : targetQuantity,
    related_products: sourceProducts.map((product) => product._id.toString()),
    note,
    metadata: { operation: 'MERGE' },
    created_by: userId,
  });

  const supplyChainRecord = await SupplyChainRecord.create({
    product: targetProduct._id,
    related_products: sourceProducts.map((product) => product._id),
    operation_type: 'MERGE',
    title: 'Gộp lô',
    description: note || `Gộp ${sources.length} lô vào ${targetProduct.name}`,
    status: 'COMPLETED',
    quantity: targetQuantity,
    unit,
    metadata: {
      balance_check: {
        input: totalInput,
        output: targetQuantity,
        balanced: Math.abs(totalInput - targetQuantity) <= EPSILON,
        ...loss,
      },
      target: {
        product: targetProduct._id,
        quantity: targetQuantity,
        balance_before: targetBefore,
        balance_after: existingTarget ? targetProduct.current_quantity : targetQuantity,
        mode: existingTarget ? 'MERGE_INTO_EXISTING' : 'CREATE_MERGED_BATCH',
      },
      sources: sourceProducts.map((product, index) => ({
        product: product._id,
        quantity: quantities[index],
      })),
      loss,
    },
    created_by: userId,
  });
  const populatedSupplyChainRecord = await populateSupplyChainRecord(
    SupplyChainRecord.findById(supplyChainRecord._id)
  );

  await Promise.all([
    createTimelineEvent({
      product: targetProduct,
      description: note || `Gộp ${sources.length} lô vào ${targetProduct.name}`,
      details: {
        operation: 'MERGE_IN',
        quantity: targetQuantity,
        unit,
        balance_before: targetBefore,
        balance_after: existingTarget ? targetProduct.current_quantity : targetQuantity,
        sources: sourceProducts.map((product, index) => ({
          product: product._id.toString(),
          quantity: quantities[index],
        })),
        loss,
      },
      recorded_by: userId,
    }),
    ...sourceProducts.map((product, index) =>
      createTimelineEvent({
        product,
        description:
          note ||
          `Gộp ${quantities[index]} ${unit} từ ${product.name} vào ${targetProduct.name}`,
        details: {
          operation: 'MERGE_OUT',
          target_product: targetProduct._id.toString(),
          quantity: quantities[index],
          unit,
          balance_after: product.current_quantity,
          completed: product.status === 'completed',
        },
        recorded_by: userId,
      })
    ),
  ]);

  return {
    target: targetProduct,
    sources: sourceProducts,
    transaction: targetTransaction,
    supplyChainRecord: populatedSupplyChainRecord,
    balance: {
      input: totalInput,
      output: targetQuantity,
      balanced: Math.abs(totalInput - targetQuantity) <= EPSILON,
      ...loss,
    },
  };
};

export const recallProduct = async (
  productId: string,
  data: {
    quantity?: number;
    reason: string;
    note?: string;
    occurred_at?: string | Date;
    location?: string;
    status?: 'IN_PROGRESS' | 'COMPLETED';
  },
  userId: string,
  role: string
) => {
  const product = await assertProductAccess(productId, userId, role);
  if (product.status === 'recalled') {
    throw new BadRequestError('Lô hàng này đã ở trạng thái thu hồi');
  }
  const reason = typeof data?.reason === 'string' ? data.reason.trim() : '';
  if (!reason || reason.length < 5) {
    throw new BadRequestError('Vui lòng nhập lý do thu hồi rõ ràng (tối thiểu 5 ký tự)');
  }
  if (reason.length > RECALL_REASON_MAX_LENGTH) {
    throw new BadRequestError(`Lý do thu hồi không được vượt quá ${RECALL_REASON_MAX_LENGTH} ký tự`);
  }

  const note =
    normalizeOptionalText(data?.note, 'Ghi chú thu hồi', INVENTORY_NOTE_MAX_LENGTH) || '';
  const location = normalizeOptionalText(data?.location, 'Địa điểm thu hồi', LOCATION_MAX_LENGTH);

  const recallStatus = data?.status === undefined ? 'IN_PROGRESS' : data.status;
  if (recallStatus !== 'IN_PROGRESS' && recallStatus !== 'COMPLETED') {
    throw new BadRequestError('Trạng thái thu hồi chỉ chấp nhận IN_PROGRESS hoặc COMPLETED');
  }

  let occurredAt = new Date();
  if (data.occurred_at !== undefined && data.occurred_at !== null && data.occurred_at !== '') {
    if (typeof data.occurred_at !== 'string' && !(data.occurred_at instanceof Date)) {
      throw new BadRequestError('Thời điểm thu hồi không hợp lệ');
    }
    const parsedDate =
      data.occurred_at instanceof Date ? new Date(data.occurred_at.getTime()) : new Date(data.occurred_at);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestError('Thời điểm thu hồi không hợp lệ');
    }
    occurredAt = parsedDate;
  }

  const before = product.current_quantity || 0;
  const recallAll =
    data.quantity === undefined || data.quantity === null || (data.quantity as unknown) === '';
  let requestedQuantity = 0;
  if (!recallAll) {
    if (typeof data.quantity === 'boolean') {
      throw new BadRequestError('Số lượng thu hồi không hợp lệ');
    }
    const parsedQty = Number(data.quantity);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      throw new BadRequestError('Số lượng thu hồi không được âm');
    }
    requestedQuantity = roundQuantity(parsedQty);
    if (before + EPSILON < requestedQuantity) {
      throw new BadRequestError(
        `Không đủ tồn để thu hồi. Tồn hiện tại: ${before} ${product.unit || 'kg'}`
      );
    }
  }

  const recallFilter: Record<string, unknown> = {
    _id: product._id,
    isDeleted: { $ne: true },
    status: { $ne: 'recalled' },
  };
  if (!recallAll && requestedQuantity > 0) {
    recallFilter.current_quantity = { $gte: requestedQuantity - EPSILON };
  }

  const beforeRecallDoc = await Product.findOneAndUpdate(
    recallFilter,
    [
      {
        $set: {
          status: 'recalled',
          current_quantity: recallAll
            ? 0
            : {
                $round: [
                  { $max: [0, { $subtract: [{ $ifNull: ['$current_quantity', 0] }, requestedQuantity] }] },
                  6,
                ],
              },
          updatedAt: '$$NOW',
        },
      },
    ],
    { new: false }
  );

  if (!beforeRecallDoc) {
    throw new BadRequestError('Lô hàng đã bị thu hồi hoặc tồn kho vừa thay đổi');
  }

  const previousStatus = beforeRecallDoc.status;
  const actualBefore = roundQuantity(Math.max(0, beforeRecallDoc.current_quantity || 0));
  const quantity = recallAll ? actualBefore : requestedQuantity;
  const after = recallAll ? 0 : roundQuantity(Math.max(0, actualBefore - quantity));
  product.current_quantity = after;
  product.status = 'recalled';

  await createTimelineEvent({
    product,
    description: `Thu hồi lô hàng (${quantity} ${product.unit || 'kg'}): ${reason}`,
    details: {
      oldStatus: previousStatus,
      newStatus: 'recalled',
      reason,
      note,
      recalledQuantity: quantity,
      unit: product.unit || 'kg',
    },
    recorded_by: userId,
  });

  notifyProductStatusChanged(
    product.created_by.toString(),
    product.name,
    previousStatus,
    'recalled',
    product._id.toString()
  ).catch((err) => {
    console.error('Failed to send recall notification:', err.message);
  });

  const transaction = await createTransaction({
    product: product._id.toString(),
    type: 'RECALL_OUT',
    quantity,
    unit: product.unit || 'kg',
    balance_before: actualBefore,
    balance_after: after,
    note: note || reason.slice(0, INVENTORY_NOTE_MAX_LENGTH),
    metadata: {
      operation: 'RECALL',
      recall_reason: reason,
      location,
    },
    created_by: userId,
  });

  const supplyChainRecord = await SupplyChainRecord.create({
    product: product._id,
    related_products: [],
    operation_type: 'RECALL',
    title: 'Thu hồi lô',
    description: note || reason,
    status: recallStatus,
    quantity,
    unit: product.unit || 'kg',
    occurred_at: occurredAt,
    location,
    recall_reason: reason,
    metadata: {
      balance_check: {
        input: actualBefore,
        output: after,
        recalled: quantity,
        balanced: roundQuantity(after + quantity) === roundQuantity(actualBefore),
      },
      product: {
        product: product._id,
        balance_before: actualBefore,
        balance_after: after,
        status: product.status,
      },
    },
    created_by: userId,
  });
  const populatedSupplyChainRecord = await populateSupplyChainRecord(
    SupplyChainRecord.findById(supplyChainRecord._id)
  );

  return {
    product,
    transaction,
    supplyChainRecord: populatedSupplyChainRecord,
    balance: {
      input: actualBefore,
      output: after,
      recalled: quantity,
      balanced: roundQuantity(after + quantity) === roundQuantity(actualBefore),
    },
  };
};
