import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { certificationApi } from '../../core/api/certification.api';
import { farmingAreaApi } from '../../core/api/farmingArea.api';
import { productApi } from '../../core/api/product.api';
import { qualityInspectionApi } from '../../core/api/qualityInspection.api';
import { supplyChainApi } from '../../core/api/supplyChain.api';
import { useAuth } from '../../core/hooks/useAuth';
import type { Product, QualityInspection, SupplyChainRecord } from '../../core/types';
import type { Certification } from '../../core/api/certification.api';
import './OverviewPage.css';

type OverviewData = {
  products: Product[];
  certifications: Certification[];
  inspections: QualityInspection[];
  records: SupplyChainRecord[];
};

const statusLabel: Record<Product['status'], string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Hoàn thành',
  recalled: 'Thu hồi',
};

const formatDate = (value?: string) => {
  if (!value) return 'Chưa cập nhật';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('vi-VN');
};

const daysUntil = (value?: string) => {
  if (!value) return Number.POSITIVE_INFINITY;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(value);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
};

const productName = (recordProduct: SupplyChainRecord['product']) =>
  typeof recordProduct === 'string' ? 'Lô liên quan' : recordProduct.name;

const productChartColors = ['#138a56', '#2563eb', '#f59e0b', '#0f766e', '#dc2626', '#7c3aed', '#64748b'];

const OverviewPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<OverviewData>({
    products: [],
    certifications: [],
    inspections: [],
    records: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [productChartFilter, setProductChartFilter] = useState('all');

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      setLoading(true);
      setError('');
      const isFarmer = user?.role === 'farmer';
      const currentUserId = user?._id || user?.userId || '';
      const [productsRes, certsRes, inspectionsRes, recordsRes, areasRes] = await Promise.allSettled([
        isFarmer ? productApi.getMine() : productApi.getAll(),
        certificationApi.getAll(),
        qualityInspectionApi.getAll(),
        supplyChainApi.getRecords(),
        isFarmer ? farmingAreaApi.getMyAreas() : Promise.resolve({ data: { farmingAreas: [] } }),
      ]);

      if (!mounted) return;
      if ([productsRes, certsRes, inspectionsRes, recordsRes].every((result) => result.status === 'rejected')) {
        setError('Không tải được dữ liệu tổng quan. Vui lòng thử lại.');
        setLoading(false);
        return;
      }

      const loadedProducts = productsRes.status === 'fulfilled' ? productsRes.value.data.products || [] : [];
      const ownedIds = new Set(loadedProducts.map((item) => item._id));
      const ownedAreaIds = new Set(
        areasRes.status === 'fulfilled'
          ? (areasRes.value.data.farmingAreas || []).map((area: { _id: string }) => area._id)
          : []
      );
      const allCerts = certsRes.status === 'fulfilled' ? certsRes.value.data.certifications || [] : [];
      const scopedCerts = isFarmer
        ? allCerts.filter((cert) => {
            const areaId = typeof cert.farming_area === 'string' ? cert.farming_area : cert.farming_area?._id;
            const holderId = typeof (cert as any).holder === 'string' ? (cert as any).holder : (cert as any).holder?._id;
            return (areaId && ownedAreaIds.has(areaId)) || (currentUserId && holderId === currentUserId);
          })
        : allCerts;
      const allInspections = inspectionsRes.status === 'fulfilled' ? inspectionsRes.value.data.inspections || [] : [];
      const scopedInspections = isFarmer
        ? allInspections.filter((insp) => {
            const pId = typeof insp.product === 'string' ? insp.product : insp.product?._id;
            return pId ? ownedIds.has(pId) : false;
          })
        : allInspections;
      const allRecords = recordsRes.status === 'fulfilled' ? recordsRes.value.data.records || [] : [];
      const scopedRecords = isFarmer
        ? allRecords.filter((rec) => {
            const pId = typeof rec.product === 'string' ? rec.product : rec.product?._id;
            return pId ? ownedIds.has(pId) : false;
          })
        : allRecords;

      setData({
        products: loadedProducts,
        certifications: scopedCerts,
        inspections: scopedInspections,
        records: scopedRecords,
      });
      setLoading(false);
    };

    void load();
    return () => {
      mounted = false;
    };
  }, [retryCount, user?.role, user?._id, user?.userId]);

  const metrics = useMemo(() => {
    const active = data.products.filter((item) => item.status === 'active').length;
    const completed = data.products.filter((item) => item.status === 'completed').length;
    const verified = data.products.filter((item) => item.onChainBatchId).length;
    const failedInspections = data.inspections.filter((item) => item.result === 'failed').length;
    return {
      totalProducts: data.products.length,
      active,
      completed,
      verified,
      verificationRate: data.products.length ? Math.round((verified / data.products.length) * 100) : 0,
      failedInspections,
    };
  }, [data]);

  const statusDistribution = useMemo(() => {
    const keys = (Object.keys(statusLabel) as Product['status'][]).filter(
      (status) => !(user?.role === 'consumer' && status === 'draft')
    );
    return keys.map((status) => ({
      status,
      label: statusLabel[status],
      count: data.products.filter((item) => item.status === status).length,
    }));
  }, [data.products, user?.role]);

  const urgentItems = useMemo(() => {
    const isConsumer = user?.role === 'consumer';
    const recalledProducts = data.products.filter((item) => item.status === 'recalled');
    const lowInventory = isConsumer
      ? []
      : data.products.filter((item) => {
          const initial = item.initial_quantity || 0;
          const current = item.current_quantity || 0;
          return item.status === 'active' && initial > 0 && current / initial <= 0.2;
        });
    const expiringOrExpiredCerts = data.certifications.filter((item) => {
      if (item.status === 'revoked') return false;
      const days = daysUntil(item.expiry_date);
      return item.status === 'expired' || days <= 30;
    });
    const failedInspections = data.inspections.filter((item) => item.result === 'failed');
    const activeRecalls = data.records.filter(
      (item) => item.operation_type === 'RECALL' && !['COMPLETED', 'CANCELLED'].includes(item.status)
    );

    return [
      ...recalledProducts.slice(0, 2).map((item) => ({
        tone: 'danger',
        title: `Lô "${item.name}" đã thu hồi`,
        detail: 'Sản phẩm đang ở trạng thái thu hồi, cần kiểm tra nguồn gốc trước khi sử dụng',
        to: isConsumer ? `/trace/${item._id}` : `/products/${item._id}`,
      })),
      ...failedInspections.slice(0, 2).map((item) => ({
        tone: 'danger',
        title: `Kiểm nghiệm ${item.report_number} không đạt`,
        detail: item.summary || 'Cần xem lại chỉ tiêu kiểm nghiệm',
        to: '/quality-inspections',
      })),
      ...activeRecalls.slice(0, 2).map((item) => ({
        tone: 'danger',
        title: item.title || 'Lô đang thu hồi',
        detail: item.recall_reason || productName(item.product),
        to: '/supply-chain',
      })),
      ...lowInventory.slice(0, 2).map((item) => ({
        tone: 'warning',
        title: `${item.name} sắp hết tồn`,
        detail: `Còn ${item.current_quantity || 0} ${item.unit || 'kg'} trong kho`,
        to: `/products/${item._id}`,
      })),
      ...expiringOrExpiredCerts.slice(0, 2).map((item) => {
        const days = daysUntil(item.expiry_date);
        const expired = item.status === 'expired' || days < 0;
        return {
          tone: expired ? 'danger' : 'warning',
          title: `${item.name} ${expired ? 'đã hết hạn' : 'sắp hết hạn'}`,
          detail: `${expired ? 'Đã hết hạn' : 'Hết hạn'} ngày ${formatDate(item.expiry_date)}`,
          to: '/certifications',
        };
      }),
    ].slice(0, 5);
  }, [data, user?.role]);

  const recentProducts = useMemo(() => {
    return [...data.products]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
      .slice(0, 5);
  }, [data.products]);

  const recentRecords = useMemo(() => {
    return [...data.records]
      .sort((a, b) => new Date(b.occurred_at || b.createdAt).getTime() - new Date(a.occurred_at || a.createdAt).getTime())
      .slice(0, 4);
  }, [data.records]);

  const weeklyActivity = useMemo(() => {
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      const count = data.products.filter((item) => {
        const updated = new Date(item.updatedAt || item.createdAt);
        return updated.getFullYear() === date.getFullYear()
          && updated.getMonth() === date.getMonth()
          && updated.getDate() === date.getDate();
      }).length;
      return {
        label: date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
        count,
      };
    });
  }, [data.products]);

  const maxActivity = Math.max(1, ...weeklyActivity.map((item) => item.count));

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(data.products.map((item) => item.category).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, 'vi')
    );
  }, [data.products]);

  const productChartOptions = useMemo(() => [
    { value: 'all', label: 'Tất cả loại sản phẩm' },
    { value: 'type:Plant', label: 'Cây trồng' },
    { value: 'type:Animal', label: 'Vật nuôi' },
    ...categoryOptions.map((category) => ({ value: `category:${category}`, label: category })),
  ], [categoryOptions]);

  const productChartData = useMemo(() => {
    if (productChartFilter === 'all') {
      return [
        { label: 'Cây trồng', count: data.products.filter((item) => item.type === 'Plant').length },
        { label: 'Vật nuôi', count: data.products.filter((item) => item.type === 'Animal').length },
      ];
    }

    if (productChartFilter.startsWith('type:')) {
      const selectedType = productChartFilter.replace('type:', '') as Product['type'];
      const scoped = data.products.filter((item) => item.type === selectedType);
      const categories = Array.from(new Set(scoped.map((item) => item.category || 'Chưa phân loại')));
      return categories.map((category, index) => ({
        label: category,
        count: scoped.filter((item) => (item.category || 'Chưa phân loại') === category).length,
      }));
    }

    const selectedCategory = productChartFilter.replace('category:', '');
    const scoped = data.products.filter((item) => item.category === selectedCategory);
    return (Object.keys(statusLabel) as Product['status'][]).map((status) => ({
      label: statusLabel[status],
      count: scoped.filter((item) => item.status === status).length,
    }));
  }, [data.products, productChartFilter]);

  const productChartTotal = productChartData.reduce((sum, item) => sum + item.count, 0);
  const donutCircumference = 100;
  let donutOffset = 0;

  if (loading) {
    return (
      <div className="overview-state">
        <span className="overview-spinner" />
        <strong>Đang tải tổng quan...</strong>
      </div>
    );
  }

  if (error) {
    return (
      <div className="overview-state" role="alert">
        <strong>{error}</strong>
        <button type="button" onClick={() => setRetryCount((count) => count + 1)}>Tải lại dữ liệu</button>
      </div>
    );
  }

  const isConsumer = user?.role === 'consumer';
  const isFarmer = user?.role === 'farmer';

  return (
    <div className="overview-page">
      <header className="overview-hero overview-hero--clean">
        <div className="overview-hero__content">
          <div>
            <p className="overview-eyebrow">
              {isConsumer ? 'Không gian tra cứu' : isFarmer ? 'Không gian nông hộ' : 'Bảng điều hành'}
            </p>
            <h1>Tổng quan truy xuất</h1>
            <p>
              {isConsumer
                ? 'Tra cứu nguồn gốc lô nông sản, chứng nhận vùng trồng, kết quả kiểm nghiệm và hành trình chuỗi cung ứng.'
                : isFarmer
                  ? 'Theo dõi các lô nông sản bạn đang quản lý, cập nhật nhật ký canh tác và tiến độ xác thực.'
                  : 'Theo dõi sức khỏe mùa vụ, chất lượng kiểm nghiệm và hành trình nông sản trong một không gian vận hành thống nhất.'}
            </p>
          </div>
          <div className="overview-hero__actions">
            <Link to="/products">{isConsumer ? 'Xem lô nông sản' : 'Quản lý lô'}</Link>
            {!isConsumer && <Link to="/add-event">Ghi nhật ký</Link>}
            {isConsumer && <Link to="/trace">Tra cứu mã QR</Link>}
          </div>
        </div>
      </header>

      <section className="overview-metrics" aria-label="Chỉ số chính">
        <Link className="overview-metric-card" to="/products">
          <span>{isFarmer ? 'Lô của bạn' : 'Tổng số lô'}</span>
          <strong>{metrics.totalProducts}</strong>
          <small>{metrics.active} lô đang theo dõi</small>
        </Link>
        <Link className="overview-metric-card" to="/products?status=completed">
          <span>Đã hoàn thành</span>
          <strong>{metrics.completed}</strong>
          <small>Sẵn sàng phân phối hoặc lưu hồ sơ</small>
        </Link>
        <Link className="overview-metric-card" to="/products?chain=verified">
          <span>Xác thực blockchain</span>
          <strong>{metrics.verificationRate}%</strong>
          <small>{metrics.verified} lô đã có mã on-chain</small>
        </Link>
        <Link className={`overview-metric-card${metrics.failedInspections ? ' has-risk' : ''}`} to="/quality-inspections">
          <span>Kiểm nghiệm lỗi</span>
          <strong>{metrics.failedInspections}</strong>
          <small>
            {metrics.failedInspections
              ? isConsumer ? 'Xem chi tiết kiểm nghiệm' : 'Cần xử lý ngay'
              : 'Không có phiếu không đạt'}
          </small>
        </Link>
      </section>

      <section className="overview-layout">
        <article className="overview-panel overview-panel--wide">
          <div className="overview-panel-head">
            <div>
              <span>Hoạt động 7 ngày</span>
              <h2>Cập nhật lô gần đây</h2>
            </div>
          </div>
          <div className="overview-bars" aria-label="Biểu đồ cập nhật trong 7 ngày">
            {weeklyActivity.map((item) => (
              <div key={item.label}>
                <strong>{item.count}</strong>
                <span
                  className={item.count === 0 ? 'is-empty' : ''}
                  style={{ height: `${item.count === 0 ? 12 : Math.max(18, (item.count / maxActivity) * 100)}%` }}
                />
                <small>{item.label}</small>
              </div>
            ))}
          </div>
        </article>

        <article className="overview-panel overview-product-chart">
          <div className="overview-panel-head">
            <div>
              <span>Cơ cấu sản phẩm</span>
              <h2>Loại & danh mục</h2>
            </div>
            <select
              aria-label="Chọn dữ liệu biểu đồ sản phẩm"
              value={productChartFilter}
              onChange={(event) => setProductChartFilter(event.target.value)}
            >
              {productChartOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
          <div className="overview-donut-wrap">
            <div className="overview-donut" role="img" aria-label="Biểu đồ tròn cơ cấu sản phẩm">
              <svg viewBox="0 0 42 42" aria-hidden="true">
                <circle className="overview-donut__track" cx="21" cy="21" r="15.9155" />
                {productChartTotal > 0 && productChartData
                  .map((item, colorIndex) => ({ ...item, colorIndex }))
                  .filter((item) => item.count > 0)
                  .map((item) => {
                    const value = (item.count / productChartTotal) * donutCircumference;
                    const segment = (
                      <circle
                        className="overview-donut__segment"
                        cx="21"
                        cy="21"
                        key={item.label}
                        r="15.9155"
                        stroke={productChartColors[item.colorIndex % productChartColors.length]}
                        strokeDasharray={`${value} ${donutCircumference - value}`}
                        strokeDashoffset={-donutOffset}
                      />
                    );
                    donutOffset += value;
                    return segment;
                  })}
              </svg>
              <div>
                <strong>{productChartTotal}</strong>
                <span>lô</span>
              </div>
            </div>
            <div className="overview-donut-legend">
              {productChartData.map((item, index) => {
                const percent = productChartTotal ? Math.round((item.count / productChartTotal) * 100) : 0;
                return (
                  <div key={item.label}>
                    <i style={{ background: productChartColors[index % productChartColors.length] }} />
                    <span>{item.label}</span>
                    <strong>{item.count} lô</strong>
                    <small>{percent}%</small>
                  </div>
                );
              })}
              {!productChartData.length && <div className="overview-empty">Chưa có dữ liệu sản phẩm.</div>}
            </div>
          </div>
        </article>
      </section>

      <section className="overview-panel">
        <div className="overview-panel-head">
          <div>
            <span>Tình trạng lô</span>
            <h2>Phân bố trạng thái</h2>
          </div>
        </div>
        <div className="overview-status-list overview-status-list--grid">
          {statusDistribution.map((item) => {
            const percent = data.products.length ? Math.round((item.count / data.products.length) * 100) : 0;
            return (
              <div key={item.status}>
                <div><strong>{item.label}</strong><span>{item.count}</span></div>
                <i><b style={{ width: `${percent}%` }} /></i>
              </div>
            );
          })}
        </div>
      </section>

      <section className="overview-layout overview-layout--bottom">
        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <span>{user?.role === 'consumer' ? 'Lưu ý chất lượng' : 'Cần chú ý'}</span>
              <h2>{user?.role === 'consumer' ? 'Thông tin cảnh báo' : 'Cảnh báo vận hành'}</h2>
            </div>
            <Link to="/quality-inspections">Xem kiểm nghiệm</Link>
          </div>
          {!urgentItems.length ? (
            <div className="overview-empty">Chưa có cảnh báo cần xử lý.</div>
          ) : (
            <div className="overview-alert-list">
              {urgentItems.map((item, index) => (
                <Link className={`is-${item.tone}`} to={item.to} key={`${item.title}-${index}`}>
                  <span>{item.tone === 'danger' ? '!' : 'i'}</span>
                  <div><strong>{item.title}</strong><small>{item.detail}</small></div>
                </Link>
              ))}
            </div>
          )}
        </article>

        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <span>Lô cập nhật</span>
              <h2>Mới thay đổi</h2>
            </div>
            <Link to="/products">Tất cả lô</Link>
          </div>
          <div className="overview-product-list">
            {recentProducts.map((item) => (
              <Link to={`/products/${item._id}`} key={item._id}>
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.batch_code || item._id.slice(-8).toUpperCase()} · {formatDate(item.updatedAt || item.createdAt)}</small>
                </div>
                <span className={`is-${item.status}`}>{statusLabel[item.status]}</span>
              </Link>
            ))}
            {!recentProducts.length && <div className="overview-empty">Chưa có lô nông sản.</div>}
          </div>
        </article>

        <article className="overview-panel">
          <div className="overview-panel-head">
            <div>
              <span>Chuỗi cung ứng</span>
              <h2>Nghiệp vụ gần đây</h2>
            </div>
            <Link to="/supply-chain">Mở chuỗi</Link>
          </div>
          <div className="overview-record-list">
            {recentRecords.map((item) => (
              <Link to="/supply-chain" key={item._id}>
                <strong>{item.title}</strong>
                <small>{productName(item.product)} · {formatDate(item.occurred_at || item.createdAt)}</small>
              </Link>
            ))}
            {!recentRecords.length && <div className="overview-empty">Chưa có nghiệp vụ chuỗi cung ứng.</div>}
          </div>
        </article>
      </section>
    </div>
  );
};

export default OverviewPage;
