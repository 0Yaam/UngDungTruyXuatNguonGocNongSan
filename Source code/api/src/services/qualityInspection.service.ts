import Product from '../models/Product';
import QualityInspection, {
  InspectionResult,
  InspectionType,
  IInspectionMetric,
} from '../models/QualityInspection';
import { BadRequestError, NotFoundError } from '../utils/errors';
import { validateSafeDocumentUrl } from '../utils/urlValidation';

export interface QualityInspectionInput {
  product: string;
  report_number: string;
  inspection_type: InspectionType;
  laboratory: string;
  sample_date: Date | string;
  result_date?: Date | string;
  result?: InspectionResult;
  summary?: string;
  metrics?: IInspectionMetric[];
  document_url?: string;
}

const parseValidDate = (value: Date | string, label: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError(`${label} không hợp lệ`);
  }
  return parsed;
};

const validateDocumentUrl = (url?: string): string | undefined =>
  validateSafeDocumentUrl(url, 'Đường dẫn tài liệu kiểm nghiệm không hợp lệ');

const isPublicRole = (userRole?: string) => !userRole || userRole === 'consumer';

export const getAll = async (
  filters: {
    product?: string;
    result?: string;
    inspection_type?: string;
  },
  userRole?: string
) => {
  const query: Record<string, unknown> = {};
  if (typeof filters.result === 'string' && filters.result.trim()) {
    query.result = filters.result.trim();
  }
  if (typeof filters.inspection_type === 'string' && filters.inspection_type.trim()) {
    query.inspection_type = filters.inspection_type.trim();
  }

  const productFilter = typeof filters.product === 'string' ? filters.product.trim() : '';
  if (isPublicRole(userRole)) {
    const allowedProducts = await Product.find({
      isDeleted: { $ne: true },
      status: { $ne: 'draft' },
    }).distinct('_id');
    if (productFilter) {
      const allowed = allowedProducts.some((id) => id.toString() === productFilter);
      if (!allowed) return [];
      query.product = productFilter;
    } else {
      query.product = { $in: allowedProducts };
    }
  } else if (productFilter) {
    query.product = productFilter;
  }

  return QualityInspection.find(query)
    .populate('product', 'name batch_code category origin status')
    .populate('created_by', 'first_name last_name')
    .sort({ sample_date: -1, createdAt: -1 });
};

export const getByProduct = async (productId: string, userRole?: string) => {
  const productQuery: Record<string, unknown> = {
    _id: productId,
    isDeleted: { $ne: true },
  };
  if (isPublicRole(userRole)) {
    productQuery.status = { $ne: 'draft' };
  }
  const product = await Product.exists(productQuery);
  if (!product) throw new NotFoundError(`Không tìm thấy lô ${productId}`);

  return QualityInspection.find({ product: productId })
    .populate('created_by', 'first_name last_name')
    .sort({ sample_date: -1, createdAt: -1 });
};

export const getForUser = async (userId: string, userRole: string) => {
  if (['admin', 'manager'].includes(userRole)) return getAll({}, userRole);
  if (userRole !== 'farmer') return [];
  const products = await Product.find({
    created_by: userId,
    isDeleted: { $ne: true },
  }).select('_id');
  return QualityInspection.find({
    product: { $in: products.map((product) => product._id) },
  })
    .populate('product', 'name batch_code category origin status')
    .populate('created_by', 'first_name last_name')
    .sort({ sample_date: -1, createdAt: -1 });
};

export const getById = async (id: string, userRole?: string) => {
  const inspection = await QualityInspection.findById(id)
    .populate('product', 'name batch_code category origin status isDeleted')
    .populate('created_by', 'first_name last_name');
  if (!inspection) throw new NotFoundError(`Không tìm thấy phiếu ${id}`);
  if (isPublicRole(userRole)) {
    const prod = inspection.product as any;
    if (!prod || prod.isDeleted === true || prod.status === 'draft') {
      throw new NotFoundError(`Không tìm thấy phiếu ${id}`);
    }
  }
  return inspection;
};

export const create = async (data: QualityInspectionInput, userId: string) => {
  const product = await Product.exists({ _id: data.product, isDeleted: { $ne: true } });
  if (!product) throw new NotFoundError(`Không tìm thấy lô ${data.product}`);

  if (
    !data.report_number?.trim() ||
    !data.inspection_type ||
    !data.laboratory?.trim() ||
    !data.sample_date
  ) {
    throw new BadRequestError('Vui lòng điền đầy đủ thông tin bắt buộc');
  }

  const reportNumber = data.report_number.trim();
  if (await QualityInspection.exists({ report_number: reportNumber })) {
    throw new BadRequestError('Số phiếu kiểm nghiệm đã tồn tại');
  }

  const sampleDate = parseValidDate(data.sample_date, 'Ngày lấy mẫu');
  const resultDate = data.result_date
    ? parseValidDate(data.result_date, 'Ngày trả kết quả')
    : undefined;
  if (resultDate && resultDate < sampleDate) {
    throw new BadRequestError('Ngày trả kết quả không được trước ngày lấy mẫu');
  }

  const inspection = await QualityInspection.create({
    product: data.product,
    report_number: reportNumber,
    inspection_type: data.inspection_type,
    laboratory: data.laboratory.trim(),
    sample_date: sampleDate,
    result_date: resultDate,
    result: data.result || 'pending',
    summary: data.summary?.trim(),
    metrics: Array.isArray(data.metrics) ? data.metrics : [],
    document_url: validateDocumentUrl(data.document_url),
    created_by: userId,
  });
  return getById(inspection._id.toString(), 'admin');
};

export const update = async (
  id: string,
  data: Partial<QualityInspectionInput>
) => {
  const current = await QualityInspection.findById(id);
  if (!current) throw new NotFoundError(`Không tìm thấy phiếu ${id}`);

  const safeUpdate: Record<string, unknown> = {};
  const unsetUpdate: Record<string, unknown> = {};

  if (data.product && data.product !== current.product.toString()) {
    const productExists = await Product.exists({ _id: data.product, isDeleted: { $ne: true } });
    if (!productExists) throw new NotFoundError(`Không tìm thấy lô ${data.product}`);
    safeUpdate.product = data.product;
  }

  if (typeof data.report_number === 'string' && data.report_number.trim()) {
    const reportNumber = data.report_number.trim();
    const duplicate = await QualityInspection.exists({
      report_number: reportNumber,
      _id: { $ne: id },
    });
    if (duplicate) throw new BadRequestError('Số phiếu kiểm nghiệm đã tồn tại');
    safeUpdate.report_number = reportNumber;
  }

  if (data.inspection_type) safeUpdate.inspection_type = data.inspection_type;
  if (typeof data.laboratory === 'string' && data.laboratory.trim()) {
    safeUpdate.laboratory = data.laboratory.trim();
  }
  if (data.result) safeUpdate.result = data.result;
  if (typeof data.summary === 'string') safeUpdate.summary = data.summary.trim();
  if (Array.isArray(data.metrics)) safeUpdate.metrics = data.metrics;
  if (data.document_url !== undefined) {
    const validatedDoc = validateDocumentUrl(data.document_url);
    if (validatedDoc) {
      safeUpdate.document_url = validatedDoc;
    } else {
      unsetUpdate.document_url = 1;
    }
  }

  const sampleDate = data.sample_date
    ? parseValidDate(data.sample_date, 'Ngày lấy mẫu')
    : current.sample_date;
  const clearingResultDate =
    'result_date' in data && (!data.result_date || String(data.result_date).trim() === '');
  const resultDate = clearingResultDate
    ? undefined
    : data.result_date
      ? parseValidDate(data.result_date, 'Ngày trả kết quả')
      : current.result_date;
  if (resultDate && resultDate < sampleDate) {
    throw new BadRequestError('Ngày trả kết quả không được trước ngày lấy mẫu');
  }
  if (data.sample_date) safeUpdate.sample_date = sampleDate;
  if (clearingResultDate) {
    unsetUpdate.result_date = 1;
  } else if (data.result_date) {
    safeUpdate.result_date = resultDate;
  }

  const updateDoc: Record<string, unknown> = { $set: safeUpdate };
  if (Object.keys(unsetUpdate).length > 0) {
    updateDoc.$unset = unsetUpdate;
  }

  await QualityInspection.findByIdAndUpdate(id, updateDoc, {
    runValidators: true,
  });
  return getById(id, 'admin');
};

export const remove = async (id: string) => {
  const inspection = await QualityInspection.findByIdAndDelete(id);
  if (!inspection) throw new NotFoundError(`Không tìm thấy phiếu ${id}`);
  return inspection;
};
