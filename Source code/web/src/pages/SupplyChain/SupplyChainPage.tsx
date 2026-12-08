import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { productApi } from '../../core/api/product.api';
import { supplyChainApi } from '../../core/api/supplyChain.api';
import { useAuth } from '../../core/hooks/useAuth';
import useModalA11y from '../../components/ui/useModalA11y';
import type { Product, SupplyChainOrganization, SupplyChainRecord } from '../../core/types';
import './SupplyChainPage.css';

const operationLabels: Record<SupplyChainRecord['operation_type'], string> = {
  TRANSFER: 'Bàn giao lô', SPLIT: 'Tách lô', MERGE: 'Gộp lô', PROCESSING: 'Chế biến',
  WAREHOUSE_IN: 'Nhập kho', WAREHOUSE_OUT: 'Xuất kho', TRANSPORT: 'Vận chuyển', RECALL: 'Thu hồi',
};
const operationIcons: Record<SupplyChainRecord['operation_type'], string> = {
  TRANSFER: '⇄', SPLIT: '⑂', MERGE: '⑃', PROCESSING: '⚙', WAREHOUSE_IN: '↘', WAREHOUSE_OUT: '↗', TRANSPORT: '▰', RECALL: '!',
};
const orgLabels: Record<SupplyChainOrganization['type'], string> = {
  SUPPLIER: 'Nhà cung cấp', COOPERATIVE: 'Hợp tác xã', PROCESSOR: 'Cơ sở chế biến', WAREHOUSE: 'Kho',
  CARRIER: 'Đơn vị vận chuyển', DISTRIBUTOR: 'Nhà phân phối', RETAILER: 'Cửa hàng bán lẻ',
};

const localDateTimeValue = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
};

const emptyRecord = () => ({ product: '', related_products: [] as string[], operation_type: 'TRANSFER' as SupplyChainRecord['operation_type'], title: '', description: '', from_organization: '', to_organization: '', status: 'PLANNED', quantity: '', unit: 'kg', occurred_at: localDateTimeValue(), location: '', temperature: '', humidity: '', vehicle: '', driver: '', recall_reason: '' });
const emptyOrg = () => ({ name: '', type: 'COOPERATIVE' as SupplyChainOrganization['type'], tax_code: '', address: '', contact_name: '', phone: '', email: '' });

const SupplyChainPage: React.FC = () => {
  const { user } = useAuth();
  const [tab, setTab] = useState<'records' | 'organizations'>('records');
  const [records, setRecords] = useState<SupplyChainRecord[]>([]);
  const [organizations, setOrganizations] = useState<SupplyChainOrganization[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [modalError, setModalError] = useState('');
  const [operationFilter, setOperationFilter] = useState('');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'record' | 'organization' | 'split' | 'merge' | 'recall' | null>(null);
  const [editingOrg, setEditingOrg] = useState<SupplyChainOrganization | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'record'; item: SupplyChainRecord } | { kind: 'organization'; item: SupplyChainOrganization } | null>(null);
  const [recordForm, setRecordForm] = useState(emptyRecord());
  const [orgForm, setOrgForm] = useState(emptyOrg());
  const [splitForm, setSplitForm] = useState({ source: '', quantity: '', childName: '', childQuantity: '', childTouched: false, note: '' });
  const [mergeForm, setMergeForm] = useState({ sourceA: '', sourceB: '', targetName: '', targetQuantity: '', note: '' });
  const [recallForm, setRecallForm] = useState({ product: '', quantity: '', reason: '', note: '', location: '', status: 'IN_PROGRESS' as 'IN_PROGRESS' | 'COMPLETED' });
  const [saving, setSaving] = useState(false);
  const canManageRecords = user?.role !== 'consumer';
  const canManageOrganizations = user?.role === 'admin' || user?.role === 'manager';
  useModalA11y(Boolean(modal) || Boolean(confirmDelete), () => { if (!saving) { setModal(null); setConfirmDelete(null); } }, '.supply-modal');

  const mutableProducts = useMemo(
    () => products.filter((p) => p.status !== 'recalled' && p.status !== 'completed'),
    [products]
  );
  const stockableProducts = useMemo(
    () => products.filter((p) => p.status === 'active' && (p.current_quantity ?? 0) > 0),
    [products]
  );
  const ownedProductIds = useMemo(() => new Set(products.map((p) => p._id)), [products]);
  const canEditRecord = (record: SupplyChainRecord) => {
    if (!canManageRecords) return false;
    if (user?.role === 'admin' || user?.role === 'manager') return true;
    const prodId = typeof record.product === 'string' ? record.product : record.product?._id;
    return Boolean(prodId && ownedProductIds.has(prodId));
  };

  const openModal = (next: typeof modal) => {
    setModalError('');
    setSuccess('');
    if (next === 'organization') {
      setEditingOrg(null);
      setOrgForm(emptyOrg());
    } else if (next === 'split') {
      setSplitForm({ source: stockableProducts[0]?._id || '', quantity: '', childName: '', childQuantity: '', childTouched: false, note: '' });
    } else if (next === 'merge') {
      const first = stockableProducts[0]?._id || '';
      const second = stockableProducts.find((p) => p._id !== first)?._id || '';
      setMergeForm({ sourceA: first, sourceB: second, targetName: '', targetQuantity: '', note: '' });
    } else if (next === 'recall') {
      const recallable = products.filter((p) => p.status !== 'recalled');
      setRecallForm({ product: recallable[0]?._id || '', quantity: '', reason: '', note: '', location: '', status: 'IN_PROGRESS' });
    } else if (next === 'record') {
      setRecordForm({ ...emptyRecord(), product: mutableProducts[0]?._id || products[0]?._id || '' });
    }
    setModal(next);
  };

  const openEditOrganization = (org: SupplyChainOrganization) => {
    setModalError('');
    setEditingOrg(org);
    setOrgForm({
      name: org.name || '',
      type: org.type || 'COOPERATIVE',
      tax_code: org.tax_code || '',
      address: org.address || '',
      contact_name: org.contact_name || '',
      phone: org.phone || '',
      email: org.email || '',
    });
    setModal('organization');
  };

  const load = async () => {
    try {
      setLoading(true); setLoadError(''); setError('');
      const [recordRes, orgRes, productRes] = await Promise.all([
        supplyChainApi.getRecords(),
        supplyChainApi.getOrganizations(),
        user?.role === 'farmer' ? productApi.getMine() : productApi.getAll(),
      ]);
      const allProducts = productRes.data.products || [];
      const activeLots = allProducts.filter((p) => p.status !== 'recalled' && p.status !== 'completed');
      const firstLot = activeLots[0]?._id || allProducts[0]?._id || '';
      const secondLot = activeLots.find((p) => p._id !== firstLot)?._id || '';
      setRecords(recordRes.data.records || []);
      setOrganizations(orgRes.data.organizations || []);
      setProducts(allProducts);
      setRecordForm((current) => ({ ...current, product: current.product || firstLot }));
      setSplitForm((current) => ({ ...current, source: current.source || firstLot }));
      setMergeForm((current) => ({
        ...current,
        sourceA: current.sourceA || firstLot,
        sourceB: current.sourceB && current.sourceB !== (current.sourceA || firstLot) ? current.sourceB : secondLot,
      }));
      setRecallForm((current) => ({ ...current, product: current.product || firstLot }));
    } catch { setLoadError('Không thể tải dữ liệu chuỗi cung ứng. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [user?.role]);

  const visibleRecords = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    return records.filter((record) => {
      if (operationFilter && record.operation_type !== operationFilter) return false;
      if (!keyword) return true;
      const product = record.product as Product;
      const hay = `${record.title} ${record.description || ''} ${product?.name || ''} ${product?.batch_code || ''} ${record.location || ''} ${record.from_organization?.name || ''} ${record.to_organization?.name || ''}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [records, operationFilter, search]);

  const visibleOrganizations = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    if (!keyword) return organizations;
    return organizations.filter((org) => {
      const hay = `${org.name} ${orgLabels[org.type] || ''} ${org.address || ''} ${org.contact_name || ''} ${org.phone || ''} ${org.email || ''}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [organizations, search]);

  const recalls = records.filter((record) => record.operation_type === 'RECALL' && !['COMPLETED', 'CANCELLED'].includes(record.status)).length;
  const inTransit = records.filter((record) => record.operation_type === 'TRANSPORT' && record.status === 'IN_PROGRESS').length;

  const submitOrganization = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    try {
      setSaving(true);
      if (editingOrg) {
        await supplyChainApi.updateOrganization(editingOrg._id, { ...orgForm });
        setSuccess(`Đã cập nhật tổ chức “${orgForm.name.trim()}”.`);
      } else {
        await supplyChainApi.createOrganization({ ...orgForm, active: true });
        setSuccess(`Đã thêm tổ chức “${orgForm.name.trim()}”.`);
      }
      setModal(null);
      setEditingOrg(null);
      setOrgForm(emptyOrg());
      await load();
    } catch (err: any) {
      setModalError(err.message || (editingOrg ? 'Không thể cập nhật tổ chức' : 'Không thể tạo tổ chức'));
    } finally {
      setSaving(false);
    }
  };
  const submitRecord = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    if (recordForm.operation_type === 'TRANSFER' && (!recordForm.from_organization || !recordForm.to_organization)) {
      setModalError('Nghiệp vụ bàn giao cần chọn cả đơn vị giao và đơn vị nhận.');
      return;
    }
    if (recordForm.from_organization && recordForm.to_organization && recordForm.from_organization === recordForm.to_organization) {
      setModalError('Đơn vị giao và đơn vị nhận không được trùng nhau.');
      return;
    }
    try {
      setSaving(true);
      const occurredAtIso = recordForm.occurred_at && !Number.isNaN(new Date(recordForm.occurred_at).getTime())
        ? new Date(recordForm.occurred_at).toISOString()
        : undefined;
      const data: Record<string, unknown> = { ...recordForm, occurred_at: occurredAtIso, related_products: recordForm.related_products, quantity: recordForm.quantity ? Number(recordForm.quantity) : undefined, temperature: recordForm.temperature ? Number(recordForm.temperature) : undefined, humidity: recordForm.humidity ? Number(recordForm.humidity) : undefined, from_organization: recordForm.from_organization || undefined, to_organization: recordForm.to_organization || undefined };
      await supplyChainApi.createRecord(data);
      setModal(null);
      setRecordForm({ ...emptyRecord(), product: mutableProducts[0]?._id || '' });
      setSuccess(`Đã tạo nghiệp vụ “${recordForm.title.trim()}”.`);
      await load();
    } catch (err: any) { setModalError(err.message || 'Không thể tạo hồ sơ'); }
    finally { setSaving(false); }
  };
  const submitSplit = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    try {
      setSaving(true);
      const quantity = Number(splitForm.quantity);
      await productApi.split(splitForm.source, { quantity, note: splitForm.note, children: [{ name: splitForm.childName || undefined, quantity: splitForm.childQuantity ? Number(splitForm.childQuantity) : quantity }] });
      setModal(null);
      setSplitForm({ source: stockableProducts[0]?._id || '', quantity: '', childName: '', childQuantity: '', childTouched: false, note: '' });
      setSuccess('Đã tách lô thành công và cập nhật tồn kho.');
      await load();
    } catch (err: any) { setModalError(err.message || 'Không thể tách lô'); }
    finally { setSaving(false); }
  };
  const submitMerge = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    if (!mergeForm.sourceA || !mergeForm.sourceB || mergeForm.sourceA === mergeForm.sourceB) {
      setModalError('Vui lòng chọn 2 lô nguồn khác nhau để gộp.');
      return;
    }
    try {
      setSaving(true);
      await productApi.merge({ sources: [{ product: mergeForm.sourceA }, { product: mergeForm.sourceB }], target: { name: mergeForm.targetName || undefined }, target_quantity: mergeForm.targetQuantity ? Number(mergeForm.targetQuantity) : undefined, note: mergeForm.note });
      setModal(null);
      setMergeForm({ sourceA: stockableProducts[0]?._id || '', sourceB: stockableProducts.find((product) => product._id !== stockableProducts[0]?._id)?._id || '', targetName: '', targetQuantity: '', note: '' });
      setSuccess('Đã gộp lô thành công và cập nhật tồn kho.');
      await load();
    } catch (err: any) { setModalError(err.message || 'Không thể gộp lô'); }
    finally { setSaving(false); }
  };
  const submitRecall = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    if (recallForm.reason.trim().length < 5) {
      setModalError('Vui lòng nhập lý do thu hồi rõ ràng (tối thiểu 5 ký tự).');
      return;
    }
    try {
      setSaving(true);
      await productApi.recall(recallForm.product, { quantity: recallForm.quantity !== '' ? Number(recallForm.quantity) : undefined, reason: recallForm.reason.trim(), note: recallForm.note, location: recallForm.location, status: recallForm.status });
      setModal(null);
      setRecallForm({ product: mutableProducts[0]?._id || '', quantity: '', reason: '', note: '', location: '', status: 'IN_PROGRESS' });
      setSuccess('Đã ghi nhận thu hồi lô nông sản.');
      await load();
    } catch (err: any) { setModalError(err.message || 'Không thể thu hồi lô'); }
    finally { setSaving(false); }
  };

  const completeRecord = async (record: SupplyChainRecord) => {
    try {
      setError('');
      await supplyChainApi.updateRecord(record._id, { status: 'COMPLETED' });
      setSuccess(`Đã đánh dấu hoàn tất nghiệp vụ “${record.title}”.`);
      await load();
    } catch (err: any) {
      setError(err.message || 'Không thể cập nhật trạng thái nghiệp vụ');
    }
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete) return;
    try {
      setSaving(true);
      setError('');
      if (confirmDelete.kind === 'record') {
        await supplyChainApi.deleteRecord(confirmDelete.item._id);
        setRecords((items) => items.filter((item) => item._id !== confirmDelete.item._id));
        setSuccess(`Đã xóa nghiệp vụ “${confirmDelete.item.title}”.`);
      } else {
        await supplyChainApi.deleteOrganization(confirmDelete.item._id);
        setOrganizations((items) => items.filter((item) => item._id !== confirmDelete.item._id));
        setSuccess(`Đã xóa tổ chức “${confirmDelete.item.name}”.`);
      }
      setConfirmDelete(null);
    } catch (err: any) {
      setError(err.message || 'Không thể xóa mục đã chọn.');
      setConfirmDelete(null);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="supply-empty" role="status">Đang tải dữ liệu chuỗi cung ứng...</div>;
  if (loadError) return <div className="supply-empty" role="alert">{loadError} <button type="button" onClick={() => void load()}>Thử lại</button></div>;

  return <div className="supply-page">
    <header className="supply-heading">
      <div>
        <span>ĐIỀU PHỐI TOÀN CHUỖI</span>
        <h1>Chuỗi cung ứng</h1>
        <p>Theo dõi hành trình lô từ nhà cung cấp đến điểm bán, điều phối tách/gộp lô và quản lý thu hồi.</p>
      </div>
      <div className="supply-heading-actions">
        {canManageRecords && tab === 'records' && (
          <>
            <button type="button" onClick={() => openModal('split')}>Tách lô</button>
            <button type="button" onClick={() => openModal('merge')}>Gộp lô</button>
            <button type="button" className="is-danger" onClick={() => openModal('recall')}>Thu hồi</button>
          </>
        )}
        {(tab === 'records' ? canManageRecords : canManageOrganizations) && (
          <button type="button" className="is-primary" onClick={() => openModal(tab === 'records' ? 'record' : 'organization')}>
            + {tab === 'records' ? 'Tạo nghiệp vụ' : 'Thêm tổ chức'}
          </button>
        )}
      </div>
    </header>
    {error && <div className="supply-alert" role="alert"><span>{error}</span><button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button></div>}
    {success && <div className="supply-alert is-success" role="status"><span>{success}</span><button type="button" aria-label="Đóng thông báo" onClick={() => setSuccess('')}>×</button></div>}
    <section className="supply-stats"><article><span>◎</span><div><small>TỔ CHỨC</small><strong>{organizations.length}</strong><p>Đơn vị trong chuỗi</p></div></article><article><span>↝</span><div><small>HỒ SƠ VẬN HÀNH</small><strong>{records.length}</strong><p>Hoạt động đã ghi nhận</p></div></article><article><span>▰</span><div><small>ĐANG VẬN CHUYỂN</small><strong>{inTransit}</strong><p>Chuyến đang thực hiện</p></div></article><article className={recalls ? 'has-warning' : ''}><span>!</span><div><small>ĐANG THU HỒI</small><strong>{recalls}</strong><p>Sự cố chưa hoàn tất</p></div></article></section>
    <section className="supply-panel">
      <div className="supply-tabs">
        <div className="supply-tabs__nav">
          <button type="button" className={tab === 'records' ? 'is-active' : ''} onClick={() => setTab('records')}>Hành trình vận hành ({records.length})</button>
          <button type="button" className={tab === 'organizations' ? 'is-active' : ''} onClick={() => setTab('organizations')}>Tổ chức tham gia ({organizations.length})</button>
        </div>
        <div className="supply-tabs__filters">
          <input
            type="search"
            className="supply-search-input"
            aria-label={tab === 'records' ? 'Tìm kiếm hồ sơ vận hành' : 'Tìm kiếm tổ chức'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'records' ? 'Tìm tiêu đề, lô, đơn vị...' : 'Tìm tên tổ chức, người liên hệ...'}
          />
          {tab === 'records' && (
            <select aria-label="Lọc theo loại nghiệp vụ" value={operationFilter} onChange={(e) => setOperationFilter(e.target.value)}>
              <option value="">Tất cả nghiệp vụ</option>
              {Object.entries(operationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          )}
        </div>
      </div>
      {tab === 'records' ? (
        <div className="supply-timeline">
          {visibleRecords.length === 0 ? (
            <div className="supply-empty">{search || operationFilter ? 'Không tìm thấy hồ sơ vận hành phù hợp.' : 'Chưa có hồ sơ vận hành.'}</div>
          ) : (
            visibleRecords.map((record) => {
              const product = record.product as Product;
              const isAutoGenerated = ['SPLIT', 'MERGE', 'RECALL'].includes(record.operation_type);
              return (
                <article className={`supply-record operation-${record.operation_type.toLowerCase()}`} key={record._id}>
                  <span className="supply-operation-icon">{operationIcons[record.operation_type]}</span>
                  <div className="supply-record-main">
                    <div className="supply-record-head">
                      <span>{operationLabels[record.operation_type]}</span>
                      <small>{new Date(record.occurred_at).toLocaleString('vi-VN')}</small>
                    </div>
                    <h3>{record.title}</h3>
                    <p>{record.description || `${product?.name || 'Lô nông sản'} · ${record.location || 'Chưa nhập địa điểm'}`}</p>
                    <div className="supply-record-meta">
                      <span>Lô: <b>{product?.name || '—'}</b></span>
                      {record.quantity != null && <span>Số lượng: <b>{record.quantity} {record.unit}</b></span>}
                      {record.from_organization && <span>Từ: <b>{record.from_organization.name}</b></span>}
                      {record.to_organization && <span>Đến: <b>{record.to_organization.name}</b></span>}
                    </div>
                  </div>
                  <div className="supply-record-side">
                    <span className={`supply-status status-${record.status.toLowerCase()}`}>
                      {record.status === 'COMPLETED' ? 'Hoàn tất' : record.status === 'IN_PROGRESS' ? 'Đang thực hiện' : record.status === 'CANCELLED' ? 'Đã hủy' : 'Kế hoạch'}
                    </span>
                    {canEditRecord(record) && !isAutoGenerated && (
                      <div className="supply-record-actions">
                        {record.status !== 'COMPLETED' && record.status !== 'CANCELLED' && (
                          <button type="button" onClick={() => void completeRecord(record)}>Hoàn tất</button>
                        )}
                        {user?.role === 'admin' && (
                          <button type="button" className="is-danger" onClick={() => setConfirmDelete({ kind: 'record', item: record })}>Xóa</button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      ) : (
        <div className="supply-org-grid">
          {visibleOrganizations.length === 0 ? (
            <div className="supply-empty">{search ? 'Không tìm thấy tổ chức phù hợp.' : 'Chưa có tổ chức tham gia.'}</div>
          ) : (
            visibleOrganizations.map((org) => (
              <article key={org._id}>
                <div className="supply-org-head">
                  <span className="supply-org-icon">{org.type === 'CARRIER' ? '▰' : org.type === 'WAREHOUSE' ? '▣' : '◎'}</span>
                  {canManageOrganizations && (
                    <div className="supply-org-actions">
                      <button type="button" onClick={() => openEditOrganization(org)}>Sửa</button>
                      {user?.role === 'admin' && (
                        <button type="button" className="is-danger" onClick={() => setConfirmDelete({ kind: 'organization', item: org })}>Xóa</button>
                      )}
                    </div>
                  )}
                </div>
                <small>{orgLabels[org.type]}</small>
                <h3>{org.name}</h3>
                <p>{org.address}</p>
                <dl>
                  <div><dt>Liên hệ</dt><dd>{org.contact_name || '—'}</dd></div>
                  <div><dt>Điện thoại</dt><dd>{org.phone || '—'}</dd></div>
                  {org.email && <div><dt>Email</dt><dd>{org.email}</dd></div>}
                </dl>
              </article>
            ))
          )}
        </div>
      )}
    </section>

    {confirmDelete && (
      <div className="supply-modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !saving && setConfirmDelete(null)}>
        <div className="supply-modal supply-modal--confirm" role="dialog" aria-modal="true" aria-labelledby="supply-confirm-title">
          <div className="supply-modal-head">
            <div>
              <span>XÁC NHẬN XÓA</span>
              <h2 id="supply-confirm-title">{confirmDelete.kind === 'record' ? 'Xóa nghiệp vụ chuỗi cung ứng?' : 'Xóa tổ chức đối tác?'}</h2>
            </div>
            <button type="button" aria-label="Đóng hộp thoại" disabled={saving} onClick={() => setConfirmDelete(null)}>×</button>
          </div>
          <p className="supply-confirm-text">
            Bạn có chắc muốn xóa <strong>{confirmDelete.kind === 'record' ? confirmDelete.item.title : confirmDelete.item.name}</strong>? Thao tác này không thể hoàn tác.
          </p>
          <div className="supply-modal-actions">
            <button type="button" disabled={saving} onClick={() => setConfirmDelete(null)}>Hủy</button>
            <button type="button" className="danger" disabled={saving} onClick={() => void executeConfirmedDelete()}>
              {saving ? 'Đang xóa...' : 'Xác nhận xóa'}
            </button>
          </div>
        </div>
      </div>
    )}

    {modal === 'organization' && <div className="supply-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}><form className="supply-modal" role="dialog" aria-modal="true" onSubmit={submitOrganization}><div className="supply-modal-head"><div><span>{editingOrg ? 'CẬP NHẬT ĐỐI TÁC' : 'ĐỐI TÁC MỚI'}</span><h2>{editingOrg ? 'Chỉnh sửa tổ chức' : 'Thêm tổ chức'}</h2></div><button type="button" aria-label="Đóng hộp thoại" onClick={() => setModal(null)}>×</button></div>{modalError && <div className="supply-alert" role="alert">{modalError}</div>}<div className="supply-form-grid"><label>Tên tổ chức<input required value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} /></label><label>Loại tổ chức<select value={orgForm.type} onChange={(e) => setOrgForm({ ...orgForm, type: e.target.value as SupplyChainOrganization['type'] })}>{Object.entries(orgLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="wide">Địa chỉ<input required value={orgForm.address} onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })} /></label><label>Mã số thuế<input value={orgForm.tax_code} onChange={(e) => setOrgForm({ ...orgForm, tax_code: e.target.value })} /></label><label>Người liên hệ<input value={orgForm.contact_name} onChange={(e) => setOrgForm({ ...orgForm, contact_name: e.target.value })} /></label><label>Điện thoại<input value={orgForm.phone} onChange={(e) => setOrgForm({ ...orgForm, phone: e.target.value })} /></label><label>Email<input type="email" value={orgForm.email} onChange={(e) => setOrgForm({ ...orgForm, email: e.target.value })} /></label></div><div className="supply-modal-actions"><button type="button" onClick={() => setModal(null)}>Hủy</button><button type="submit" className="primary" disabled={saving}>{saving ? 'Đang lưu...' : editingOrg ? 'Lưu thay đổi' : 'Lưu tổ chức'}</button></div></form></div>}
    {modal === 'record' && <div className="supply-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}><form className="supply-modal is-wide" role="dialog" aria-modal="true" onSubmit={submitRecord}><div className="supply-modal-head"><div><span>HỒ SƠ VẬN HÀNH</span><h2>Tạo nghiệp vụ chuỗi cung ứng</h2></div><button type="button" aria-label="Đóng hộp thoại" onClick={() => setModal(null)}>×</button></div>{modalError && <div className="supply-alert" role="alert">{modalError}</div>}<div className="supply-form-grid"><label>Lô chính<select required value={recordForm.product} onChange={(e) => setRecordForm({ ...recordForm, product: e.target.value })}><option value="">Chọn lô</option>{products.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></label><label>Loại nghiệp vụ<select value={recordForm.operation_type} onChange={(e) => setRecordForm({ ...recordForm, operation_type: e.target.value as SupplyChainRecord['operation_type'] })}>{Object.entries(operationLabels).filter(([value]) => !['SPLIT','MERGE','RECALL'].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="wide">Tiêu đề<input required value={recordForm.title} onChange={(e) => setRecordForm({ ...recordForm, title: e.target.value })} placeholder="Mô tả ngắn hoạt động" /></label><label>Trạng thái<select value={recordForm.status} onChange={(e) => setRecordForm({ ...recordForm, status: e.target.value })}><option value="PLANNED">Kế hoạch</option><option value="IN_PROGRESS">Đang thực hiện</option><option value="COMPLETED">Hoàn tất</option><option value="CANCELLED">Đã hủy</option></select></label><label>Thời điểm<input type="datetime-local" value={recordForm.occurred_at} onChange={(e) => setRecordForm({ ...recordForm, occurred_at: e.target.value })} /></label><label>Đơn vị giao{recordForm.operation_type === 'TRANSFER' ? ' *' : ''}<select required={recordForm.operation_type === 'TRANSFER'} value={recordForm.from_organization} onChange={(e) => setRecordForm({ ...recordForm, from_organization: e.target.value })}><option value="">Chọn đơn vị giao</option>{organizations.map((org) => <option key={org._id} value={org._id}>{org.name}</option>)}</select></label><label>Đơn vị nhận/quản lý{recordForm.operation_type === 'TRANSFER' ? ' *' : ''}<select required={recordForm.operation_type === 'TRANSFER'} value={recordForm.to_organization} onChange={(e) => setRecordForm({ ...recordForm, to_organization: e.target.value })}><option value="">Chọn đơn vị nhận</option>{organizations.map((org) => <option key={org._id} value={org._id}>{org.name}</option>)}</select></label><label>Số lượng<input type="number" min="0" value={recordForm.quantity} onChange={(e) => setRecordForm({ ...recordForm, quantity: e.target.value })} /></label><label>Đơn vị<input value={recordForm.unit} onChange={(e) => setRecordForm({ ...recordForm, unit: e.target.value })} /></label><label className="wide">Địa điểm<input value={recordForm.location} onChange={(e) => setRecordForm({ ...recordForm, location: e.target.value })} /></label>{recordForm.operation_type === 'TRANSPORT' && <><label>Phương tiện<input value={recordForm.vehicle} onChange={(e) => setRecordForm({ ...recordForm, vehicle: e.target.value })} /></label><label>Tài xế<input value={recordForm.driver} onChange={(e) => setRecordForm({ ...recordForm, driver: e.target.value })} /></label></>}{['TRANSPORT','WAREHOUSE_IN','WAREHOUSE_OUT'].includes(recordForm.operation_type) && <><label>Nhiệt độ (°C)<input type="number" value={recordForm.temperature} onChange={(e) => setRecordForm({ ...recordForm, temperature: e.target.value })} /></label><label>Độ ẩm (%)<input type="number" min="0" max="100" value={recordForm.humidity} onChange={(e) => setRecordForm({ ...recordForm, humidity: e.target.value })} /></label></>}<label className="wide">Mô tả chi tiết<textarea rows={3} value={recordForm.description} onChange={(e) => setRecordForm({ ...recordForm, description: e.target.value })} /></label></div><div className="supply-modal-actions"><button type="button" onClick={() => setModal(null)}>Hủy</button><button type="submit" className="primary" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu nghiệp vụ'}</button></div></form></div>}
    {modal === 'split' && <div className="supply-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}><form className="supply-modal" role="dialog" aria-modal="true" onSubmit={submitSplit}><div className="supply-modal-head"><div><span>TÁCH LÔ</span><h2>Tạo lô con từ tồn kho</h2></div><button type="button" aria-label="Đóng hộp thoại" onClick={() => setModal(null)}>×</button></div>{modalError && <div className="supply-alert" role="alert">{modalError}</div>}<div className="supply-form-grid"><label className="wide">Lô nguồn<select required value={splitForm.source} onChange={(e) => setSplitForm({ ...splitForm, source: e.target.value })}><option value="">{stockableProducts.length ? 'Chọn lô còn tồn kho' : 'Không có lô còn tồn kho để tách'}</option>{stockableProducts.map((p) => <option key={p._id} value={p._id}>{p.name} - {p.current_quantity} {p.unit}</option>)}</select></label><label>Số lượng tách<input required type="number" min="0.000001" step="0.000001" value={splitForm.quantity} onChange={(e) => setSplitForm({ ...splitForm, quantity: e.target.value, childQuantity: splitForm.childTouched ? splitForm.childQuantity : e.target.value })} /></label><label>Số lượng lô con<input required type="number" min="0.000001" step="0.000001" value={splitForm.childQuantity} onChange={(e) => setSplitForm({ ...splitForm, childQuantity: e.target.value, childTouched: true })} /></label><label className="wide">Tên lô con<input value={splitForm.childName} onChange={(e) => setSplitForm({ ...splitForm, childName: e.target.value })} placeholder="Để trống để hệ thống tự đặt tên" /></label><label className="wide">Ghi chú<textarea rows={3} value={splitForm.note} onChange={(e) => setSplitForm({ ...splitForm, note: e.target.value })} /></label></div><div className="supply-modal-actions"><button type="button" onClick={() => setModal(null)}>Hủy</button><button type="submit" className="primary" disabled={saving || !stockableProducts.length}>{saving ? 'Đang xử lý...' : 'Tách lô'}</button></div></form></div>}
    {modal === 'merge' && <div className="supply-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}><form className="supply-modal" role="dialog" aria-modal="true" onSubmit={submitMerge}><div className="supply-modal-head"><div><span>GỘP LÔ</span><h2>Tạo lô mới từ 2 lô nguồn</h2></div><button type="button" aria-label="Đóng hộp thoại" onClick={() => setModal(null)}>×</button></div>{modalError && <div className="supply-alert" role="alert">{modalError}</div>}<div className="supply-form-grid"><label>Lô nguồn 1<select required value={mergeForm.sourceA} onChange={(e) => { const nextA = e.target.value; const nextB = mergeForm.sourceB === nextA ? (stockableProducts.find((p) => p._id !== nextA)?._id || '') : mergeForm.sourceB; setMergeForm({ ...mergeForm, sourceA: nextA, sourceB: nextB }); }}><option value="">Chọn lô</option>{stockableProducts.map((p) => <option key={p._id} value={p._id}>{p.name} - {p.current_quantity} {p.unit}</option>)}</select></label><label>Lô nguồn 2<select required value={mergeForm.sourceB} onChange={(e) => setMergeForm({ ...mergeForm, sourceB: e.target.value })}><option value="">Chọn lô</option>{stockableProducts.filter((p) => p._id !== mergeForm.sourceA).map((p) => <option key={p._id} value={p._id}>{p.name} - {p.current_quantity} {p.unit}</option>)}</select></label><label className="wide">Tên lô sau gộp<input value={mergeForm.targetName} onChange={(e) => setMergeForm({ ...mergeForm, targetName: e.target.value })} placeholder="Để trống để hệ thống tự đặt tên" /></label><label className="wide">Số lượng sau gộp<input type="number" min="0.000001" step="0.000001" value={mergeForm.targetQuantity} onChange={(e) => setMergeForm({ ...mergeForm, targetQuantity: e.target.value })} placeholder="Để trống để dùng toàn bộ tồn của 2 lô" /></label><label className="wide">Ghi chú<textarea rows={3} value={mergeForm.note} onChange={(e) => setMergeForm({ ...mergeForm, note: e.target.value })} /></label></div><div className="supply-modal-actions"><button type="button" onClick={() => setModal(null)}>Hủy</button><button type="submit" className="primary" disabled={saving || !mergeForm.sourceA || !mergeForm.sourceB || mergeForm.sourceA === mergeForm.sourceB}>{saving ? 'Đang xử lý...' : 'Gộp lô'}</button></div></form></div>}
    {modal === 'recall' && <div className="supply-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}><form className="supply-modal" role="dialog" aria-modal="true" onSubmit={submitRecall}><div className="supply-modal-head"><div><span>THU HỒI</span><h2>Ghi nhận thu hồi lô</h2></div><button type="button" aria-label="Đóng hộp thoại" onClick={() => setModal(null)}>×</button></div>{modalError && <div className="supply-alert" role="alert">{modalError}</div>}<div className="supply-form-grid"><label className="wide">Lô cần thu hồi<select required value={recallForm.product} onChange={(e) => setRecallForm({ ...recallForm, product: e.target.value })}><option value="">Chọn lô</option>{products.filter((p) => p.status !== 'recalled').map((p) => <option key={p._id} value={p._id}>{p.name} - {p.current_quantity} {p.unit}</option>)}</select></label><label>Số lượng thu hồi<input type="number" min="0" step="0.000001" value={recallForm.quantity} onChange={(e) => setRecallForm({ ...recallForm, quantity: e.target.value })} placeholder="Để trống để thu hồi toàn bộ tồn" /></label><label>Trạng thái<select value={recallForm.status} onChange={(e) => setRecallForm({ ...recallForm, status: e.target.value as 'IN_PROGRESS' | 'COMPLETED' })}><option value="IN_PROGRESS">Đang thực hiện</option><option value="COMPLETED">Hoàn tất</option></select></label><label className="wide">Địa điểm<input value={recallForm.location} onChange={(e) => setRecallForm({ ...recallForm, location: e.target.value })} /></label><label className="wide">Lý do thu hồi *<textarea required minLength={5} rows={3} value={recallForm.reason} onChange={(e) => setRecallForm({ ...recallForm, reason: e.target.value })} /></label><label className="wide">Ghi chú<textarea rows={3} value={recallForm.note} onChange={(e) => setRecallForm({ ...recallForm, note: e.target.value })} /></label></div><div className="supply-modal-actions"><button type="button" onClick={() => setModal(null)}>Hủy</button><button type="submit" className="primary" disabled={saving}>{saving ? 'Đang xử lý...' : 'Thu hồi lô'}</button></div></form></div>}
  </div>;
};
export default SupplyChainPage;
