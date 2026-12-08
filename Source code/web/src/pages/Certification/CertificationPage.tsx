import React, { useEffect, useMemo, useState } from 'react';
import { certificationApi, Certification, CreateCertificationData } from '../../core/api/certification.api';
import { farmingAreaApi, FarmingArea } from '../../core/api/farmingArea.api';
import { useAuth } from '../../core/hooks/useAuth';
import useModalA11y from '../../components/ui/useModalA11y';
import { colors, spacing, borderRadius, shadows, typography } from '../../core/theme';

const certTypes: Certification['type'][] = ['VietGAP', 'GlobalGAP', 'Organic', 'HACCP', 'ISO22000', 'Other'];
const certTypeLabels: Record<Certification['type'], string> = {
  VietGAP: 'VietGAP',
  GlobalGAP: 'GlobalGAP',
  Organic: 'Hữu cơ (Organic)',
  HACCP: 'HACCP',
  ISO22000: 'ISO 22000',
  Other: 'Khác',
};
const statusColors: Record<string, { bg: string; text: string }> = { 
  valid: { bg: colors.primary[100], text: colors.primary[700] }, 
  expired: { bg: '#fef2f2', text: '#b91c1c' }, 
  revoked: { bg: '#fef3c7', text: '#92400e' } 
};

const safeDocumentUrl = (url?: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed || /[\s\u0000-\u001F\u007F\\]/.test(trimmed)) return '';
  if (trimmed.startsWith('/uploads/')) {
    try {
      const decoded = decodeURIComponent(trimmed);
      if (trimmed.includes('..') || decoded.includes('..') || decoded.includes('\\') || trimmed.length <= '/uploads/'.length) {
        return '';
      }
      return trimmed;
    } catch {
      return '';
    }
  }
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname ? parsed.href : '';
  } catch {
    return '';
  }
};

const getEffectiveCertStatus = (cert: Certification): Certification['status'] => {
  if (cert.status === 'revoked') return 'revoked';
  if (cert.expiry_date && new Date(cert.expiry_date).getTime() < Date.now()) {
    return 'expired';
  }
  return cert.status || 'valid';
};

const fieldStyle: React.CSSProperties = {
  padding: `${spacing[3]} ${spacing[4]}`,
  borderRadius: borderRadius.lg,
  border: `1px solid ${colors.neutral[300]}`,
  fontSize: typography.sizes.base,
  width: '100%',
  boxSizing: 'border-box',
};

const CertificationPage: React.FC = () => {
  const { user } = useAuth();
  const canManage = user?.role === 'admin' || user?.role === 'manager';
  const [certs, setCerts] = useState<Certification[]>([]);
  const [farmingAreas, setFarmingAreas] = useState<FarmingArea[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteCert, setConfirmDeleteCert] = useState<Certification | null>(null);
  useModalA11y(Boolean(confirmDeleteCert), () => !deletingId && setConfirmDeleteCert(null), '.cert-confirm-modal');
  const [formData, setFormData] = useState<
    CreateCertificationData & { farming_area?: string; status?: Certification['status'] }
  >({
    name: '', type: 'VietGAP', issuing_authority: '', certificate_number: '', 
    issue_date: '', expiry_date: '', scope: '', document_url: '', farming_area: '', status: 'valid'
  });
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const fetchData = async () => {
    try { 
      setLoading(true); 
      setLoadError('');
      setError('');
      const [certRes, areaRes] = await Promise.all([
        certificationApi.getAll(),
        farmingAreaApi.getAll()
      ]);
      setCerts(certRes.data.certifications || []); 
      setFarmingAreas(areaRes.data.farmingAreas || []);
    }
    catch { setLoadError('Không tải được danh sách chứng nhận. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { void fetchData(); }, []);

  const resetForm = () => { 
    setFormData({ 
      name: '', type: 'VietGAP', issuing_authority: '', certificate_number: '', 
      issue_date: '', expiry_date: '', scope: '', document_url: '', farming_area: '', status: 'valid' 
    }); 
    setEditingId(null); 
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !formData.name.trim() ||
      !formData.certificate_number.trim() ||
      !formData.issuing_authority.trim() ||
      !formData.issue_date ||
      !formData.expiry_date
    ) { 
      setError('Vui lòng nhập đầy đủ tên, cơ quan cấp, số chứng nhận, ngày cấp và ngày hết hạn.'); 
      return; 
    }
    if (new Date(formData.expiry_date) <= new Date(formData.issue_date)) {
      setError('Ngày hết hạn phải sau ngày cấp.');
      return;
    }
    setSubmitting(true); setError('');
    try {
      const submitData: any = { ...formData };
      if (!editingId) {
        delete submitData.status;
        if (!submitData.farming_area) delete submitData.farming_area;
      }
      if (editingId) {
        await certificationApi.update(editingId, submitData);
        setSuccess(`Đã cập nhật chứng nhận “${formData.name.trim()}”.`);
      } else {
        await certificationApi.create(submitData);
        setSuccess(`Đã thêm chứng nhận “${formData.name.trim()}”.`);
      }
      setShowForm(false); resetForm(); await fetchData();
    } catch (err: any) { setError(err.message || 'Không thể lưu chứng nhận'); }
    finally { setSubmitting(false); }
  };

  const handleEdit = (cert: Certification) => {
    setFormData({ 
      name: cert.name, type: cert.type, issuing_authority: cert.issuing_authority, 
      certificate_number: cert.certificate_number, 
      issue_date: cert.issue_date ? cert.issue_date.split('T')[0] : '', 
      expiry_date: cert.expiry_date ? cert.expiry_date.split('T')[0] : '', 
      scope: cert.scope || '', document_url: cert.document_url || '',
      farming_area: cert.farming_area?._id || '',
      status: getEffectiveCertStatus(cert),
    });
    setEditingId(cert._id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const confirmDelete = async () => {
    if (!confirmDeleteCert || deletingId) return;
    const id = confirmDeleteCert._id;
    setDeletingId(id);
    try {
      setError('');
      await certificationApi.delete(id);
      setSuccess(`Đã xóa chứng nhận “${confirmDeleteCert.name}”.`);
      setConfirmDeleteCert(null);
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể xóa chứng nhận');
      setConfirmDeleteCert(null);
    } finally {
      setDeletingId(null);
    }
  };

  const summary = useMemo(() => {
    const now = Date.now();
    const soonThreshold = now + 30 * 24 * 60 * 60 * 1000;
    let valid = 0;
    let expiringSoon = 0;
    let inactive = 0;
    for (const cert of certs) {
      const st = getEffectiveCertStatus(cert);
      if (st === 'valid') {
        valid += 1;
        if (cert.expiry_date && new Date(cert.expiry_date).getTime() <= soonThreshold) {
          expiringSoon += 1;
        }
      } else {
        inactive += 1;
      }
    }
    return { total: certs.length, valid, expiringSoon, inactive };
  }, [certs]);

  const filteredCerts = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    return certs.filter((cert) => {
      const effectiveStatus = getEffectiveCertStatus(cert);
      if (typeFilter && cert.type !== typeFilter) return false;
      if (statusFilter && effectiveStatus !== statusFilter) return false;
      if (!keyword) return true;
      const hay = `${cert.name} ${cert.certificate_number} ${cert.issuing_authority} ${cert.farming_area?.name || ''} ${cert.scope || ''}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [certs, search, typeFilter, statusFilter]);

  if (loading || loadError) return (
    <div className="feature-page certification-page" role={loadError ? 'alert' : 'status'} style={{ padding: spacing[6], textAlign: 'center' }}>
      <p>{loadError || 'Đang tải danh sách chứng nhận...'}</p>
      {loadError && <button type="button" onClick={() => void fetchData()} style={{ minHeight: 44, padding: `0 ${spacing[5]}`, border: 0, borderRadius: borderRadius.lg, background: colors.primary[700], color: 'white', cursor: 'pointer' }}>Thử lại</button>}
    </div>
  );

  return (
    <div className="feature-page certification-page">
      <div className="feature-page-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing[4], flexWrap: 'wrap', marginBottom: spacing[6] }}>
        <div>
          <span className="cert-eyebrow">TIÊU CHUẨN & CHẤT LƯỢNG</span>
          <h1 style={{ margin: '4px 0 0', fontSize: typography.sizes['2xl'], fontWeight: typography.weights.bold }}>
            Quản lý chứng nhận
          </h1>
          <p style={{ color: colors.textSecondary, margin: `${spacing[2]} 0 0`, fontSize: typography.sizes.sm }}>
            Theo dõi hiệu lực VietGAP, GlobalGAP, Hữu cơ (Organic), HACCP, ISO 22000 gắn với từng vùng trồng.
          </p>
        </div>
        {canManage && <button
          type="button"
          style={{
            background: colors.primary[700], color: 'white', border: 'none',
            borderRadius: borderRadius.lg, padding: `${spacing[3]} ${spacing[5]}`,
            fontWeight: typography.weights.semibold, cursor: 'pointer'
          }}
          onClick={() => { setShowForm(true); resetForm(); }}
        >
          + Thêm chứng nhận
        </button>}
      </div>

      <section className="cert-stats" aria-label="Tổng quan chứng nhận">
        <article><span>Tổng chứng nhận</span><strong>{summary.total}</strong></article>
        <article className="is-good"><span>Còn hiệu lực</span><strong>{summary.valid}</strong></article>
        <article className={summary.expiringSoon ? 'is-warn' : ''}><span>Sắp hết hạn (30 ngày)</span><strong>{summary.expiringSoon}</strong></article>
        <article className={summary.inactive ? 'is-danger' : ''}><span>Hết hạn / thu hồi</span><strong>{summary.inactive}</strong></article>
      </section>

      {error && (
        <div role="alert" className="cert-notice is-error">
          <span>{error}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button>
        </div>
      )}
      {success && (
        <div role="status" className="cert-notice is-success">
          <span>{success}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => setSuccess('')}>×</button>
        </div>
      )}

      {showForm && (
        <div className="feature-form-card" style={{
          background: colors.surface, border: `1px solid ${colors.neutral[200]}`, 
          borderRadius: borderRadius.xl, padding: spacing[6], marginBottom: spacing[6], boxShadow: shadows.sm 
        }}>
          <h3 style={{ marginTop: 0, fontSize: typography.sizes.lg, fontWeight: typography.weights.semibold }}>
            {editingId ? 'Cập nhật chứng nhận' : 'Thêm chứng nhận mới'}
          </h3>
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'grid', gap: spacing[4], maxWidth: 740, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Tên chứng nhận *
                </label>
                <input 
                  required
                  style={fieldStyle} 
                  placeholder="Ví dụ: Chứng nhận VietGAP rau củ" 
                  value={formData.name} 
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })} 
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Loại chứng nhận
                </label>
                <select 
                  style={{ ...fieldStyle, background: colors.surface }} 
                  value={formData.type} 
                  onChange={(e) => setFormData({ ...formData, type: e.target.value as Certification['type'] })}
                >
                  {certTypes.map((t) => <option key={t} value={t}>{certTypeLabels[t]}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Cơ quan cấp *
                </label>
                <input 
                  required
                  style={fieldStyle} 
                  placeholder="Ví dụ: Sở NN&PTNT Lâm Đồng" 
                  value={formData.issuing_authority} 
                  onChange={(e) => setFormData({ ...formData, issuing_authority: e.target.value })} 
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Số chứng nhận *
                </label>
                <input 
                  required
                  style={fieldStyle} 
                  placeholder="Ví dụ: VG-2026-001234" 
                  value={formData.certificate_number} 
                  onChange={(e) => setFormData({ ...formData, certificate_number: e.target.value })} 
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Ngày cấp *
                </label>
                <input 
                  required
                  style={fieldStyle} 
                  type="date" 
                  value={formData.issue_date} 
                  onChange={(e) => setFormData({ ...formData, issue_date: e.target.value })} 
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Ngày hết hạn *
                </label>
                <input 
                  required
                  style={fieldStyle} 
                  type="date" 
                  min={formData.issue_date || undefined}
                  value={formData.expiry_date} 
                  onChange={(e) => setFormData({ ...formData, expiry_date: e.target.value })} 
                />
              </div>
              {editingId && (
                <div>
                  <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                    Trạng thái chứng nhận
                  </label>
                  <select
                    style={{ ...fieldStyle, background: colors.surface }}
                    value={formData.status || 'valid'}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as Certification['status'] })}
                  >
                    <option value="valid">Còn hiệu lực</option>
                    <option value="expired">Hết hạn</option>
                    <option value="revoked">Đã thu hồi</option>
                  </select>
                </div>
              )}
              <div>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Liên kết tài liệu (tùy chọn)
                </label>
                <input
                  style={fieldStyle}
                  placeholder="https://..."
                  value={formData.document_url || ''}
                  onChange={(e) => setFormData({ ...formData, document_url: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Vùng trồng được chứng nhận
                </label>
                <select 
                  style={{ ...fieldStyle, background: colors.surface }} 
                  value={formData.farming_area || ''} 
                  onChange={(e) => setFormData({ ...formData, farming_area: e.target.value })}
                >
                  <option value="">-- Không gắn vùng trồng cụ thể --</option>
                  {farmingAreas.map((area) => (
                    <option key={area._id} value={area._id}>
                      {area.name} - {area.address}
                    </option>
                  ))}
                </select>
                <p style={{ margin: `${spacing[2]} 0 0`, fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                  Chứng nhận này sẽ được hiển thị công khai trên trang truy xuất của các lô thuộc vùng trồng đã chọn.
                </p>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', marginBottom: spacing[2], fontWeight: typography.weights.medium, fontSize: typography.sizes.sm }}>
                  Phạm vi chứng nhận
                </label>
                <input 
                  style={fieldStyle} 
                  placeholder="Ví dụ: Rau ăn lá, rau củ quả" 
                  value={formData.scope || ''} 
                  onChange={(e) => setFormData({ ...formData, scope: e.target.value })} 
                />
              </div>
              <div style={{ display: 'flex', gap: spacing[3], gridColumn: '1 / -1' }}>
                <button 
                  type="submit" 
                  style={{ 
                    background: colors.primary[700], color: 'white', border: 'none', 
                    borderRadius: borderRadius.lg, padding: `${spacing[3]} ${spacing[5]}`, 
                    fontWeight: typography.weights.semibold, cursor: submitting ? 'not-allowed' : 'pointer' 
                  }} 
                  disabled={submitting}
                >
                  {submitting ? 'Đang lưu...' : editingId ? 'Cập nhật' : 'Thêm chứng nhận'}
                </button>
                <button 
                  type="button" 
                  style={{ 
                    background: colors.neutral[100], color: colors.textSecondary, border: `1px solid ${colors.neutral[300]}`, 
                    borderRadius: borderRadius.lg, padding: `${spacing[3]} ${spacing[5]}`, 
                    fontWeight: typography.weights.medium, cursor: 'pointer' 
                  }} 
                  onClick={() => setShowForm(false)}
                >
                  Hủy
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <div className="cert-toolbar">
        <input
          type="search"
          aria-label="Tìm kiếm chứng nhận"
          placeholder="Tìm tên chứng nhận, số CN, vùng trồng..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Lọc loại chứng nhận" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">Tất cả tiêu chuẩn</option>
          {certTypes.map((t) => <option key={t} value={t}>{certTypeLabels[t]}</option>)}
        </select>
        <select aria-label="Lọc trạng thái chứng nhận" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          <option value="valid">Còn hiệu lực</option>
          <option value="expired">Hết hạn</option>
          <option value="revoked">Đã thu hồi</option>
        </select>
      </div>

      {filteredCerts.length === 0 ? (
        <div className="feature-table-card" style={{
          background: colors.surface, border: `1px solid ${colors.neutral[200]}`,
          borderRadius: borderRadius.xl, padding: spacing[8], textAlign: 'center'
        }}>
          <p style={{ color: colors.textSecondary, margin: 0 }}>
            {certs.length === 0 ? 'Chưa có chứng nhận nào' : 'Không tìm thấy chứng nhận phù hợp với bộ lọc.'}
          </p>
        </div>
      ) : (
        <>
          <div className="feature-table-card cert-desktop-table" style={{
            background: colors.surface, borderRadius: borderRadius.xl,
            border: `1px solid ${colors.neutral[200]}`, overflowX: 'auto'
          }}>
            <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: colors.neutral[50] }}>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Tên</th>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Loại</th>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Số CN</th>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Vùng trồng</th>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Hết hạn</th>
                  <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Trạng thái</th>
                  {canManage && <th style={{ padding: spacing[4], textAlign: 'left', fontWeight: typography.weights.semibold, fontSize: typography.sizes.sm, color: colors.textSecondary }}>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {filteredCerts.map((cert) => {
                  const effectiveStatus = getEffectiveCertStatus(cert);
                  const sColors = statusColors[effectiveStatus] || statusColors.valid;
                  return (
                    <tr key={cert._id} style={{ borderTop: `1px solid ${colors.neutral[100]}` }}>
                      <td style={{ padding: spacing[4], fontWeight: typography.weights.medium }}>
                        <div>{cert.name}</div>
                        {safeDocumentUrl(cert.document_url) && (
                          <a href={safeDocumentUrl(cert.document_url)} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 4, fontSize: 12, fontWeight: 600, color: colors.primary[700], textDecoration: 'none' }}>
                            Xem tài liệu ↗
                          </a>
                        )}
                      </td>
                      <td style={{ padding: spacing[4], whiteSpace: 'nowrap' }}>
                        <span style={{
                          background: colors.primary[50], color: colors.primary[700],
                          padding: `${spacing[1]} ${spacing[3]}`, borderRadius: borderRadius.full,
                          fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold
                        }}>
                          {certTypeLabels[cert.type] || cert.type}
                        </span>
                      </td>
                      <td style={{ padding: spacing[4], fontFamily: 'monospace', fontSize: typography.sizes.sm, color: colors.textSecondary, whiteSpace: 'nowrap' }}>
                        {cert.certificate_number}
                      </td>
                      <td style={{ padding: spacing[4], fontSize: typography.sizes.sm }}>
                        {cert.farming_area ? (
                          <span style={{ color: colors.primary[700], fontWeight: typography.weights.medium }}>{cert.farming_area.name}</span>
                        ) : (
                          <span style={{ color: colors.neutral[400] }}>—</span>
                        )}
                      </td>
                      <td style={{ padding: spacing[4], fontSize: typography.sizes.sm, color: colors.textSecondary, whiteSpace: 'nowrap' }}>
                        {cert.expiry_date ? new Date(cert.expiry_date).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td style={{ padding: spacing[4], whiteSpace: 'nowrap' }}>
                        <span style={{
                          display: 'inline-block',
                          background: sColors.bg, color: sColors.text,
                          padding: `${spacing[1]} ${spacing[3]}`, borderRadius: borderRadius.full,
                          fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold,
                          whiteSpace: 'nowrap'
                        }}>
                          {effectiveStatus === 'valid' ? 'Còn hiệu lực' : effectiveStatus === 'expired' ? 'Hết hạn' : 'Đã thu hồi'}
                        </span>
                      </td>
                      {canManage && <td style={{ padding: spacing[4], whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: spacing[2], alignItems: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleEdit(cert)}
                            style={{
                              background: '#eef7f1', color: '#0f6845', border: '1px solid #cce3d5',
                              borderRadius: borderRadius.md, padding: `${spacing[1]} ${spacing[3]}`,
                              fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold,
                              cursor: 'pointer', minHeight: 34
                            }}
                          >
                            Sửa
                          </button>
                          {user?.role === 'admin' && <button
                            type="button"
                            disabled={deletingId === cert._id}
                            onClick={() => setConfirmDeleteCert(cert)}
                            style={{
                              background: '#fff5f5', color: '#b91c1c', border: '1px solid #fecaca',
                              borderRadius: borderRadius.md, padding: `${spacing[1]} ${spacing[3]}`,
                              fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold,
                              cursor: deletingId === cert._id ? 'not-allowed' : 'pointer', minHeight: 34
                            }}
                          >
                            {deletingId === cert._id ? 'Đang xóa...' : 'Xóa'}
                          </button>}
                        </div>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="cert-mobile-cards">
            {filteredCerts.map((cert) => {
              const effectiveStatus = getEffectiveCertStatus(cert);
              const sColors = statusColors[effectiveStatus] || statusColors.valid;
              return (
                <article key={cert._id} className="cert-mobile-card">
                  <div className="cert-mobile-card__top">
                    <span className="cert-mobile-card__type">{certTypeLabels[cert.type] || cert.type}</span>
                    <span className="cert-mobile-card__status" style={{ background: sColors.bg, color: sColors.text }}>
                      {effectiveStatus === 'valid' ? 'Còn hiệu lực' : effectiveStatus === 'expired' ? 'Hết hạn' : 'Đã thu hồi'}
                    </span>
                  </div>
                  <h3>{cert.name}</h3>
                  <dl>
                    <div><dt>Số chứng nhận</dt><dd className="is-mono">{cert.certificate_number}</dd></div>
                    <div><dt>Vùng trồng</dt><dd>{cert.farming_area?.name || '—'}</dd></div>
                    <div><dt>Hết hạn</dt><dd>{cert.expiry_date ? new Date(cert.expiry_date).toLocaleDateString('vi-VN') : '—'}</dd></div>
                    {safeDocumentUrl(cert.document_url) && (
                      <div><dt>Tài liệu</dt><dd><a href={safeDocumentUrl(cert.document_url)} target="_blank" rel="noreferrer" style={{ color: colors.primary[700], fontWeight: 600 }}>Xem tài liệu ↗</a></dd></div>
                    )}
                  </dl>
                  {canManage && (
                    <div className="cert-mobile-card__actions">
                      <button type="button" onClick={() => handleEdit(cert)}>Sửa</button>
                      {user?.role === 'admin' && (
                        <button type="button" className="is-danger" disabled={deletingId === cert._id} onClick={() => setConfirmDeleteCert(cert)}>
                          {deletingId === cert._id ? 'Đang xóa...' : 'Xóa'}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
      {confirmDeleteCert && (
        <div
          role="presentation"
          onMouseDown={(e) => e.target === e.currentTarget && !deletingId && setConfirmDeleteCert(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, display: 'grid', placeItems: 'center', padding: 18, background: 'rgba(10, 26, 18, 0.56)', backdropFilter: 'blur(4px)' }}
        >
          <section
            className="cert-confirm-modal"
            role="dialog"
            aria-modal="true"
            style={{ width: 'min(440px, 100%)', padding: 22, borderRadius: 16, background: '#fff', border: '1px solid #d9e3dc', boxShadow: '0 24px 60px rgba(6,38,24,0.22)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
              <div>
                <span className="cert-eyebrow">XÁC NHẬN XÓA</span>
                <h2 style={{ margin: '4px 0 0', fontSize: 19 }}>Xóa chứng nhận?</h2>
              </div>
              <button type="button" aria-label="Đóng" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteCert(null)} style={{ width: 32, height: 32, border: '1px solid #e2e8e4', borderRadius: 8, background: '#f8faf9', fontSize: 18, cursor: 'pointer' }}>×</button>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.6, color: '#475569' }}>
              Bạn có chắc muốn xóa chứng nhận <strong>{confirmDeleteCert.name}</strong> ({confirmDeleteCert.certificate_number})?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteCert(null)} style={{ minHeight: 38, padding: '0 14px', borderRadius: 10, border: '1px solid #d5e2da', background: '#fff', color: '#17352a', fontWeight: 700, cursor: 'pointer' }}>Hủy</button>
              <button type="button" disabled={Boolean(deletingId)} onClick={() => void confirmDelete()} style={{ minHeight: 38, padding: '0 16px', borderRadius: 10, border: 0, background: '#b91c1c', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                {deletingId ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default CertificationPage;
