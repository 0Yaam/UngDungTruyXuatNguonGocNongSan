import React, { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { productApi } from '../../core/api/product.api';
import {
  qualityInspectionApi,
  QualityInspectionInput,
} from '../../core/api/qualityInspection.api';
import { useAuth } from '../../core/hooks/useAuth';
import type { InspectionMetric, Product, QualityInspection } from '../../core/types';
import useModalA11y from '../../components/ui/useModalA11y';
import './QualityInspectionPage.css';

const typeLabels: Record<QualityInspection['inspection_type'], string> = {
  PESTICIDE_RESIDUE: 'Dư lượng thuốc BVTV',
  MICROBIOLOGY: 'Vi sinh vật',
  HEAVY_METAL: 'Kim loại nặng',
  NUTRITION: 'Thành phần dinh dưỡng',
  GENERAL: 'Kiểm nghiệm tổng hợp',
};

const resultLabels = {
  passed: 'Đạt yêu cầu',
  failed: 'Không đạt',
  pending: 'Chờ kết quả',
};

const localTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const emptyForm = (): QualityInspectionInput => ({
  product: '',
  report_number: '',
  inspection_type: 'GENERAL',
  laboratory: '',
  sample_date: localTodayIso(),
  result_date: '',
  result: 'pending',
  summary: '',
  document_url: '',
  metrics: [],
});

const safeExternalUrl = (url?: string) => {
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

const QualityInspectionPage: React.FC = () => {
  const { user } = useAuth();
  const [inspections, setInspections] = useState<QualityInspection[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [modalError, setModalError] = useState('');
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<QualityInspection | null>(null);
  const [form, setForm] = useState<QualityInspectionInput>(emptyForm());
  const canManage = user?.role === 'admin' || user?.role === 'manager';
  useModalA11y(showForm || Boolean(confirmDeleteItem), () => { if (!saving && !deletingId) { setShowForm(false); setConfirmDeleteItem(null); } }, '.quality-modal');

  const isFarmer = user?.role === 'farmer';

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      setError('');
      const [inspectionRes, productRes] = await Promise.all([
        isFarmer ? qualityInspectionApi.getMine() : qualityInspectionApi.getAll(),
        isFarmer ? productApi.getMine() : productApi.getAll(),
      ]);
      setInspections(inspectionRes.data.inspections);
      setProducts(productRes.data.products);
      setForm((current) => ({
        ...current,
        product: current.product || productRes.data.products[0]?._id || '',
      }));
    } catch (err: any) {
      setLoadError('Không thể tải dữ liệu kiểm nghiệm. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, [isFarmer]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    return inspections.filter((item) => {
      if (filter && item.result !== filter) return false;
      if (!keyword) return true;
      const product = item.product as Product;
      const hay = `${item.report_number} ${item.laboratory} ${product?.name || ''} ${product?.batch_code || ''} ${item.summary || ''} ${typeLabels[item.inspection_type] || ''}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [inspections, filter, search]);
  const totals = useMemo(
    () => ({
      passed: inspections.filter((item) => item.result === 'passed').length,
      failed: inspections.filter((item) => item.result === 'failed').length,
      pending: inspections.filter((item) => item.result === 'pending').length,
    }),
    [inspections]
  );

  const openCreateModal = () => {
    setEditingId(null);
    setModalError('');
    setForm({ ...emptyForm(), product: products[0]?._id || '' });
    setShowForm(true);
  };

  const openEditModal = (item: QualityInspection) => {
    const productId = typeof item.product === 'string' ? item.product : item.product?._id || '';
    setEditingId(item._id);
    setModalError('');
    setForm({
      product: productId,
      report_number: item.report_number,
      inspection_type: item.inspection_type,
      laboratory: item.laboratory,
      sample_date: item.sample_date ? item.sample_date.slice(0, 10) : '',
      result_date: item.result_date ? item.result_date.slice(0, 10) : '',
      result: item.result,
      summary: item.summary || '',
      document_url: item.document_url || '',
      metrics: (item.metrics || []).map((m) => ({
        name: m.name,
        value: m.value,
        unit: m.unit || '',
        limit: m.limit || '',
        passed: m.passed !== false,
      })),
    });
    setShowForm(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    if (form.result_date && form.sample_date && new Date(form.result_date) < new Date(form.sample_date)) {
      setModalError('Ngày trả kết quả không được trước ngày lấy mẫu.');
      return;
    }
    if (form.document_url?.trim() && !safeExternalUrl(form.document_url)) {
      setModalError('Liên kết tài liệu cần bắt đầu bằng http://, https:// hoặc /uploads/.');
      return;
    }
    try {
      setSaving(true);
      const payload: QualityInspectionInput = editingId
        ? {
            ...form,
            result_date: form.result_date || '',
            summary: form.summary ?? '',
            document_url: form.document_url?.trim() ?? '',
          }
        : {
            ...form,
            result_date: form.result_date || undefined,
            summary: form.summary || undefined,
            document_url: form.document_url?.trim() || undefined,
          };
      if (editingId) {
        await qualityInspectionApi.update(editingId, payload);
        setSuccess(`Đã cập nhật phiếu kiểm nghiệm ${payload.report_number}.`);
      } else {
        await qualityInspectionApi.create(payload);
        setSuccess(`Đã tạo phiếu kiểm nghiệm ${payload.report_number}.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm({ ...emptyForm(), product: products[0]?._id || '' });
      await load();
    } catch (err: any) {
      setModalError(err.message || (editingId ? 'Không thể cập nhật phiếu kiểm nghiệm' : 'Không thể tạo phiếu kiểm nghiệm'));
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!confirmDeleteItem || deletingId) return;
    const id = confirmDeleteItem._id;
    const reportNumber = confirmDeleteItem.report_number;
    setDeletingId(id);
    try {
      setError('');
      await qualityInspectionApi.delete(id);
      setInspections((items) => items.filter((item) => item._id !== id));
      setSuccess(`Đã xóa phiếu kiểm nghiệm ${reportNumber}.`);
      setConfirmDeleteItem(null);
    } catch (err: any) {
      setError(err.message || 'Không thể xóa phiếu kiểm nghiệm');
      setConfirmDeleteItem(null);
    } finally {
      setDeletingId(null);
    }
  };

  const updateMetric = (index: number, patch: Partial<InspectionMetric>) => {
    const metrics = [...(form.metrics || [])];
    metrics[index] = { ...metrics[index], ...patch };
    setForm({ ...form, metrics });
  };

  if (loading) return <div className="quality-empty" role="status">Đang tải dữ liệu kiểm nghiệm...</div>;
  if (loadError) return <div className="quality-empty" role="alert">{loadError} <button type="button" onClick={() => void load()}>Thử lại</button></div>;

  return (
    <div className="quality-page">
      <header className="quality-heading">
        <div>
          <span>QUẢN LÝ AN TOÀN THỰC PHẨM</span>
          <h1>Kiểm nghiệm chất lượng</h1>
          <p>Lưu trữ bằng chứng kiểm nghiệm và công khai kết quả trong hồ sơ truy xuất.</p>
        </div>
        {canManage && <button type="button" onClick={openCreateModal}>＋ Tạo phiếu kiểm nghiệm</button>}
      </header>

      {error && <div className="quality-alert" role="alert"><span>{error}</span><button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button></div>}
      {success && <div className="quality-alert is-success" role="status"><span>{success}</span><button type="button" aria-label="Đóng thông báo" onClick={() => setSuccess('')}>×</button></div>}

      <section className="quality-stats">
        <article><span className="stat-icon is-total">⌕</span><div><small>TỔNG PHIẾU</small><strong>{inspections.length}</strong><p>Hồ sơ kiểm nghiệm</p></div></article>
        <article><span className="stat-icon is-pass">✓</span><div><small>ĐẠT YÊU CẦU</small><strong>{totals.passed}</strong><p>Đủ điều kiện chất lượng</p></div></article>
        <article><span className="stat-icon is-pending">◷</span><div><small>CHỜ KẾT QUẢ</small><strong>{totals.pending}</strong><p>Đang xử lý tại phòng lab</p></div></article>
        <article><span className="stat-icon is-fail">!</span><div><small>KHÔNG ĐẠT</small><strong>{totals.failed}</strong><p>Cần xem xét và xử lý</p></div></article>
      </section>

      <section className="quality-list-panel">
        <div className="quality-toolbar">
          <div><span>DANH SÁCH PHIẾU</span><h2>Kết quả kiểm nghiệm</h2></div>
          <div className="quality-toolbar-filters">
            <input
              type="search"
              aria-label="Tìm kiếm phiếu kiểm nghiệm"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm số phiếu, lô, phòng lab..."
            />
            <select aria-label="Lọc theo kết quả kiểm nghiệm" value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="">Tất cả kết quả</option>
              <option value="passed">Đạt yêu cầu</option>
              <option value="pending">Chờ kết quả</option>
              <option value="failed">Không đạt</option>
            </select>
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="quality-empty">
            <strong>{search || filter ? 'Không tìm thấy phiếu phù hợp' : 'Chưa có phiếu kiểm nghiệm'}</strong>
            <p>{search || filter ? 'Thử thay đổi từ khóa hoặc bộ lọc kết quả.' : 'Tạo phiếu đầu tiên để bổ sung bằng chứng chất lượng cho lô.'}</p>
          </div>
        ) : (
          <div className="quality-grid">
            {visible.map((item) => {
              const product = item.product as Product;
              const docHref = safeExternalUrl(item.document_url);
              return (
                <article className="quality-card" key={item._id}>
                  <div className="quality-card-top"><span className={`quality-result result-${item.result}`}>{resultLabels[item.result]}</span><small>{new Date(item.sample_date).toLocaleDateString('vi-VN')}</small></div>
                  <span className="quality-type">{typeLabels[item.inspection_type]}</span>
                  <h3>{product?.name || 'Lô nông sản'}</h3>
                  <p>{item.summary || 'Chưa có mô tả kết quả kiểm nghiệm.'}</p>
                  <dl>
                    <div><dt>Số phiếu</dt><dd>{item.report_number}</dd></div>
                    <div><dt>Phòng kiểm nghiệm</dt><dd title={item.laboratory}>{item.laboratory}</dd></div>
                    <div><dt>Chỉ tiêu</dt><dd>{item.metrics?.length || 0}</dd></div>
                  </dl>
                  {item.metrics && item.metrics.length > 0 && (
                    <div className="quality-card-metrics">
                      {item.metrics.slice(0, 3).map((metric, idx) => (
                        <div key={metric._id || `${metric.name}-${idx}`}>
                          <strong>{metric.name}</strong>
                          <small>{metric.value}{metric.unit ? ` ${metric.unit}` : ''}{metric.limit ? ` / ${metric.limit}` : ''}</small>
                        </div>
                      ))}
                    </div>
                  )}
                  <footer>
                    {docHref ? <a href={docHref} target="_blank" rel="noreferrer">Xem tài liệu ↗</a> : <span>Không có tệp đính kèm</span>}
                    <div className="quality-card-actions">
                      {canManage && <button type="button" onClick={() => openEditModal(item)}>Cập nhật</button>}
                      {user?.role === 'admin' && <button type="button" className="is-danger" disabled={deletingId === item._id} onClick={() => setConfirmDeleteItem(item)}>{deletingId === item._id ? 'Đang xóa...' : 'Xóa'}</button>}
                    </div>
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {confirmDeleteItem && (
        <div className="quality-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !deletingId && setConfirmDeleteItem(null)}>
          <div className="quality-modal" role="dialog" aria-modal="true" style={{ maxWidth: 460 }}>
            <div className="quality-modal-head">
              <div><span>XÁC NHẬN XÓA</span><h2>Xóa phiếu kiểm nghiệm?</h2></div>
              <button type="button" aria-label="Đóng hộp thoại" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteItem(null)}>×</button>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.6, color: '#475569' }}>
              Bạn có chắc muốn xóa phiếu kiểm nghiệm <strong>{confirmDeleteItem.report_number}</strong> ({confirmDeleteItem.laboratory})? Thao tác này không thể hoàn tác.
            </p>
            <div className="quality-modal-actions">
              <button type="button" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteItem(null)}>Hủy bỏ</button>
              <button type="button" style={{ background: '#b91c1c', borderColor: '#b91c1c', color: '#fff' }} disabled={Boolean(deletingId)} onClick={() => void confirmRemove()}>
                {deletingId ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="quality-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !saving && setShowForm(false)}>
          <form
            className="quality-modal"
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Cập nhật kết quả kiểm nghiệm' : 'Thêm kết quả kiểm nghiệm'}
            onSubmit={submit}
          >
            <div className="quality-modal-head"><div><span>{editingId ? 'CẬP NHẬT PHIẾU' : 'PHIẾU MỚI'}</span><h2>{editingId ? 'Cập nhật kết quả kiểm nghiệm' : 'Thêm kết quả kiểm nghiệm'}</h2></div><button type="button" aria-label="Đóng hộp thoại" disabled={saving} onClick={() => setShowForm(false)}>×</button></div>
            {modalError && <div className="quality-alert" role="alert">{modalError}</div>}
            <div className="quality-form-grid">
              <label className="is-wide">Lô nông sản<select required value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}><option value="">Chọn lô</option>{products.map((product) => <option key={product._id} value={product._id}>{product.name} — {product.origin}</option>)}</select></label>
              <label>Số phiếu<input required value={form.report_number} onChange={(e) => setForm({ ...form, report_number: e.target.value })} placeholder="VD: KN-2026-001" /></label>
              <label>Loại kiểm nghiệm<select value={form.inspection_type} onChange={(e) => setForm({ ...form, inspection_type: e.target.value as QualityInspection['inspection_type'] })}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label className="is-wide">Đơn vị kiểm nghiệm<input required value={form.laboratory} onChange={(e) => setForm({ ...form, laboratory: e.target.value })} placeholder="Tên trung tâm hoặc phòng thí nghiệm" /></label>
              <label>Ngày lấy mẫu<input required type="date" value={form.sample_date} onChange={(e) => setForm({ ...form, sample_date: e.target.value })} /></label>
              <label>Ngày trả kết quả<input type="date" value={form.result_date} min={form.sample_date || undefined} onChange={(e) => setForm({ ...form, result_date: e.target.value })} /></label>
              <label>Kết luận<select value={form.result} onChange={(e) => setForm({ ...form, result: e.target.value as QualityInspection['result'] })}><option value="pending">Chờ kết quả</option><option value="passed">Đạt yêu cầu</option><option value="failed">Không đạt</option></select></label>
              <label>Liên kết tài liệu<input value={form.document_url} onChange={(e) => setForm({ ...form, document_url: e.target.value })} placeholder="https://..." /></label>
              <label className="is-wide">Tóm tắt kết quả<textarea rows={4} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} placeholder="Mô tả kết quả và nhận xét của đơn vị kiểm nghiệm" /></label>
              <div className="quality-metrics is-wide">
                <div className="quality-metrics-head"><span>CHỈ TIÊU ĐO</span><button type="button" onClick={() => setForm({ ...form, metrics: [...(form.metrics || []), { name: '', value: '', unit: '', limit: '', passed: true }] })}>＋ Thêm chỉ tiêu</button></div>
                {(form.metrics || []).length === 0 ? <p>Chưa có chỉ tiêu chi tiết. Bạn có thể bổ sung sau.</p> : (form.metrics || []).map((metric, index) => (
                  <div className="quality-metric-row" key={index}>
                    <input required value={metric.name} onChange={(e) => updateMetric(index, { name: e.target.value })} placeholder="Tên chỉ tiêu" />
                    <input required value={metric.value} onChange={(e) => updateMetric(index, { value: e.target.value })} placeholder="Kết quả" />
                    <input value={metric.unit || ''} onChange={(e) => updateMetric(index, { unit: e.target.value })} placeholder="Đơn vị" />
                    <input value={metric.limit || ''} onChange={(e) => updateMetric(index, { limit: e.target.value })} placeholder="Ngưỡng" />
                    <select value={metric.passed === false ? 'false' : 'true'} onChange={(e) => updateMetric(index, { passed: e.target.value === 'true' })}><option value="true">Đạt</option><option value="false">Không đạt</option></select>
                    <button type="button" aria-label={`Xóa chỉ tiêu ${index + 1}`} onClick={() => setForm({ ...form, metrics: (form.metrics || []).filter((_, metricIndex) => metricIndex !== index) })}>×</button>
                  </div>
                ))}
              </div>
            </div>
            <div className="quality-modal-actions"><button type="button" onClick={() => setShowForm(false)}>Hủy bỏ</button><button className="is-primary" type="submit" disabled={saving}>{saving ? 'Đang lưu...' : editingId ? 'Lưu cập nhật' : 'Lưu phiếu kiểm nghiệm'}</button></div>
          </form>
        </div>
      )}
    </div>
  );
};

export default QualityInspectionPage;
