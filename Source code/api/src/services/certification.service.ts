import Certification from '../models/Certification';
import FarmingArea from '../models/FarmingArea';
import { BadRequestError, NotFoundError } from '../utils/errors';
import { validateSafeDocumentUrl } from '../utils/urlValidation';

export const syncExpiredCertificationStatuses = async () => {
  await Certification.updateMany(
    { status: 'valid', expiry_date: { $lt: new Date() } },
    { $set: { status: 'expired' } }
  );
};

const syncExpiredStatuses = syncExpiredCertificationStatuses;

const parseValidDate = (value: Date | string, label: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError(`${label} không hợp lệ`);
  }
  return parsed;
};

const validateDocumentUrl = (url?: string): string | undefined =>
  validateSafeDocumentUrl(url, 'Đường dẫn tài liệu chứng nhận không hợp lệ');

export const getAllCertifications = async () => {
  await syncExpiredStatuses();
  return Certification.find({})
    .populate('holder', 'first_name last_name')
    .populate('farming_area', 'name address')
    .populate('products', 'name category')
    .sort({ expiry_date: 1 });
};

export const getCertificationById = async (certificationId: string) => {
  await syncExpiredStatuses();
  const certification = await Certification.findById(certificationId)
    .populate('holder', 'first_name last_name')
    .populate('farming_area', 'name address')
    .populate('products', 'name category');

  if (!certification) {
    throw new NotFoundError(`Không tìm thấy chứng nhận ${certificationId}`);
  }

  return certification;
};

export const getCertificationsByHolder = async (userId: string) => {
  await syncExpiredStatuses();
  return Certification.find({ holder: userId })
    .populate('holder', 'first_name last_name')
    .populate('farming_area', 'name address')
    .populate('products', 'name category');
};

export const getCertificationsByFarmingArea = async (areaId: string) => {
  await syncExpiredStatuses();
  return Certification.find({ farming_area: areaId })
    .populate('holder', 'first_name last_name')
    .populate('farming_area', 'name address')
    .populate('products', 'name category');
};

export const createCertification = async (
  data: {
    name: string;
    type: 'VietGAP' | 'GlobalGAP' | 'Organic' | 'HACCP' | 'ISO22000' | 'Other';
    issuing_authority: string;
    certificate_number: string;
    issue_date: Date | string;
    expiry_date: Date | string;
    scope?: string;
    document_url?: string;
    farming_area?: string;
    products?: string[];
  },
  userId: string
) => {
  if (
    !data.name?.trim() ||
    !data.type ||
    !data.issuing_authority?.trim() ||
    !data.certificate_number?.trim() ||
    !data.issue_date ||
    !data.expiry_date
  ) {
    throw new BadRequestError('Vui lòng điền đầy đủ thông tin chứng nhận');
  }

  const certNumber = data.certificate_number.trim();
  const existingCert = await Certification.findOne({ certificate_number: certNumber });
  if (existingCert) {
    throw new BadRequestError('Số chứng nhận đã tồn tại trong hệ thống');
  }

  const issueDate = parseValidDate(data.issue_date, 'Ngày cấp');
  const expiryDate = parseValidDate(data.expiry_date, 'Ngày hết hạn');
  if (expiryDate <= issueDate) {
    throw new BadRequestError('Ngày hết hạn phải sau ngày cấp');
  }

  let holderId = userId;
  const farmingAreaId = data.farming_area?.trim() || undefined;
  if (farmingAreaId) {
    const area = await FarmingArea.findById(farmingAreaId).select('owner');
    if (!area) {
      throw new NotFoundError(`Không tìm thấy vùng canh tác ${farmingAreaId}`);
    }
    if (area.owner) {
      holderId = area.owner.toString();
    }
  }

  const status = expiryDate < new Date() ? 'expired' : 'valid';

  const certification = await Certification.create({
    name: data.name.trim(),
    type: data.type,
    issuing_authority: data.issuing_authority.trim(),
    certificate_number: certNumber,
    issue_date: issueDate,
    expiry_date: expiryDate,
    scope: data.scope?.trim(),
    document_url: validateDocumentUrl(data.document_url),
    farming_area: farmingAreaId,
    products: Array.isArray(data.products) ? data.products : [],
    holder: holderId,
    status,
  });

  if (farmingAreaId) {
    await FarmingArea.findByIdAndUpdate(
      farmingAreaId,
      { $addToSet: { certifications: certification._id } }
    );
  }

  return getCertificationById(certification._id.toString());
};

export const updateCertification = async (
  certificationId: string,
  data: Partial<{
    name: string;
    type: 'VietGAP' | 'GlobalGAP' | 'Organic' | 'HACCP' | 'ISO22000' | 'Other';
    issuing_authority: string;
    certificate_number: string;
    issue_date: Date | string;
    expiry_date: Date | string;
    scope: string;
    document_url: string;
    status: 'valid' | 'expired' | 'revoked';
    farming_area: string | null;
    products: string[];
  }>
) => {
  const oldCert = await Certification.findById(certificationId);
  if (!oldCert) {
    throw new NotFoundError(`Không tìm thấy chứng nhận ${certificationId}`);
  }

  const updatePayload: Record<string, unknown> = {};
  const unsetPayload: Record<string, unknown> = {};

  if ('name' in data) {
    const trimmedName = typeof data.name === 'string' ? data.name.trim() : '';
    if (!trimmedName) throw new BadRequestError('Vui lòng nhập tên chứng nhận');
    updatePayload.name = trimmedName;
  }
  if (data.type) updatePayload.type = data.type;
  if ('issuing_authority' in data) {
    const trimmedAuthority =
      typeof data.issuing_authority === 'string' ? data.issuing_authority.trim() : '';
    if (!trimmedAuthority) throw new BadRequestError('Vui lòng nhập tổ chức cấp chứng nhận');
    updatePayload.issuing_authority = trimmedAuthority;
  }
  if ('certificate_number' in data) {
    const certNumber =
      typeof data.certificate_number === 'string' ? data.certificate_number.trim() : '';
    if (!certNumber) throw new BadRequestError('Vui lòng nhập số chứng nhận');
    const existingCert = await Certification.findOne({
      certificate_number: certNumber,
      _id: { $ne: certificationId },
    });
    if (existingCert) {
      throw new BadRequestError('Số chứng nhận đã tồn tại trong hệ thống');
    }
    updatePayload.certificate_number = certNumber;
  }

  const effectiveIssueDate = data.issue_date
    ? parseValidDate(data.issue_date, 'Ngày cấp')
    : oldCert.issue_date;
  const effectiveExpiryDate = data.expiry_date
    ? parseValidDate(data.expiry_date, 'Ngày hết hạn')
    : oldCert.expiry_date;

  if (effectiveExpiryDate <= effectiveIssueDate) {
    throw new BadRequestError('Ngày hết hạn phải sau ngày cấp');
  }
  if (data.issue_date) updatePayload.issue_date = effectiveIssueDate;
  if (data.expiry_date) updatePayload.expiry_date = effectiveExpiryDate;

  if (typeof data.scope === 'string') updatePayload.scope = data.scope.trim();
  if (data.document_url !== undefined) {
    const validated = validateDocumentUrl(data.document_url);
    if (validated) {
      updatePayload.document_url = validated;
    } else {
      unsetPayload.document_url = 1;
    }
  }
  if (Array.isArray(data.products)) updatePayload.products = data.products;

  if (data.status !== undefined && !['valid', 'expired', 'revoked'].includes(data.status)) {
    throw new BadRequestError('Trạng thái chứng nhận không hợp lệ');
  }
  if (data.status === 'revoked') {
    updatePayload.status = 'revoked';
  } else if (
    data.status === 'valid' ||
    data.status === 'expired' ||
    (data.expiry_date && oldCert.status !== 'revoked')
  ) {
    updatePayload.status = effectiveExpiryDate < new Date() ? 'expired' : 'valid';
  }

  const hasAreaUpdate = 'farming_area' in data;
  const newAreaId = typeof data.farming_area === 'string' ? data.farming_area.trim() : '';
  if (hasAreaUpdate) {
    if (newAreaId) {
      const area = await FarmingArea.findById(newAreaId).select('owner');
      if (!area) {
        throw new NotFoundError(`Không tìm thấy vùng canh tác ${newAreaId}`);
      }
      updatePayload.farming_area = newAreaId;
      if (area.owner) updatePayload.holder = area.owner;
    } else {
      unsetPayload.farming_area = 1;
    }
  }

  const updateDoc: Record<string, unknown> = { $set: updatePayload };
  if (Object.keys(unsetPayload).length > 0) {
    updateDoc.$unset = unsetPayload;
  }

  await Certification.findByIdAndUpdate(certificationId, updateDoc, {
    new: true,
    runValidators: true,
  });

  if (hasAreaUpdate) {
    const oldAreaId = oldCert.farming_area?.toString();
    if (oldAreaId && oldAreaId !== newAreaId) {
      await FarmingArea.findByIdAndUpdate(
        oldAreaId,
        { $pull: { certifications: certificationId } }
      );
    }
    if (newAreaId && newAreaId !== oldAreaId) {
      await FarmingArea.findByIdAndUpdate(
        newAreaId,
        { $addToSet: { certifications: certificationId } }
      );
    }
  }

  return getCertificationById(certificationId);
};

export const deleteCertification = async (certificationId: string) => {
  const certification = await Certification.findById(certificationId);

  if (!certification) {
    throw new NotFoundError(`Không tìm thấy chứng nhận ${certificationId}`);
  }

  if (certification.farming_area) {
    await FarmingArea.findByIdAndUpdate(
      certification.farming_area,
      { $pull: { certifications: certificationId } }
    );
  }

  await Certification.findByIdAndDelete(certificationId);

  return certification;
};

export const checkExpiredCertifications = async () => {
  const now = new Date();

  const result = await Certification.updateMany(
    {
      status: 'valid',
      expiry_date: { $lt: now },
    },
    {
      status: 'expired',
    }
  );

  return {
    updatedCount: result.modifiedCount,
    message: `Đã cập nhật ${result.modifiedCount} chứng nhận hết hạn`,
  };
};
