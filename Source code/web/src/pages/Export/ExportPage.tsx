import React, { useEffect, useMemo, useState } from 'react';
import { productApi } from '../../core/api/product.api';
import { exportApi, downloadBlob } from '../../core/api/export.api';
import { useAuth } from '../../core/hooks/useAuth';
import type { Product } from '../../core/types';
import './ExportPage.css';

const TypeIcon: React.FC<{ type: Product['type'] }> = ({ type }) =>
  type === 'Plant' ? (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21V11" />
      <path d="M12 13C7 13 4 9.5 4 5c4.5 0 8 2.5 8 8Z" />
      <path d="M12 11c0-4.5 3.5-7 8-7 0 4.5-3 7-8 7Z" />
    </svg>
  ) : (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 10c0-2.5 2-4 5-4h4c3 0 5 1.5 5 4v5a2 2 0 0 1-2 2h-1v3h-2v-3H10v3H8v-3H7a2 2 0 0 1-2-2v-5Z" />
    </svg>
  );

const MAX_BATCH_QR = 100;
const statusLabel: Record<Product['status'], string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Hoàn tất',
  recalled: 'Đã thu hồi',
};

const safeFilenamePart = (value: string) =>
  value
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'lo-hang';

const ExportPage: React.FC = () => {
  const { user } = useAuth();
  const isConsumer = user?.role === 'consumer';
  const isFarmer = user?.role === 'farmer';
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Product['status']>('all');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    setError('');
    setSelected([]);
    (isFarmer ? productApi.getMine() : productApi.getAll())
      .then(({ data }) => {
        if (!cancelled) setProducts(data.products || []);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          setError('Không thể tải danh sách lô. Vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isFarmer, reloadCount]);

  const handleExport = async (type: string, product?: Product) => {
    const productId = product?._id;
    const key = type + (productId || '');
    const codePart = product ? safeFilenamePart(product.batch_code || product.name || product._id) : '';
    setExporting(key);
    setError('');
    setSuccess('');
    try {
      let blob: Blob;
      let filename: string;
      if (type === 'product-pdf' && productId) {
        blob = (await exportApi.getProductPdf(productId)).data;
        filename = `ho-so-${codePart}.pdf`;
      } else if (type === 'timeline-pdf' && productId) {
        blob = (await exportApi.getTimelinePdf(productId)).data;
        filename = `nhat-ky-${codePart}.pdf`;
      } else if (type === 'qr' && productId) {
        blob = (await exportApi.getQrCode(productId)).data;
        filename = `qr-${codePart}.png`;
      } else if (type === 'products-excel') {
        blob = (
          await exportApi.getProductsExcel(
            statusFilter !== 'all' ? { status: statusFilter } : undefined
          )
        ).data;
        filename = `danh-sach-lo-${statusFilter !== 'all' ? `${statusFilter}-` : ''}${new Date().toISOString().slice(0, 10)}.xlsx`;
      } else if (type === 'qr-batch' && selected.length) {
        blob = (await exportApi.getQrCodesBatch(selected.slice(0, MAX_BATCH_QR))).data;
        filename = 'bo-ma-qr.pdf';
      } else {
        setError('Vui lòng chọn ít nhất một lô nông sản.');
        return;
      }
      downloadBlob(blob, filename);
      setSuccess(`Đã tải xuống ${filename}`);
    } catch (err: any) {
      setError(err.message || 'Không thể xuất tệp. Vui lòng thử lại.');
    } finally {
      setExporting('');
    }
  };

  const toggle = (id: string) =>
    setSelected((value) => {
      if (value.includes(id)) return value.filter((item) => item !== id);
      if (value.length >= MAX_BATCH_QR) {
        setError(`Chỉ có thể chọn tối đa ${MAX_BATCH_QR} lô trong một lần xuất bộ mã QR.`);
        return value;
      }
      return [...value, id];
    });

  const filteredProducts = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    return products.filter((product) => {
      if (statusFilter !== 'all' && product.status !== statusFilter) return false;
      if (!keyword) return true;
      const hay = `${product.name} ${product.batch_code || ''} ${product.category || ''} ${product.origin || ''}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [products, search, statusFilter]);

  const qrEligibleProducts = useMemo(
    () => filteredProducts.filter((item) => item.status !== 'draft'),
    [filteredProducts]
  );

  const selectableCount = Math.min(qrEligibleProducts.length, MAX_BATCH_QR);
  const allSelected =
    selectableCount > 0 &&
    qrEligibleProducts.slice(0, MAX_BATCH_QR).every((item) => selected.includes(item._id));

  const toggleSelectAll = () => {
    const targetIds = qrEligibleProducts.slice(0, MAX_BATCH_QR).map((item) => item._id);
    if (allSelected) {
      setSelected((current) => current.filter((id) => !targetIds.includes(id)));
      return;
    }
    if (qrEligibleProducts.length > MAX_BATCH_QR) {
      setError(`Đã chọn ${MAX_BATCH_QR} lô đầu tiên (giới hạn tối đa mỗi tệp PDF).`);
    }
    setSelected(Array.from(new Set([...selected, ...targetIds])).slice(0, MAX_BATCH_QR));
  };

  return (
    <div className="export-page">
      <header className="export-heading">
        <div>
          <span>TRUNG TÂM TÀI LIỆU</span>
          <h1>Xuất báo cáo</h1>
          <p>Tạo hồ sơ truy xuất, bảng dữ liệu và bộ mã QR sẵn sàng chia sẻ.</p>
        </div>
      </header>

      {error && (
        <div className="export-notice is-error" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button>
        </div>
      )}
      {success && (
        <div className="export-notice is-success" role="status">
          <span>✓ {success}</span>
          <button type="button" aria-label="Đóng thông báo thành công" onClick={() => setSuccess('')}>×</button>
        </div>
      )}

      {!isConsumer && (
        <section className="export-actions">
          <article>
            <span className="export-action-icon is-excel">X</span>
            <div>
              <small>DỮ LIỆU TỔNG HỢP</small>
              <h2>Danh sách lô Excel</h2>
              <p>Xuất toàn bộ thông tin lô để thống kê và đối soát.</p>
            </div>
            <button
              type="button"
              onClick={() => void handleExport('products-excel')}
              disabled={!!exporting || loading || loadFailed || !products.length}
            >
              {exporting === 'products-excel' ? 'Đang tạo...' : 'Tải Excel'}
            </button>
          </article>
          <article>
            <span className="export-action-icon is-qr">⌗</span>
            <div>
              <small>IN ẤN NHANH</small>
              <h2>Bộ mã QR</h2>
              <p>Gộp mã QR của tối đa {MAX_BATCH_QR} lô đã chọn vào một tệp PDF.</p>
            </div>
            <button
              type="button"
              onClick={() => void handleExport('qr-batch')}
              disabled={!!exporting || loading || loadFailed || !selected.length}
            >
              {exporting === 'qr-batch' ? 'Đang tạo...' : `Xuất ${selected.length} mã QR`}
            </button>
          </article>
        </section>
      )}

      <section className="export-list">
        <div className="export-list-head">
          <div>
            <span>DANH SÁCH DỮ LIỆU</span>
            <h2>{isConsumer ? 'Hồ sơ truy xuất các lô' : 'Chọn lô cần xuất'}</h2>
          </div>
          <div className="export-list-controls">
            <input
              type="search"
              className="export-filter-input"
              aria-label="Tìm kiếm lô nông sản"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên lô, mã lô, xuất xứ..."
            />
            <select
              aria-label="Lọc theo trạng thái lô"
              className="export-filter-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | Product['status'])}
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="active">Đang theo dõi</option>
              <option value="completed">Hoàn tất</option>
              {!isConsumer && <option value="draft">Bản nháp</option>}
              <option value="recalled">Đã thu hồi</option>
            </select>
            {!isConsumer && (
              <button
                type="button"
                className="export-select-all"
                disabled={loading || loadFailed || !qrEligibleProducts.length}
                onClick={toggleSelectAll}
              >
                {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="export-empty">Đang tải danh sách...</div>
        ) : loadFailed ? (
          <div className="export-empty">
            Không tải được danh sách lô.{' '}
            <button type="button" onClick={() => setReloadCount((count) => count + 1)}>Thử lại</button>
          </div>
        ) : !products.length ? (
          <div className="export-empty">Chưa có lô nông sản để xuất.</div>
        ) : !filteredProducts.length ? (
          <div className="export-empty">Không tìm thấy lô nào khớp với bộ lọc hiện tại.</div>
        ) : (
          <>
            <div className="export-table-wrap">
              <table>
                <thead>
                  <tr>
                    {!isConsumer && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả lô đủ điều kiện xuất QR"
                          checked={allSelected}
                          disabled={!qrEligibleProducts.length}
                          onChange={toggleSelectAll}
                        />
                      </th>
                    )}
                    <th>Lô nông sản</th>
                    <th>Danh mục</th>
                    <th>Trạng thái</th>
                    <th>Tệp riêng lẻ</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProducts.map((product) => {
                    const isDraft = product.status === 'draft';
                    return (
                    <tr key={product._id} className={selected.includes(product._id) ? 'is-selected' : ''}>
                      {!isConsumer && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Chọn lô ${product.name}`}
                            checked={selected.includes(product._id)}
                            disabled={isDraft}
                            title={isDraft ? 'Kích hoạt lô trước khi xuất mã QR công khai' : undefined}
                            onChange={() => toggle(product._id)}
                          />
                        </td>
                      )}
                      <td>
                        <div className="export-product">
                          <span><TypeIcon type={product.type} /></span>
                          <div>
                            <strong>{product.name}</strong>
                            <small>{product.batch_code ? `${product.batch_code} · ` : ''}{product.origin}</small>
                          </div>
                        </div>
                      </td>
                      <td>{product.category}</td>
                      <td>
                        <span className={`export-status status-${product.status}`}>
                          {statusLabel[product.status] || product.status}
                        </span>
                      </td>
                      <td>
                        <div className="export-row-actions">
                          <button type="button" onClick={() => void handleExport('product-pdf', product)} disabled={!!exporting}>
                            {exporting === `product-pdf${product._id}` ? 'Đang xuất...' : 'Hồ sơ PDF'}
                          </button>
                          <button type="button" onClick={() => void handleExport('timeline-pdf', product)} disabled={!!exporting}>
                            {exporting === `timeline-pdf${product._id}` ? 'Đang xuất...' : 'Nhật ký'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExport('qr', product)}
                            disabled={!!exporting || isDraft}
                            title={isDraft ? 'Lô bản nháp chưa có mã QR công khai' : undefined}
                          >
                            {exporting === `qr${product._id}` ? '...' : 'QR'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="export-mobile-cards">
              {filteredProducts.map((product) => {
                const isDraft = product.status === 'draft';
                return (
                <article key={product._id} className={`export-mobile-card ${selected.includes(product._id) ? 'is-selected' : ''}`}>
                  <div className="export-mobile-card__top">
                    {!isConsumer && (
                      <input
                        type="checkbox"
                        aria-label={`Chọn lô ${product.name}`}
                        checked={selected.includes(product._id)}
                        disabled={isDraft}
                        title={isDraft ? 'Kích hoạt lô trước khi xuất mã QR công khai' : undefined}
                        onChange={() => toggle(product._id)}
                      />
                    )}
                    <div className="export-mobile-card__info">
                      <strong>{product.name}</strong>
                      <small>{product.batch_code ? `${product.batch_code} · ` : ''}{product.category}</small>
                    </div>
                    <span className={`export-status status-${product.status}`}>
                      {statusLabel[product.status] || product.status}
                    </span>
                  </div>
                  <div className="export-row-actions">
                    <button type="button" onClick={() => void handleExport('product-pdf', product)} disabled={!!exporting}>
                      {exporting === `product-pdf${product._id}` ? 'Đang xuất...' : 'Hồ sơ PDF'}
                    </button>
                    <button type="button" onClick={() => void handleExport('timeline-pdf', product)} disabled={!!exporting}>
                      {exporting === `timeline-pdf${product._id}` ? 'Đang xuất...' : 'Nhật ký'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('qr', product)}
                      disabled={!!exporting || isDraft}
                      title={isDraft ? 'Lô bản nháp chưa có mã QR công khai' : undefined}
                    >
                      {exporting === `qr${product._id}` ? '...' : 'Mã QR'}
                    </button>
                  </div>
                </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default ExportPage;
