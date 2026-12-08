import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { productApi } from '../../core/api/product.api';
import { traceEventApi } from '../../core/api/traceEvent.api';
import { useAuth } from '../../core/hooks/useAuth';
import BlockchainBadge from '../../components/BlockchainBadge/BlockchainBadge';
import TraceEventMedia from '../../components/TraceEventMedia/TraceEventMedia';
import useModalA11y from '../../components/ui/useModalA11y';
import type { FullTrace, InventoryTransaction, Product, TraceEvent } from '../../core/types';
import './ProductDetailPage.css';

type TabKey = 'overview' | 'inventory' | 'timeline';
type AdjustmentType = 'IN' | 'OUT';

const statusLabel: Record<Product['status'], string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Đã hoàn thành',
  recalled: 'Đã thu hồi',
};

const eventLabel: Record<string, string> = {
  SEEDING: 'Gieo hạt',
  FERTILIZING: 'Bón phân',
  WATERING: 'Tưới nước',
  PEST_CONTROL: 'Phòng trừ sâu bệnh',
  HARVESTING: 'Thu hoạch',
  PACKAGING: 'Đóng gói',
  SHIPPING: 'Vận chuyển',
  STATUS_UPDATE: 'Cập nhật trạng thái',
};

const formatCultivationTime = (value?: string) => {
  if (!value) return 'Chưa cập nhật';
  return value.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
};

const transactionLabel: Record<string, string> = {
  INITIAL: 'Khởi tạo tồn',
  ADJUST_IN: 'Nhập bổ sung',
  ADJUST_OUT: 'Xuất/hao hụt',
  SPLIT_OUT: 'Tách lô nguồn',
  SPLIT_IN: 'Nhận từ tách lô',
  MERGE_OUT: 'Gộp vào lô khác',
  MERGE_IN: 'Nhận từ gộp lô',
  RECALL_OUT: 'Thu hồi',
};

const hiddenDetailKeys = new Set([
  'seed_key',
  'source',
  'seedKey',
  '__v',
  'children',
  'sources',
  'source_product',
  'target_product',
  'source_product_ids',
  'target_product_ids',
  'related_products',
  'loss',
  'completed',
]);

const isMongoObjectId = (value: unknown): boolean =>
  typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value.trim());

const isHiddenDetailValue = (value: unknown): boolean => {
  if (value === undefined || value === null) return true;
  if (isMongoObjectId(value)) return true;
  if (Array.isArray(value)) {
    return value.every((item) => item === null || item === undefined || String(item).trim() === '' || isMongoObjectId(item));
  }
  return String(value).trim() === '';
};

const detailKeyLabels: Record<string, string> = {
  operator: 'Người thực hiện',
  material: 'Vật tư / giống',
  dosage: 'Liều lượng / sản lượng',
  temperature: 'Nhiệt độ / môi trường',
  location: 'Vị trí',
  reason: 'Lý do',
  oldStatus: 'Trạng thái cũ',
  previousStatus: 'Trạng thái cũ',
  fromStatus: 'Trạng thái cũ',
  toStatus: 'Trạng thái mới',
  newStatus: 'Trạng thái mới',
  operation: 'Nghiệp vụ',
  balance_before: 'Tồn trước',
  balance_after: 'Tồn sau',
  recalledQuantity: 'Số lượng thu hồi',
  action: 'Hành động',
  note: 'Ghi chú',
  seedVariety: 'Giống',
  seedLot: 'Lô hạt giống',
  quantity: 'Số lượng',
  unit: 'Đơn vị',
  germinationRate: 'Tỷ lệ nảy mầm',
  fertilizer: 'Phân bón',
  ec: 'EC',
  ph: 'pH',
  waterSource: 'Nguồn nước',
  method: 'Phương pháp',
  flowRate: 'Lưu lượng',
  soilMoisture: 'Độ ẩm đất',
  pestTarget: 'Đối tượng gây hại',
  treatment: 'Biện pháp xử lý',
  phiDays: 'Thời gian cách ly (ngày)',
  inspector: 'Người kiểm tra',
  harvestTeam: 'Tổ thu hoạch',
  qualityGrade: 'Phân loại',
  brix: 'Độ Brix',
  weight: 'Khối lượng',
  packingType: 'Quy cách đóng gói',
  boxCount: 'Số kiện',
  qcStaff: 'Nhân viên QC',
  storageTemp: 'Nhiệt độ bảo quản (°C)',
  vehicle: 'Phương tiện',
  driver: 'Tài xế',
  destination: 'Điểm đến',
  distance: 'Quãng đường (km)',
};

const operationValueLabels: Record<string, string> = {
  SPLIT_OUT: 'Tách lô nguồn',
  SPLIT_IN: 'Nhận từ tách lô',
  MERGE_OUT: 'Gộp sang lô đích',
  MERGE_IN: 'Nhận từ gộp lô',
  RECALL: 'Thu hồi lô',
};

const formatDetailValue = (key: string, value: unknown): string => {
  if (
    (key === 'oldStatus' || key === 'previousStatus' || key === 'newStatus' || key === 'toStatus' || key === 'fromStatus') &&
    typeof value === 'string'
  ) {
    return statusLabel[value as Product['status']] || value;
  }
  if (key === 'operation' && typeof value === 'string') {
    return operationValueLabels[value] || value;
  }
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined && String(item).trim() !== '' && !isMongoObjectId(item))
      .map(String)
      .join(', ');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

const getAllowedStatusTransitions = (
  currentStatus: Product['status'],
  userRole?: string
): Product['status'][] => {
  const isPrivileged = userRole === 'admin' || userRole === 'manager';
  if (currentStatus === 'draft') return ['active', 'recalled'];
  if (currentStatus === 'active') return ['completed', 'recalled'];
  if (currentStatus === 'completed') return isPrivileged ? ['active'] : [];
  return [];
};

const formatDateTime = (value?: string) => {
  if (!value) return 'Chưa cập nhật';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

const formatNumber = (value?: number) =>
  typeof value === 'number' ? value.toLocaleString('vi-VN') : '0';

const getImageUrl = (product?: Product) => {
  const path = product?.images?.[0]?.path;
  if (!path) return '';
  if (/^(https?:)?\/\//i.test(path) || path.startsWith('data:')) return path;
  return path.startsWith('/') ? path : `/${path}`;
};

const getAreaName = (product?: Product) => {
  if (!product?.farming_area) return product?.origin || 'Chưa gán vùng trồng';
  return typeof product.farming_area === 'string'
    ? product.origin || 'Đã gán vùng trồng'
    : product.farming_area.name;
};

const ProductDetailPage: React.FC = () => {
  const { productId = '' } = useParams();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [product, setProduct] = useState<Product | null>(null);
  const [trace, setTrace] = useState<FullTrace | null>(null);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [adjustType, setAdjustType] = useState<AdjustmentType>('IN');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<Product['status']>('completed');
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [retryingEventId, setRetryingEventId] = useState<string | null>(null);

  useModalA11y(qrOpen, () => setQrOpen(false), '.product-detail-modal');
  useModalA11y(statusModalOpen, () => !statusSaving && setStatusModalOpen(false), '.product-detail-modal');

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      if (!productId) return;
      setError('');
      try {
        setLoading(true);
        const [productRes, traceRes] = await Promise.allSettled([
          productApi.getById(productId),
          traceEventApi.getInternalTrace(productId),
        ]);

        if (!active) return;
        let populatedProduct: Product;
        if (productRes.status === 'fulfilled') {
          populatedProduct = productRes.value.data.product;
          setProduct(populatedProduct);
        } else {
          throw productRes.reason;
        }

        if (traceRes.status === 'fulfilled') {
          setTrace(traceRes.value.data);
        }

        const actorId = user?.userId || user?._id || '';
        const ownerId =
          !populatedProduct.created_by
            ? ''
            : typeof populatedProduct.created_by === 'string'
              ? populatedProduct.created_by
              : populatedProduct.created_by._id || populatedProduct.created_by.userId || '';
        const allowedInventory = Boolean(
          user &&
            (user.role === 'admin' ||
              user.role === 'manager' ||
              (user.role === 'farmer' && ownerId === actorId))
        );

        if (allowedInventory) {
          const inventoryRes = await productApi.getInventory(productId).catch(() => null);
          if (!active) return;
          if (inventoryRes?.data) {
            setTransactions(inventoryRes.data.transactions || []);
            const invProduct = inventoryRes.data.product;
            if (invProduct) {
              setProduct({
                ...populatedProduct,
                ...invProduct,
                farming_area:
                  typeof invProduct.farming_area === 'object' && invProduct.farming_area
                    ? invProduct.farming_area
                    : populatedProduct.farming_area,
                created_by:
                  typeof invProduct.created_by === 'object' && invProduct.created_by
                    ? invProduct.created_by
                    : populatedProduct.created_by,
              });
            }
          }
        } else {
          setTransactions([]);
        }
      } catch (err: any) {
        if (active) setError(err.message || 'Không tải được chi tiết lô.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadData();
    return () => {
      active = false;
    };
  }, [productId, user]);

  const currentUserId = user?.userId || user?._id || '';
  const productOwnerId =
    !product?.created_by
      ? ''
      : typeof product.created_by === 'string'
        ? product.created_by
        : product.created_by._id || product.created_by.userId || '';
  const canManageBatch = Boolean(
    user &&
      (user.role === 'admin' ||
        user.role === 'manager' ||
        (user.role === 'farmer' && productOwnerId === currentUserId))
  );
  const isLockedBatch = product?.status === 'completed' || product?.status === 'recalled';
  const allowedNextStatuses = useMemo(
    () => (product ? getAllowedStatusTransitions(product.status, user?.role) : []),
    [product, user?.role]
  );

  const events = useMemo<TraceEvent[]>(() => trace?.events || [], [trace]);

  const openStatusModal = () => {
    if (!allowedNextStatuses.length) return;
    setNextStatus(allowedNextStatuses[0]);
    setStatusReason('');
    setStatusError('');
    setStatusModalOpen(true);
  };

  const handleStatusSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!product) return;
    const reason = statusReason.trim();
    if (nextStatus === 'recalled' && reason.length < 10) {
      setStatusError('Lý do thu hồi cần rõ ràng hơn (tối thiểu 10 ký tự).');
      return;
    }
    if (reason.length < 3) {
      setStatusError('Vui lòng nhập lý do chuyển trạng thái (tối thiểu 3 ký tự).');
      return;
    }
    try {
      setStatusSaving(true);
      setStatusError('');
      const { data } = await productApi.updateStatus(product._id, {
        status: nextStatus,
        reason,
      });
      setProduct((current) =>
        current ? { ...current, ...data.product, farming_area: current.farming_area || data.product.farming_area } : data.product
      );
      const [traceRes, invRes] = await Promise.all([
        traceEventApi.getInternalTrace(product._id).catch(() => null),
        nextStatus === 'recalled'
          ? productApi.getInventory(product._id).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (traceRes?.data) setTrace(traceRes.data);
      if (invRes?.data) {
        setTransactions(invRes.data.transactions || []);
        if (invRes.data.product) {
          setProduct((current) =>
            current ? { ...current, ...invRes.data.product, farming_area: current.farming_area || invRes.data.product.farming_area } : invRes.data.product
          );
        }
      }
      setStatusModalOpen(false);
      setNotice(`Đã chuyển trạng thái lô sang “${statusLabel[nextStatus]}”.`);
    } catch (err: any) {
      setStatusError(err.message || 'Không thể cập nhật trạng thái lô.');
    } finally {
      setStatusSaving(false);
    }
  };

  const handleRetryBlockchain = async (eventId: string) => {
    if (retryingEventId) return;
    try {
      setRetryingEventId(eventId);
      setError('');
      const { data } = await traceEventApi.retry(eventId);
      setTrace((current) =>
        current
          ? {
              ...current,
              events: current.events.map((ev) => (ev._id === eventId ? data.traceEvent : ev)),
            }
          : current
      );
      if (data.traceEvent.onChainStatus === 'confirmed' && product) {
        const [refreshedProduct, refreshedTrace] = await Promise.all([
          productApi.getById(product._id).catch(() => null),
          traceEventApi.getInternalTrace(product._id).catch(() => null),
        ]);
        if (refreshedProduct?.data?.product) {
          setProduct(refreshedProduct.data.product);
        } else {
          setProduct((current) =>
            current ? { ...current, onChainBatchId: current.onChainBatchId || current._id } : current
          );
        }
        if (refreshedTrace?.data) setTrace(refreshedTrace.data);
      }
      setNotice(
        data.traceEvent.onChainStatus === 'confirmed'
          ? 'Đã đồng bộ sự kiện lên Blockchain thành công.'
          : 'Đã gửi lại yêu cầu đồng bộ Blockchain.'
      );
    } catch (err: any) {
      setError(err.message || 'Không thể ghi lại sự kiện lên Blockchain.');
    } finally {
      setRetryingEventId(null);
    }
  };
  const inventoryPercent = useMemo(() => {
    const initial = product?.initial_quantity || 0;
    const current = product?.current_quantity || 0;
    if (!initial) return 0;
    return Math.max(0, Math.min(100, Math.round((current / initial) * 100)));
  }, [product]);

  const handleAdjustment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!product || isLockedBatch) {
      setError('Không thể điều chỉnh tồn kho cho lô đã hoàn thành hoặc thu hồi.');
      return;
    }
    const parsedQuantity = Number(quantity);
    if (!parsedQuantity || parsedQuantity <= 0) {
      setError('Số lượng điều chỉnh phải lớn hơn 0.');
      return;
    }
    if (adjustType === 'OUT' && parsedQuantity > (product.current_quantity || 0)) {
      setError(`Số lượng xuất (${parsedQuantity}) vượt quá tồn kho hiện tại (${product.current_quantity || 0} ${product.unit || 'kg'}).`);
      return;
    }

    try {
      setSaving(true);
      setError('');
      setNotice('');
      const { data } = await productApi.adjustInventory(productId, {
        type: adjustType,
        quantity: parsedQuantity,
        note: note.trim() || undefined,
      });
      setProduct((current) =>
        current
          ? {
              ...current,
              ...data.product,
              farming_area:
                typeof data.product.farming_area === 'object' && data.product.farming_area
                  ? data.product.farming_area
                  : current.farming_area,
              created_by:
                typeof data.product.created_by === 'object' && data.product.created_by
                  ? data.product.created_by
                  : current.created_by,
            }
          : data.product
      );
      setTransactions((current) => [data.transaction, ...current]);
      setQuantity('');
      setNote('');
      setNotice('Đã cập nhật tồn kho cho lô.');
    } catch (err: any) {
      setError(err.message || 'Không thể điều chỉnh tồn kho.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="product-detail-state">
        <span className="product-detail-spinner" />
        <strong>Đang tải chi tiết lô...</strong>
      </div>
    );
  }

  if (error && !product) {
    return (
      <div className="product-detail-state product-detail-state--error">
        <strong>{error}</strong>
        <Link to="/products">Quay lại danh sách lô</Link>
      </div>
    );
  }

  if (!product) return null;

  const image = getImageUrl(product);

  return (
    <div className="product-detail-page">
      <header className="product-detail-hero">
        <div className="product-detail-hero__image">
          {image ? <img src={image} alt="" /> : <span>{product.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi'}</span>}
        </div>
        <div className="product-detail-hero__copy">
          <Link className="product-detail-back" to="/products">← Danh sách lô</Link>
          <div className="product-detail-title-row">
            <div>
              <p className="product-detail-eyebrow">{product.batch_code || product._id.slice(-8).toUpperCase()}</p>
              <h1>{product.name}</h1>
            </div>
            <span className={`product-detail-status is-${product.status}`}>{statusLabel[product.status]}</span>
          </div>
          <p>{product.description || 'Lô nông sản đang được quản lý trong hệ thống truy xuất AgriTrace.'}</p>
          <div className="product-detail-actions">
            {canManageBatch && !isLockedBatch && (
              <Link className="is-primary" to={`/add-event?product=${product._id}`}>Ghi nhật ký</Link>
            )}
            {canManageBatch && allowedNextStatuses.length > 0 && (
              <button type="button" onClick={openStatusModal}>Đổi trạng thái</button>
            )}
            {product.status !== 'draft' && (
              <>
                <button type="button" onClick={() => setQrOpen(true)}>Mã QR</button>
                <Link to={`/trace/${product.batch_code || product._id}`}>Trang truy xuất công khai</Link>
              </>
            )}
          </div>
        </div>
      </header>

      {qrOpen && (
        <div className="product-detail-modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setQrOpen(false)}>
          <section className="product-detail-modal product-detail-modal--small" role="dialog" aria-modal="true" aria-labelledby="pd-qr-title">
            <div className="product-detail-modal__head">
              <div>
                <h2 id="pd-qr-title">Mã QR truy xuất</h2>
                <p>{product.name}</p>
              </div>
              <button type="button" aria-label="Đóng" onClick={() => setQrOpen(false)}>×</button>
            </div>
            <div className="product-detail-qr-body">
              <QRCodeSVG value={`${window.location.origin}/trace/${product.batch_code || product._id}`} size={220} level="H" marginSize={2} />
              <code>{product.batch_code || product._id}</code>
              <div className="product-detail-qr-actions">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(`${window.location.origin}/trace/${product.batch_code || product._id}`)
                      .then(() => setNotice('Đã sao chép đường dẫn truy xuất công khai.'))
                      .catch(() => {});
                  }}
                >
                  Sao chép link
                </button>
                <Link to={`/trace/${product.batch_code || product._id}`}>Mở trang công khai</Link>
              </div>
            </div>
          </section>
        </div>
      )}

      {statusModalOpen && (
        <div className="product-detail-modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !statusSaving && setStatusModalOpen(false)}>
          <section className="product-detail-modal" role="dialog" aria-modal="true" aria-labelledby="pd-status-title">
            <div className="product-detail-modal__head">
              <div>
                <h2 id="pd-status-title">Cập nhật trạng thái lô</h2>
                <p>Trạng thái hiện tại: {statusLabel[product.status]}</p>
              </div>
              <button type="button" aria-label="Đóng" disabled={statusSaving} onClick={() => setStatusModalOpen(false)}>×</button>
            </div>
            <form className="product-detail-status-form" onSubmit={handleStatusSubmit}>
              {statusError && <div className="product-detail-alert is-error" role="alert">{statusError}</div>}
              <label>
                Trạng thái mới
                <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value as Product['status'])}>
                  {allowedNextStatuses.map((status) => (
                    <option key={status} value={status}>{statusLabel[status]}</option>
                  ))}
                </select>
              </label>
              <label>
                Lý do chuyển trạng thái *
                <textarea
                  rows={3}
                  required
                  minLength={nextStatus === 'recalled' ? 10 : 3}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder={nextStatus === 'recalled' ? 'Mô tả rõ nguyên nhân thu hồi (tối thiểu 10 ký tự)...' : 'Ghi chú lý do chuyển trạng thái...'}
                />
              </label>
              <footer>
                <button type="button" disabled={statusSaving} onClick={() => setStatusModalOpen(false)}>Hủy</button>
                <button type="submit" className={nextStatus === 'recalled' ? 'is-danger' : 'is-primary'} disabled={statusSaving}>
                  {statusSaving ? 'Đang cập nhật...' : 'Xác nhận đổi trạng thái'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {(error || notice) && (
        <div className={`product-detail-alert ${error ? 'is-error' : 'is-success'}`}>
          {error || notice}
          <button type="button" aria-label="Đóng thông báo" onClick={() => { setError(''); setNotice(''); }}>×</button>
        </div>
      )}

      <section className="product-detail-kpis" aria-label="Chỉ số lô">
        <article><span>Tồn hiện tại</span><strong>{formatNumber(product.current_quantity)} {product.unit || 'kg'}</strong></article>
        <article><span>Tồn ban đầu</span><strong>{formatNumber(product.initial_quantity)} {product.unit || 'kg'}</strong></article>
        <article><span>Nhật ký</span><strong>{events.length}</strong></article>
        <article><span>Blockchain</span><strong>{product.onChainBatchId ? 'Đã xác thực' : 'Chờ đồng bộ'}</strong></article>
      </section>

      <div className="product-detail-tabs" role="tablist" aria-label="Nội dung chi tiết lô">
        <button role="tab" aria-selected={activeTab === 'overview'} className={activeTab === 'overview' ? 'is-active' : ''} onClick={() => setActiveTab('overview')} type="button">Tổng quan</button>
        <button role="tab" aria-selected={activeTab === 'inventory'} className={activeTab === 'inventory' ? 'is-active' : ''} onClick={() => setActiveTab('inventory')} type="button">Tồn kho</button>
        <button role="tab" aria-selected={activeTab === 'timeline'} className={activeTab === 'timeline' ? 'is-active' : ''} onClick={() => setActiveTab('timeline')} type="button">Nhật ký</button>
      </div>

      {activeTab === 'overview' && (
        <section className="product-detail-grid">
          <article className="product-detail-panel">
            <h2>Thông tin sản xuất</h2>
            <dl className="product-detail-list">
              <div><dt>Danh mục</dt><dd>{product.category || (product.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi')}</dd></div>
              <div><dt>Loại lô</dt><dd>{product.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi'}</dd></div>
              <div><dt>Vùng trồng</dt><dd>{getAreaName(product)}</dd></div>
              <div><dt>Thời gian canh tác</dt><dd>{formatCultivationTime(product.cultivation_time)}</dd></div>
              <div><dt>Ngày tạo</dt><dd>{formatDateTime(product.createdAt)}</dd></div>
              <div><dt>Cập nhật cuối</dt><dd>{formatDateTime(product.updatedAt)}</dd></div>
            </dl>
          </article>
          <article className="product-detail-panel">
            <h2>Tình trạng tồn kho</h2>
            <div className="product-detail-meter">
              <span style={{ width: `${inventoryPercent}%` }} />
            </div>
            <p className="product-detail-muted">
              Còn {inventoryPercent}% so với số lượng ban đầu. Các thay đổi tồn kho được ghi lại ở tab Tồn kho.
            </p>
          </article>
        </section>
      )}

      {activeTab === 'inventory' && (
        <section className="product-detail-grid product-detail-grid--inventory">
          {canManageBatch && !isLockedBatch ? (
            <form className="product-detail-panel product-detail-adjust" onSubmit={handleAdjustment}>
              <h2>Điều chỉnh tồn kho</h2>
              <div className="product-detail-segment">
                <button type="button" className={adjustType === 'IN' ? 'is-active' : ''} onClick={() => setAdjustType('IN')}>Nhập vào</button>
                <button type="button" className={adjustType === 'OUT' ? 'is-active' : ''} onClick={() => setAdjustType('OUT')}>Xuất ra</button>
              </div>
              <label>Số lượng
                <input min="0.000001" step="0.000001" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
              </label>
              <label>Ghi chú
                <textarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: hao hụt sau kiểm kê, nhập bổ sung sau phân loại..." />
              </label>
              <button disabled={saving} type="submit">{saving ? 'Đang lưu...' : 'Cập nhật tồn kho'}</button>
            </form>
          ) : (
            <article className="product-detail-panel">
              <h2>Điều chỉnh tồn kho</h2>
              <div className="product-detail-empty">
                {isLockedBatch
                  ? 'Lô đã hoàn thành hoặc thu hồi nên không thể điều chỉnh tồn kho.'
                  : 'Chỉ chủ lô nông sản hoặc quản lý mới có quyền xem và điều chỉnh tồn kho chi tiết.'}
              </div>
            </article>
          )}

          <article className="product-detail-panel">
            <h2>Lịch sử tồn kho</h2>
            {!canManageBatch ? (
              <div className="product-detail-empty">Lịch sử tồn kho chi tiết chỉ hiển thị với chủ lô hoặc quản lý.</div>
            ) : !transactions.length ? (
              <div className="product-detail-empty">Chưa có giao dịch tồn kho.</div>
            ) : (
              <div className="product-detail-transactions">
                {transactions.map((item) => (
                  <div key={item._id}>
                    <span className={`product-detail-transaction-type ${item.type.includes('OUT') || item.type === 'RECALL_OUT' ? 'is-out' : 'is-in'}`}>
                      {transactionLabel[item.type] || item.type}
                    </span>
                    <strong>{formatNumber(item.quantity)} {item.unit}</strong>
                    <small>{formatNumber(item.balance_before)} → {formatNumber(item.balance_after)} {item.unit}</small>
                    <p>{item.note || 'Không có ghi chú'}</p>
                    <time>{formatDateTime(item.occurred_at || item.createdAt)}</time>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>
      )}

      {activeTab === 'timeline' && (
        <section className="product-detail-panel">
          <div className="product-detail-panel-head">
            <h2>Nhật ký truy xuất</h2>
            {canManageBatch && !isLockedBatch && (
              <Link to={`/add-event?product=${product._id}`}>Thêm sự kiện</Link>
            )}
          </div>
          {!events.length ? (
            <div className="product-detail-empty">Chưa có sự kiện truy xuất cho lô này.</div>
          ) : (
            <div className="product-detail-timeline">
              {events.map((event) => {
                const detailEntries =
                  event.details && typeof event.details === 'object'
                    ? Object.entries(event.details).filter(
                        ([key, val]) =>
                          !hiddenDetailKeys.has(key) && !isHiddenDetailValue(val)
                      )
                    : [];
                const canRetry =
                  canManageBatch &&
                  event.eventType !== 'STATUS_UPDATE' &&
                  (event.onChainStatus === 'failed' || event.onChainStatus === 'skipped');
                return (
                  <article key={event._id}>
                    <span className="product-detail-timeline__tag">{eventLabel[event.eventType] || event.eventType}</span>
                    <div className="product-detail-timeline__body">
                      <div className="product-detail-timeline__top">
                        <h3>{event.description}</h3>
                        <time>{formatDateTime(event.createdAt)}</time>
                      </div>
                      {detailEntries.length > 0 && (
                        <div className="product-detail-details">
                          {detailEntries.map(([key, value]) => (
                            <span key={key}>
                              <strong>{detailKeyLabels[key] || key}:</strong>{' '}
                              {formatDetailValue(key, value)}
                            </span>
                          ))}
                        </div>
                      )}
                      <TraceEventMedia images={event.images} videos={event.videos} />
                      <div className="product-detail-timeline__foot">
                        <BlockchainBadge status={event.onChainStatus} txHash={event.txHash} />
                        {canRetry && (
                          <button
                            type="button"
                            className="product-detail-retry"
                            disabled={retryingEventId === event._id}
                            onClick={() => void handleRetryBlockchain(event._id)}
                          >
                            {retryingEventId === event._id ? 'Đang gửi...' : 'Ghi lại Blockchain'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default ProductDetailPage;
