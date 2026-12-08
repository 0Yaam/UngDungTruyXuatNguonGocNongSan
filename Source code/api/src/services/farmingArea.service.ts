import FarmingArea from '../models/FarmingArea';
import Product from '../models/Product';
import Camera from '../models/Camera';
import Certification from '../models/Certification';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors';
import { sanitizeMediaItems } from '../utils/urlValidation';
import { syncExpiredCertificationStatuses } from './certification.service';

const parseRequiredCoord = (value: unknown, label: string, min: number, max: number) => {
  if (
    value === undefined ||
    value === null ||
    value === '' ||
    typeof value === 'boolean' ||
    (typeof value === 'string' && !value.trim())
  ) {
    throw new BadRequestError(`${label} phải là số nằm trong khoảng ${min} đến ${max}`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new BadRequestError(`${label} phải nằm trong khoảng ${min} đến ${max}`);
  }
  return parsed;
};

const validateFarmingAreaInput = (data: {
  coordinates?: { lat?: unknown; lng?: unknown };
  area_size?: unknown;
  status?: unknown;
}) => {
  if (data.coordinates !== undefined && data.coordinates !== null) {
    if (typeof data.coordinates !== 'object' || Array.isArray(data.coordinates)) {
      throw new BadRequestError('Tọa độ vùng trồng không hợp lệ');
    }
    parseRequiredCoord(data.coordinates.lat, 'Vĩ độ (lat)', -90, 90);
    parseRequiredCoord(data.coordinates.lng, 'Kinh độ (lng)', -180, 180);
  }
  if (data.area_size !== undefined && data.area_size !== null && data.area_size !== '') {
    if (typeof data.area_size === 'boolean') {
      throw new BadRequestError('Diện tích phải là số lớn hơn 0');
    }
    const areaSize = Number(data.area_size);
    if (!Number.isFinite(areaSize) || areaSize <= 0) {
      throw new BadRequestError('Diện tích phải là số lớn hơn 0');
    }
  }
  if (data.status !== undefined && data.status !== 'active' && data.status !== 'inactive') {
    throw new BadRequestError('Trạng thái vùng trồng không hợp lệ');
  }
};

const pickFarmingAreaFields = (data: Record<string, any>) => {
  const allowed: Record<string, unknown> = {};
  if (typeof data.name === 'string') allowed.name = data.name.trim();
  if (typeof data.address === 'string') allowed.address = data.address.trim();
  if (typeof data.description === 'string') allowed.description = data.description.trim();
  if (data.coordinates && typeof data.coordinates === 'object') {
    allowed.coordinates = {
      lat: Number(data.coordinates.lat),
      lng: Number(data.coordinates.lng),
    };
  }
  if (data.area_size !== undefined && data.area_size !== null && data.area_size !== '') {
    allowed.area_size = Number(data.area_size);
  }
  if (Array.isArray(data.images)) {
    allowed.images = sanitizeMediaItems(data.images, 'Đường dẫn ảnh vùng trồng không hợp lệ');
  }
  if (data.status === 'active' || data.status === 'inactive') {
    allowed.status = data.status;
  }
  return allowed;
};

export const getAllFarmingAreas = async () => {
  await syncExpiredCertificationStatuses();
  return FarmingArea.find({})
    .populate('owner', 'first_name last_name')
    .populate({
      path: 'certifications',
      select: 'name type certificate_number status expiry_date issuing_authority document_url'
    });
};

export const getFarmingAreaById = async (id: string) => {
  await syncExpiredCertificationStatuses();
  const farmingArea = await FarmingArea.findById(id)
    .populate('owner', 'first_name last_name')
    .populate({
      path: 'certifications',
      select: 'name type certificate_number status expiry_date issuing_authority scope document_url'
    });

  if (!farmingArea) {
    throw new NotFoundError(`Không tìm thấy vùng canh tác ${id}`);
  }

  return farmingArea;
};

export const getFarmingAreasByOwner = async (userId: string) => {
  await syncExpiredCertificationStatuses();
  return FarmingArea.find({ owner: userId })
    .populate('owner', 'first_name last_name')
    .populate({
      path: 'certifications',
      select: 'name type certificate_number status expiry_date document_url'
    });
};

export const createFarmingArea = async (
  data: {
    name: string;
    address: string;
    coordinates?: { lat: number; lng: number };
    area_size?: number;
    description?: string;
    images?: { path: string; filename: string }[];
    status?: 'active' | 'inactive';
  },
  userId: string
) => {
  if (!data.name?.trim() || !data.address?.trim()) {
    throw new BadRequestError('Vui lòng điền đầy đủ thông tin vùng canh tác');
  }
  validateFarmingAreaInput(data);
  const safeData = pickFarmingAreaFields(data);

  const farmingArea = await FarmingArea.create({ ...safeData, owner: userId });
  return farmingArea.populate('owner', 'first_name last_name');
};

export const updateFarmingArea = async (
  id: string,
  data: Partial<{
    name: string;
    address: string;
    coordinates: { lat: number; lng: number };
    area_size: number;
    description: string;
    images: { path: string; filename: string }[];
    certifications: string[];
    status: 'active' | 'inactive';
  }>,
  userId: string,
  userRole: string
) => {
  const current = await FarmingArea.findById(id);
  if (!current) {
    throw new NotFoundError(`Không tìm thấy vùng canh tác ${id}`);
  }
  if (userRole === 'farmer' && current.owner.toString() !== userId) {
    throw new UnauthorizedError('Bạn chỉ được chỉnh sửa vùng trồng của mình');
  }

  validateFarmingAreaInput(data);
  const safeData = pickFarmingAreaFields(data);
  if ('name' in data && !safeData.name) {
    throw new BadRequestError('Vui lòng nhập tên vùng canh tác');
  }
  if ('address' in data && !safeData.address) {
    throw new BadRequestError('Vui lòng nhập địa chỉ vùng canh tác');
  }

  const farmingArea = await FarmingArea.findByIdAndUpdate(id, safeData, {
    new: true,
    runValidators: true,
  })
    .populate('owner', 'first_name last_name')
    .populate({
      path: 'certifications',
      select: 'name type certificate_number status expiry_date issuing_authority document_url',
    });

  if (!farmingArea) {
    throw new NotFoundError(`Không tìm thấy vùng canh tác ${id}`);
  }

  return farmingArea;
};

export const deleteFarmingArea = async (id: string) => {
  const [productCount, cameraCount, certificationCount] = await Promise.all([
    Product.countDocuments({ farming_area: id }),
    Camera.countDocuments({ farming_area: id }),
    Certification.countDocuments({ farming_area: id }),
  ]);

  if (productCount > 0 || cameraCount > 0 || certificationCount > 0) {
    throw new BadRequestError(
      'Không thể xóa vùng trồng đang được gắn với lô nông sản, chứng nhận hoặc camera giám sát'
    );
  }

  const farmingArea = await FarmingArea.findByIdAndDelete(id);

  if (!farmingArea) {
    throw new NotFoundError(`Không tìm thấy vùng canh tác ${id}`);
  }

  return farmingArea;
};
