import Product from '../models/Product';
import InventoryTransaction from '../models/InventoryTransaction';
import SupplyChainOrganization from '../models/SupplyChainOrganization';
import SupplyChainRecord, {
  SupplyChainOperation,
  SupplyChainStatus,
} from '../models/SupplyChainRecord';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors';

const isPublicRole = (role?: string) => !role || role === 'consumer';

const buildVisibleProductQuery = (role?: string): Record<string, unknown> => ({
  isDeleted: { $ne: true },
  ...(isPublicRole(role) ? { status: { $ne: 'draft' } } : {}),
});

const populateRecord = (query: any) => query
  .populate('product', 'batch_code name category origin status')
  .populate('related_products', 'batch_code name category origin status')
  .populate('from_organization', 'name type address')
  .populate('to_organization', 'name type address')
  .populate('created_by', 'first_name last_name');

export const getOrganizations = async () =>
  SupplyChainOrganization.find({}).populate('created_by', 'first_name last_name').sort({ name: 1 });

const pickOrganizationFields = (data: any) => {
  const allowed: Record<string, unknown> = {};
  if (typeof data.name === 'string') allowed.name = data.name.trim();
  if (typeof data.type === 'string') allowed.type = data.type;
  if (typeof data.address === 'string') allowed.address = data.address.trim();
  if (typeof data.phone === 'string') allowed.phone = data.phone.trim();
  if (typeof data.email === 'string') allowed.email = data.email.trim();
  if ('tax_code' in data) {
    allowed.tax_code = typeof data.tax_code === 'string' && data.tax_code.trim() ? data.tax_code.trim() : undefined;
  }
  const contactName =
    typeof data.contact_name === 'string'
      ? data.contact_name
      : typeof data.contact_person === 'string'
        ? data.contact_person
        : undefined;
  if (contactName !== undefined) allowed.contact_name = contactName.trim();
  if (typeof data.active === 'boolean') {
    allowed.active = data.active;
  } else if (typeof data.is_active === 'boolean') {
    allowed.active = data.is_active;
  }
  return allowed;
};

const pickRecordFields = (data: any, includeProduct: boolean) => {
  const allowed: Record<string, unknown> = {};
  if (includeProduct && typeof data.product === 'string') allowed.product = data.product;
  if (Array.isArray(data.related_products)) allowed.related_products = data.related_products;
  if (typeof data.operation_type === 'string') allowed.operation_type = data.operation_type;
  if (typeof data.title === 'string') allowed.title = data.title.trim();
  if (typeof data.description === 'string') allowed.description = data.description.trim();
  if (typeof data.from_organization === 'string' && data.from_organization.trim()) {
    allowed.from_organization = data.from_organization.trim();
  }
  if (typeof data.to_organization === 'string' && data.to_organization.trim()) {
    allowed.to_organization = data.to_organization.trim();
  }
  if (typeof data.status === 'string') allowed.status = data.status;
  if (data.quantity !== undefined && data.quantity !== null && data.quantity !== '') {
    if (typeof data.quantity === 'boolean') throw new BadRequestError('Số lượng không hợp lệ');
    const qty = Number(data.quantity);
    if (!Number.isFinite(qty) || qty < 0) throw new BadRequestError('Số lượng không hợp lệ');
    allowed.quantity = qty;
  }
  if (typeof data.unit === 'string') allowed.unit = data.unit.trim();
  if (data.occurred_at) {
    const parsed = new Date(data.occurred_at);
    if (Number.isNaN(parsed.getTime())) throw new BadRequestError('Thời điểm ghi nhận không hợp lệ');
    allowed.occurred_at = parsed;
  }
  if (typeof data.location === 'string') allowed.location = data.location.trim();
  if (data.temperature !== undefined && data.temperature !== null && data.temperature !== '') {
    if (typeof data.temperature === 'boolean') throw new BadRequestError('Nhiệt độ không hợp lệ');
    const temp = Number(data.temperature);
    if (!Number.isFinite(temp)) throw new BadRequestError('Nhiệt độ không hợp lệ');
    allowed.temperature = temp;
  }
  if (data.humidity !== undefined && data.humidity !== null && data.humidity !== '') {
    if (typeof data.humidity === 'boolean') throw new BadRequestError('Độ ẩm không hợp lệ');
    const hum = Number(data.humidity);
    if (!Number.isFinite(hum) || hum < 0 || hum > 100) {
      throw new BadRequestError('Độ ẩm phải nằm trong khoảng 0 đến 100%');
    }
    allowed.humidity = hum;
  }
  if (typeof data.vehicle === 'string') allowed.vehicle = data.vehicle.trim();
  if (typeof data.driver === 'string') allowed.driver = data.driver.trim();
  if (typeof data.recall_reason === 'string') allowed.recall_reason = data.recall_reason.trim();
  if (data.metadata && typeof data.metadata === 'object') allowed.metadata = data.metadata;
  return allowed;
};

export const createOrganization = async (data: any, userId: string) => {
  if (!data.name?.trim() || !data.type || !data.address?.trim()) {
    throw new BadRequestError('Vui lòng nhập tên, loại và địa chỉ tổ chức');
  }
  const safeData = pickOrganizationFields(data);
  return SupplyChainOrganization.create({
    ...safeData,
    created_by: userId,
  });
};

export const updateOrganization = async (id: string, data: any) => {
  const safeData = pickOrganizationFields(data);
  const setPayload: Record<string, unknown> = {};
  const unsetPayload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(safeData)) {
    if (value === undefined) unsetPayload[key] = 1;
    else setPayload[key] = value;
  }
  const updateDoc: Record<string, unknown> = { $set: setPayload };
  if (Object.keys(unsetPayload).length > 0) updateDoc.$unset = unsetPayload;
  const organization = await SupplyChainOrganization.findByIdAndUpdate(id, updateDoc, {
    new: true,
    runValidators: true,
  });
  if (!organization) throw new NotFoundError(`Không tìm thấy tổ chức ${id}`);
  return organization;
};

export const deleteOrganization = async (id: string) => {
  const used = await SupplyChainRecord.exists({
    $or: [{ from_organization: id }, { to_organization: id }],
  });
  if (used) throw new BadRequestError('Không thể xóa tổ chức đã có lịch sử giao dịch');
  const organization = await SupplyChainOrganization.findByIdAndDelete(id);
  if (!organization) throw new NotFoundError(`Không tìm thấy tổ chức ${id}`);
};

export const getRecords = async (filters: any = {}, role?: string) => {
  const conditions: Record<string, unknown>[] = [];
  if (typeof filters.operation_type === 'string' && filters.operation_type.trim()) {
    conditions.push({ operation_type: filters.operation_type.trim() });
  }
  if (typeof filters.status === 'string' && filters.status.trim()) {
    conditions.push({ status: filters.status.trim() });
  }
  if (isPublicRole(role)) {
    const publicProductIds = await Product.find(buildVisibleProductQuery(role)).distinct('_id');
    conditions.push({ product: { $in: publicProductIds } });
  }
  if (typeof filters.product === 'string' && filters.product.trim()) {
    const productFilter = filters.product.trim();
    if (isPublicRole(role)) {
      const visible = await Product.exists({
        _id: productFilter,
        ...buildVisibleProductQuery(role),
      });
      if (!visible) return [];
    }
    conditions.push({
      $or: [{ product: productFilter }, { related_products: productFilter }],
    });
  }
  const query =
    conditions.length === 0
      ? {}
      : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };
  return populateRecord(SupplyChainRecord.find(query)).sort({ occurred_at: -1 });
};

export const getRecordsByProduct = async (productId: string, role?: string) => {
  if (!(await Product.exists({ _id: productId, ...buildVisibleProductQuery(role) }))) {
    throw new NotFoundError(`Không tìm thấy lô ${productId}`);
  }
  return populateRecord(SupplyChainRecord.find({
    $or: [{ product: productId }, { related_products: productId }],
  })).sort({ occurred_at: 1 });
};

export const getProductLineage = async (productId: string, role?: string) => {
  const visibleFilter = buildVisibleProductQuery(role);
  const product = await Product.findOne({ _id: productId, ...visibleFilter })
    .populate('parent_product', 'batch_code name category origin status current_quantity unit')
    .populate('source_products', 'batch_code name category origin status current_quantity unit')
    .populate('created_by', 'first_name last_name');

  if (!product) {
    throw new NotFoundError(`Không tìm thấy lô ${productId}`);
  }

  const [derivedProducts, transactions, records] = await Promise.all([
    Product.find({
      ...visibleFilter,
      $or: [{ parent_product: productId }, { source_products: productId }],
    })
      .select('batch_code name category origin status current_quantity unit parent_product source_products createdAt')
      .sort({ createdAt: 1 })
      .lean(),
    InventoryTransaction.find({ product: productId })
      .populate('related_products', 'batch_code name category origin status current_quantity unit')
      .populate('created_by', 'first_name last_name')
      .sort({ occurred_at: 1, createdAt: 1 })
      .lean(),
    populateRecord(
      SupplyChainRecord.find({
        $or: [{ product: productId }, { related_products: productId }],
      })
    )
      .sort({ occurred_at: 1 })
      .lean(),
  ]);

  return {
    product,
    parent: product.parent_product || null,
    sources: product.source_products || [],
    derivedProducts,
    transactions,
    records,
  };
};

const assertProductAccess = async (productId: string, userId: string, role: string) => {
  const product = await Product.findOne({ _id: productId, isDeleted: { $ne: true } }).select('created_by');
  if (!product) throw new NotFoundError(`Không tìm thấy lô ${productId}`);
  if (role === 'farmer' && product.created_by.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được thao tác trên lô do mình quản lý');
  }
};

const validateOperation = (data: any) => {
  if (['SPLIT', 'MERGE', 'RECALL'].includes(data.operation_type)) {
    throw new BadRequestError(
      'Vui lòng dùng chức năng tách/gộp/thu hồi lô chuyên dụng để hệ thống tự cân bằng tồn kho và liên kết lô'
    );
  }
  if (data.operation_type === 'TRANSFER' && (!data.from_organization || !data.to_organization)) {
    throw new BadRequestError('Bàn giao cần đơn vị giao và đơn vị nhận');
  }
};

const validateOrganizations = async (fromId?: string, toId?: string) => {
  if (fromId && toId && fromId === toId) {
    throw new BadRequestError('Đơn vị giao và đơn vị nhận không được trùng nhau');
  }
  if (fromId) {
    const exists = await SupplyChainOrganization.exists({ _id: fromId });
    if (!exists) throw new NotFoundError(`Không tìm thấy đơn vị giao ${fromId}`);
  }
  if (toId) {
    const exists = await SupplyChainOrganization.exists({ _id: toId });
    if (!exists) throw new NotFoundError(`Không tìm thấy đơn vị nhận ${toId}`);
  }
};

export const createRecord = async (data: {
  product: string;
  related_products?: string[];
  operation_type: SupplyChainOperation;
  title: string;
  description?: string;
  from_organization?: string;
  to_organization?: string;
  status?: SupplyChainStatus;
  quantity?: number;
  unit?: string;
  occurred_at?: string | Date;
  location?: string;
  temperature?: number;
  humidity?: number;
  vehicle?: string;
  driver?: string;
  recall_reason?: string;
  metadata?: Record<string, unknown>;
}, userId: string, role: string) => {
  if (!data.product || !data.operation_type || !data.title?.trim()) {
    throw new BadRequestError('Vui lòng nhập lô, loại nghiệp vụ và tiêu đề');
  }
  await assertProductAccess(data.product, userId, role);
  const safeData = pickRecordFields(data, true);
  if (Array.isArray(safeData.related_products) && safeData.related_products.length) {
    const uniqueRelated = Array.from(new Set(safeData.related_products as string[])).filter(
      (id) => id !== data.product
    );
    const relatedQuery: Record<string, unknown> = {
      _id: { $in: uniqueRelated },
      isDeleted: { $ne: true },
    };
    if (role === 'farmer') relatedQuery.created_by = userId;
    const count = await Product.countDocuments(relatedQuery);
    if (count !== uniqueRelated.length) {
      throw new BadRequestError('Có lô liên quan không tồn tại hoặc không thuộc quyền quản lý');
    }
    safeData.related_products = uniqueRelated;
  }
  validateOperation(safeData);
  await validateOrganizations(
    safeData.from_organization as string | undefined,
    safeData.to_organization as string | undefined
  );
  const record = await SupplyChainRecord.create({ ...safeData, created_by: userId });
  return populateRecord(SupplyChainRecord.findById(record._id));
};

export const updateRecord = async (id: string, data: any, userId: string, role: string) => {
  const current = await SupplyChainRecord.findById(id);
  if (!current) throw new NotFoundError(`Không tìm thấy hồ sơ ${id}`);
  if (['SPLIT', 'MERGE', 'RECALL'].includes(current.operation_type)) {
    throw new BadRequestError(
      'Hồ sơ tách/gộp/thu hồi được sinh tự động từ tồn kho và không thể sửa trực tiếp'
    );
  }
  await assertProductAccess(current.product.toString(), userId, role);
  const safeData = pickRecordFields(data, false);
  if ('title' in data && !safeData.title) {
    throw new BadRequestError('Vui lòng nhập tiêu đề hồ sơ chuỗi cung ứng');
  }
  const unsetPayload: Record<string, unknown> = {};
  if ('from_organization' in data && (!data.from_organization || !String(data.from_organization).trim())) {
    unsetPayload.from_organization = 1;
  }
  if ('to_organization' in data && (!data.to_organization || !String(data.to_organization).trim())) {
    unsetPayload.to_organization = 1;
  }
  if ('quantity' in data && (data.quantity === '' || data.quantity === null)) {
    unsetPayload.quantity = 1;
  }
  if ('temperature' in data && (data.temperature === '' || data.temperature === null)) {
    unsetPayload.temperature = 1;
  }
  if ('humidity' in data && (data.humidity === '' || data.humidity === null)) {
    unsetPayload.humidity = 1;
  }
  if (Array.isArray(safeData.related_products) && safeData.related_products.length) {
    const uniqueRelated = Array.from(new Set(safeData.related_products as string[])).filter(
      (relId) => relId !== current.product.toString()
    );
    const relatedQuery: Record<string, unknown> = {
      _id: { $in: uniqueRelated },
      isDeleted: { $ne: true },
    };
    if (role === 'farmer') relatedQuery.created_by = userId;
    const count = await Product.countDocuments(relatedQuery);
    if (count !== uniqueRelated.length) {
      throw new BadRequestError('Có lô liên quan không tồn tại hoặc không thuộc quyền quản lý');
    }
    safeData.related_products = uniqueRelated;
  }
  const merged: Record<string, any> = { ...current.toObject(), ...safeData };
  if (unsetPayload.from_organization) delete merged.from_organization;
  if (unsetPayload.to_organization) delete merged.to_organization;
  validateOperation(merged);
  await validateOrganizations(
    merged.from_organization ? merged.from_organization.toString() : undefined,
    merged.to_organization ? merged.to_organization.toString() : undefined
  );
  const updateDoc: Record<string, unknown> = { $set: safeData };
  if (Object.keys(unsetPayload).length > 0) updateDoc.$unset = unsetPayload;
  await SupplyChainRecord.findByIdAndUpdate(id, updateDoc, { runValidators: true });
  return populateRecord(SupplyChainRecord.findById(id));
};

export const deleteRecord = async (id: string) => {
  const current = await SupplyChainRecord.findById(id);
  if (!current) throw new NotFoundError(`Không tìm thấy hồ sơ ${id}`);
  if (['SPLIT', 'MERGE', 'RECALL'].includes(current.operation_type)) {
    throw new BadRequestError(
      'Không thể xóa hồ sơ tách/gộp/thu hồi được tạo tự động từ hệ thống tồn kho'
    );
  }
  await SupplyChainRecord.findByIdAndDelete(id);
};
