import { Types } from 'mongoose';
import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import QualityInspection from '../models/QualityInspection';
import SupplyChainRecord from '../models/SupplyChainRecord';
import DiseaseDetection from '../models/DiseaseDetection';
import { NotFoundError } from '../utils/errors';
import { getHistoryFromChain } from './blockchain.service';

const BLOCKCHAIN_READ_TIMEOUT_MS = 2500;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

export const listPublicProducts = async (search?: string, limit = 12) => {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
  const query: Record<string, unknown> = {
    isDeleted: { $ne: true },
    status: { $ne: 'draft' },
  };
  if (typeof search === 'string' && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [
      { batch_code: regex },
      { name: regex },
      { category: regex },
      { origin: regex },
    ];
  }

  const products = await Product.find(query)
    .select('batch_code name category type origin status images onChainBatchId farming_area updatedAt createdAt')
    .populate('farming_area', 'name address')
    .sort({ updatedAt: -1 })
    .limit(safeLimit)
    .lean();

  return { products, count: products.length };
};

export const getPublicTrace = async (identifier: string) => {
  const normalized = (identifier || '').trim();
  if (!normalized) {
    throw new NotFoundError('Không tìm thấy thông tin truy xuất');
  }

  const matchQuery: Record<string, unknown> = {
    isDeleted: { $ne: true },
    status: { $ne: 'draft' },
  };
  if (/^[a-fA-F0-9]{24}$/.test(normalized) && Types.ObjectId.isValid(normalized)) {
    matchQuery._id = normalized;
  } else {
    matchQuery.batch_code = new RegExp(`^${escapeRegex(normalized)}$`, 'i');
  }

  const product = await Product.findOne(matchQuery)
    .select(
      'batch_code name category type description origin cultivation_time images qrcode status onChainBatchId farming_area initial_quantity current_quantity unit live_cameras created_by createdAt updatedAt'
    )
    .populate({
      path: 'farming_area',
      select: 'name address area_size coordinates status owner certifications',
      populate: [
        {
          path: 'certifications',
          select:
            'name type certificate_number status expiry_date issuing_authority scope document_url',
        },
        {
          path: 'owner',
          select: 'first_name last_name',
        },
      ],
    });

  if (!product) {
    throw new NotFoundError(`Không tìm thấy thông tin truy xuất cho mã "${normalized}"`);
  }

  const resolvedProductId = product._id;

  const productObj = product.toObject();
  if (Array.isArray(productObj.live_cameras)) {
    productObj.live_cameras = productObj.live_cameras.filter((cam) => cam.is_active !== false);
  }
  const farmingAreaAny = productObj.farming_area as any;
  if (farmingAreaAny && Array.isArray(farmingAreaAny.certifications)) {
    const now = Date.now();
    farmingAreaAny.certifications = farmingAreaAny.certifications.map((cert: any) => {
      if (
        cert.status === 'valid' &&
        cert.expiry_date &&
        new Date(cert.expiry_date).getTime() < now
      ) {
        return { ...cert, status: 'expired' };
      }
      return cert;
    });
  }

  const [events, qualityInspections, supplyChainRecords, diseaseDetections] =
    await Promise.all([
      TraceEvent.find({ product: resolvedProductId })
        .select(
          'product batchId eventType description details images videos dataHash txHash blockNumber onChainStatus actionIndex createdAt'
        )
        .populate('recorded_by', 'first_name last_name')
        .sort({ createdAt: 1 }),
      QualityInspection.find({ product: resolvedProductId })
        .select(
          'product report_number inspection_type laboratory sample_date result_date result summary metrics document_url createdAt'
        )
        .sort({ sample_date: -1 }),
      SupplyChainRecord.find({
        $or: [{ product: resolvedProductId }, { related_products: resolvedProductId }],
        status: { $ne: 'CANCELLED' },
      })
        .select(
          'product related_products operation_type title description from_organization to_organization status quantity unit occurred_at location temperature humidity vehicle recall_reason metadata createdAt'
        )
        .populate('product', 'name category origin')
        .populate('related_products', 'name category origin')
        .populate('from_organization', 'name type address')
        .populate('to_organization', 'name type address')
        .sort({ occurred_at: 1 }),
      DiseaseDetection.find({ product: resolvedProductId })
        .select(
          'product images candidates top_disease overall_risk model_version analysis_status inference_engine warnings createdAt'
        )
        .sort({ createdAt: -1 }),
    ]);

  let onChain = null;
  try {
    onChain = await withTimeout(
      getHistoryFromChain(product._id.toString()),
      BLOCKCHAIN_READ_TIMEOUT_MS
    );
  } catch (error: any) {
    console.error('Public trace blockchain getHistory failed:', error.message);
  }

  return {
    product: productObj,
    events,
    qualityInspections,
    supplyChainRecords,
    diseaseDetections,
    onChain,
  };
};
