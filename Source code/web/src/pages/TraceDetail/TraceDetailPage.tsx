import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import BlockchainBadge from '../../components/BlockchainBadge/BlockchainBadge';
import FarmingAreaMap from '../../components/Map/FarmingAreaMap';
import QRCodeGenerator from '../../components/QRCode/QRCodeGenerator';
import LiveStreamSection from '../../components/LiveStream/LiveStreamSection';
import TraceEventMedia from '../../components/TraceEventMedia/TraceEventMedia';
import { traceEventApi } from '../../core/api/traceEvent.api';
import { useAuth } from '../../core/hooks/useAuth';
import {
  borderRadius,
  colors,
  shadows,
  spacing,
  typography,
} from '../../core/theme';
import type { FullTrace, Product, TraceEvent, VerifyResult } from '../../core/types';

const pagePanel: React.CSSProperties = {
  background: colors.surface,
  borderRadius: borderRadius.xl,
  border: `1px solid ${colors.neutral[200]}`,
  boxShadow: shadows.md,
};

const eventTypeConfig: Record<
  string,
  { label: string; color: string; soft: string }
> = {
  SEEDING: { label: 'Gieo hạt', color: '#16A34A', soft: '#ECFDF3' },
  FERTILIZING: { label: 'Bón phân', color: '#CA8A04', soft: '#FEF3C7' },
  WATERING: { label: 'Tưới nước', color: '#0284C7', soft: '#E0F2FE' },
  PEST_CONTROL: { label: 'Phòng trừ sâu bệnh', color: '#DC2626', soft: '#FEE2E2' },
  HARVESTING: { label: 'Thu hoạch', color: '#EA580C', soft: '#FFEDD5' },
  PACKAGING: { label: 'Đóng gói', color: '#7C3AED', soft: '#F3E8FF' },
  SHIPPING: { label: 'Vận chuyển', color: '#0891B2', soft: '#CCFBF1' },
  STATUS_UPDATE: { label: 'Cập nhật trạng thái', color: '#B45309', soft: '#FEF3C7' },
};

const HIDDEN_DETAIL_KEYS = new Set([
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

const isSafeDocumentUrl = (url?: string): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || (trimmed.startsWith('/uploads/') && !trimmed.includes('..') && !trimmed.includes('\\'));
};

const DETAIL_LABELS: Record<string, string> = {
  seedVariety: 'Giống', seedLot: 'Lô hạt giống', quantity: 'Số lượng', unit: 'Đơn vị',
  material: 'Vật tư / giống',
  germinationRate: 'Tỷ lệ nảy mầm', fertilizer: 'Phân bón', feed: 'Thức ăn', amount: 'Lượng dùng',
  ec: 'EC', ph: 'pH', operator: 'Người thực hiện', wateringMethod: 'Phương pháp tưới',
  waterVolume: 'Lượng nước', waterUnit: 'Đơn vị nước', waterSource: 'Nguồn nước',
  soilMoisture: 'Độ ẩm đất', humidity: 'Độ ẩm', pestName: 'Đối tượng gây hại',
  treatment: 'Biện pháp xử lý', dosage: 'Liều lượng', chemicalFree: 'Không dùng hóa chất',
  preHarvestIntervalDays: 'Thời gian cách ly (ngày)', inspector: 'Người kiểm tra',
  harvestTeam: 'Tổ thu hoạch', brix: 'Độ Brix', avgWeightKg: 'Khối lượng trung bình (kg)',
  qualityGrade: 'Phân loại', grade: 'Phân loại', gradeA: 'Tỷ lệ loại A', packageType: 'Quy cách đóng gói',
  package: 'Quy cách đóng gói', packageCount: 'Số kiện', qcStaff: 'Nhân viên QC',
  storageTemperatureC: 'Nhiệt độ bảo quản (°C)', temperatureC: 'Nhiệt độ (°C)', temperature: 'Nhiệt độ',
  vehicle: 'Phương tiện', driver: 'Tài xế', destination: 'Điểm đến', distanceKm: 'Quãng đường (km)',
  weather: 'Thời tiết', stage: 'Giai đoạn', colorRatio: 'Tỷ lệ màu', flockSize: 'Quy mô đàn',
  vaccine: 'Vắc-xin', veterinarian: 'Bác sĩ thú y', disinfectant: 'Chất khử trùng',
  collected: 'Số thu nhặt', rejected: 'Số loại bỏ', trapCount: 'Số bẫy', yieldPerHa: 'Năng suất',
  aiConfidence: 'Độ tin cậy AI', reason: 'Lý do', action: 'Biện pháp',
  oldStatus: 'Trạng thái cũ', previousStatus: 'Trạng thái cũ', fromStatus: 'Trạng thái cũ',
  newStatus: 'Trạng thái mới', toStatus: 'Trạng thái mới', note: 'Ghi chú',
  operation: 'Nghiệp vụ', balance_before: 'Tồn trước', balance_after: 'Tồn sau',
  recalledQuantity: 'Số lượng thu hồi',
  method: 'Phương pháp', result: 'Kết quả', harvestDate: 'Ngày thu hoạch', batch_code: 'Mã lô',
  nutrientSolution: 'Dung dịch dinh dưỡng', packageWeightKg: 'Khối lượng kiện (kg)',
};

const OPERATION_DETAIL_LABELS: Record<string, string> = {
  SPLIT_OUT: 'Tách lô nguồn',
  SPLIT_IN: 'Nhận từ tách lô',
  MERGE_OUT: 'Gộp sang lô đích',
  MERGE_IN: 'Nhận từ gộp lô',
  RECALL: 'Thu hồi lô',
};

const visibleDetails = (details?: Record<string, unknown>) =>
  Object.entries(details || {}).filter(([key, value]) => {
    if (HIDDEN_DETAIL_KEYS.has(key) || value === null || value === undefined || value === '') return false;
    if (isMongoObjectId(value)) return false;
    if (Array.isArray(value)) {
      return value.some((item) => item !== null && item !== undefined && String(item).trim() !== '' && !isMongoObjectId(item));
    }
    return true;
  });

const detailLabel = (key: string) => DETAIL_LABELS[key] || key;

const statusLabel: Record<string, string> = {
  draft: 'Bản nháp',
  active: 'Đang theo dõi',
  completed: 'Hoàn tất',
  recalled: 'Đã thu hồi',
};

const formatDetailValue = (value: unknown, key?: string): string => {
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'number') return value.toLocaleString('vi-VN');
  if (
    typeof value === 'string' &&
    (key === 'oldStatus' || key === 'newStatus' || key === 'previousStatus' || key === 'fromStatus' || key === 'toStatus' || key === 'status')
  ) {
    return statusLabel[value] || value;
  }
  if (typeof value === 'string' && key === 'operation') {
    return OPERATION_DETAIL_LABELS[value] || value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== null && item !== undefined && String(item).trim() !== '' && !isMongoObjectId(item))
      .map(String)
      .join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const certTone: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  VietGAP: { bg: '#DCFCE7', text: '#166534', border: '#86EFAC' },
  GlobalGAP: { bg: '#DBEAFE', text: '#1D4ED8', border: '#93C5FD' },
  Organic: { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' },
  HACCP: { bg: '#FCE7F3', text: '#BE185D', border: '#F9A8D4' },
  ISO22000: { bg: '#E0E7FF', text: '#4338CA', border: '#A5B4FC' },
  Other: { bg: '#F3F4F6', text: '#374151', border: '#D1D5DB' },
};

const certTypeLabel: Record<string, string> = {
  VietGAP: 'VietGAP',
  GlobalGAP: 'GlobalGAP',
  Organic: 'Hữu cơ (Organic)',
  HACCP: 'HACCP',
  ISO22000: 'ISO 22000',
  Other: 'Khác',
};

const supplyOperationLabel: Record<string, string> = {
  TRANSFER: 'Bàn giao', SPLIT: 'Tách lô', MERGE: 'Gộp lô', PROCESSING: 'Chế biến',
  WAREHOUSE_IN: 'Nhập kho', WAREHOUSE_OUT: 'Xuất kho', TRANSPORT: 'Vận chuyển', RECALL: 'Thu hồi',
};

const TraceDetailPage: React.FC = () => {
  const { productId } = useParams<{ productId?: string }>();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const [trace, setTrace] = useState<FullTrace | null>(null);
  const [loading, setLoading] = useState(Boolean(productId));
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [lookupInput, setLookupInput] = useState('');
  const [publicProducts, setPublicProducts] = useState<Product[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [verifyResults, setVerifyResults] = useState<
    Record<string, VerifyResult>
  >({});
  const [verifying, setVerifying] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<Record<string, string>>({});

  useEffect(() => {
    setVerifyResults({});
    setRetryError({});
    if (!productId) {
      setTrace(null);
      setLoading(false);
      setNotFound(false);
      setError('');
      document.title = 'Tra cứu nguồn gốc công khai · AgriTrace';
      return;
    }

    let mounted = true;
    setLoading(true);
    setError('');
    setNotFound(false);

    traceEventApi
      .getFullTrace(productId)
      .then((response) => {
        if (mounted) {
          setTrace(response.data);
          document.title = `${response.data.product.name} · Truy xuất AgriTrace`;
        }
      })
      .catch((err: any) => {
        if (mounted) {
          const missing = err?.response?.status === 404 || err?.response?.status === 400;
          setNotFound(missing);
          setError(missing ? `Không tìm thấy thông tin truy xuất cho mã "${productId}".` : 'Không thể tải dữ liệu truy xuất. Vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [productId, retryCount]);

  useEffect(() => {
    if (productId && !notFound) return;
    let mounted = true;
    setCatalogLoading(true);
    traceEventApi
      .listPublicProducts(catalogSearch.trim() || undefined, 12)
      .then((res) => {
        if (mounted) setPublicProducts(res.data.products || []);
      })
      .catch(() => {
        if (mounted) setPublicProducts([]);
      })
      .finally(() => {
        if (mounted) setCatalogLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [productId, notFound, catalogSearch]);

  const handleLookupSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = lookupInput.trim();
    if (!cleaned) return;
    setLookupInput('');
    navigate(`/trace/${encodeURIComponent(cleaned)}`);
  };

  const renderPublicBar = () => (
    <header
      className="trace-public-bar"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing[3],
        padding: `${spacing[3]} ${spacing[4]}`,
        background: colors.surface,
        border: `1px solid ${colors.neutral[200]}`,
        borderRadius: borderRadius.xl,
        boxShadow: shadows.sm,
      }}
    >
      <Link
        to="/trace"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
          textDecoration: 'none',
          color: '#063d2f',
          fontWeight: 800,
          fontSize: 16,
        }}
      >
        <span
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: '#063d2f',
            color: '#76cd65',
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
          }}
        >
          <svg viewBox="0 0 36 36" fill="none" width="22" height="22" aria-hidden="true">
            <path d="M31 5C17.5 5 7.2 11.2 6.4 26.1 17.7 26.6 26.3 19.4 31 5Z" fill="currentColor" />
            <path d="M5.5 31C10.2 21.8 16.3 16.2 25.5 10.8" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </span>
        <span>
          AgriTrace
          <small style={{ display: 'block', fontSize: 11, fontWeight: 600, color: colors.textSecondary }}>
            Cổng truy xuất công khai
          </small>
        </span>
      </Link>

      <form
        className="trace-public-bar__search"
        onSubmit={handleLookupSubmit}
        style={{
          display: 'flex',
          flex: '1 1 260px',
          maxWidth: 420,
          gap: 8,
        }}
      >
        <input
          type="search"
          aria-label="Tra cứu theo mã lô hoặc mã truy xuất"
          value={lookupInput}
          onChange={(event) => setLookupInput(event.target.value)}
          placeholder="Nhập mã lô (VD: DL-CUCHI-2610-05)..."
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 40,
            padding: '0 12px',
            borderRadius: borderRadius.lg,
            border: `1px solid ${colors.neutral[300]}`,
            fontSize: 13,
            background: '#f8faf9',
          }}
        />
        <button
          type="submit"
          style={{
            minHeight: 40,
            padding: '0 14px',
            borderRadius: borderRadius.lg,
            border: 0,
            background: '#0d7650',
            color: '#fff',
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          Tra cứu
        </button>
      </form>

      <Link
        className="trace-public-bar__cta"
        to={isAuthenticated ? '/' : '/login'}
        style={{
          minHeight: 40,
          padding: '0 14px',
          borderRadius: borderRadius.lg,
          border: `1px solid ${colors.neutral[300]}`,
          background: '#fff',
          color: '#14231c',
          textDecoration: 'none',
          fontSize: 13,
          fontWeight: 700,
          display: 'inline-flex',
          alignItems: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {isAuthenticated ? 'Về bảng điều hành' : 'Đăng nhập'}
      </Link>
    </header>
  );

  const handleVerify = useCallback(async (eventId: string) => {
    setVerifying(eventId);
    try {
      const { data } = await traceEventApi.verify(eventId);
      setVerifyResults((prev) => ({ ...prev, [eventId]: data }));
    } catch {
      setVerifyResults((prev) => ({
        ...prev,
        [eventId]: { verified: false, error: true, dataHash: '', event: {} as TraceEvent },
      }));
    } finally {
      setVerifying(null);
    }
  }, []);

  const handleRetry = useCallback(async (eventId: string) => {
    setRetrying(eventId);
    setRetryError((prev) => ({ ...prev, [eventId]: '' }));
    try {
      const { data } = await traceEventApi.retry(eventId);
      setTrace((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.map((event) =>
                event._id === eventId ? data.traceEvent : event
              ),
            }
          : prev
      );
      if (productId) {
        traceEventApi.getFullTrace(productId).then((res) => setTrace(res.data)).catch(() => {});
      }
    } catch (err: any) {
      setRetryError((prev) => ({
        ...prev,
        [eventId]: err.message || 'Không thể ghi lại sự kiện lên blockchain',
      }));
    } finally {
      setRetrying(null);
    }
  }, [productId]);

  const overview = useMemo(() => {
    if (!trace) {
      return null;
    }

    return {
      totalEvents: trace.events.length,
      confirmedEvents: trace.events.filter(
        (item) => item.onChainStatus === 'confirmed'
      ).length,
      certifications: trace.product.farming_area?.certifications?.length || 0,
    };
  }, [trace]);

  if (loading) {
    return (
      <div className="trace-public-page" style={{ display: 'grid', gap: spacing[5], maxWidth: 1120, margin: '0 auto' }}>
        {renderPublicBar()}
        <div
          style={{
            ...pagePanel,
            padding: spacing[8],
            textAlign: 'center',
            minHeight: 320,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, marginBottom: spacing[2], color: colors.textPrimary }}>
              Đang tải hồ sơ truy xuất...
            </div>
            <p style={{ margin: 0, color: colors.textSecondary, fontSize: 14 }}>
              Hệ thống đang lấy dữ liệu nhật ký, chứng nhận và đối chiếu blockchain.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!productId || error || !trace || !overview) {
    return (
      <div className="trace-public-page" style={{ display: 'grid', gap: spacing[5], maxWidth: 1120, margin: '0 auto' }}>
        {renderPublicBar()}

        {error && (
          <div
            role="alert"
            style={{
              ...pagePanel,
              padding: spacing[5],
              background: '#FEF2F2',
              borderColor: '#FECACA',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing[3],
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 18, color: '#B91C1C' }}>
                {notFound ? 'Không tìm thấy mã truy xuất' : 'Không thể tải truy xuất'}
              </h2>
              <p style={{ margin: '4px 0 0', color: '#991B1B', fontSize: 13 }}>
                {error}
              </p>
            </div>
            {!notFound && (
              <button
                type="button"
                onClick={() => setRetryCount((count) => count + 1)}
                style={{
                  minHeight: 40,
                  padding: `0 ${spacing[4]}`,
                  border: 0,
                  borderRadius: borderRadius.lg,
                  background: '#0d7650',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Thử lại
              </button>
            )}
          </div>
        )}

        <section style={{ ...pagePanel, padding: spacing[6], display: 'grid', gap: spacing[4] }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing[3] }}>
            <div>
              <p style={{ margin: 0, color: '#0d7650', fontSize: 12, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                Tra cứu nguồn gốc công khai
              </p>
              <h1 style={{ margin: '4px 0 0', fontSize: 'clamp(24px, 3vw, 32px)' }}>
                Danh mục lô nông sản đã xác thực
              </h1>
              <p style={{ margin: '6px 0 0', color: colors.textSecondary, fontSize: 14 }}>
                Chọn một lô bên dưới hoặc nhập mã lô vào thanh tìm kiếm để xem hành trình đầy đủ.
              </p>
            </div>
            <input
              type="search"
              aria-label="Lọc danh mục công khai"
              value={catalogSearch}
              onChange={(event) => setCatalogSearch(event.target.value)}
              placeholder="Lọc theo tên, mã lô, xuất xứ..."
              style={{
                minHeight: 40,
                width: 'min(280px, 100%)',
                padding: '0 12px',
                borderRadius: borderRadius.lg,
                border: `1px solid ${colors.neutral[300]}`,
                fontSize: 13,
              }}
            />
          </div>

          {catalogLoading ? (
            <div style={{ padding: spacing[6], textAlign: 'center', color: colors.textSecondary }}>
              Đang tải danh mục sản phẩm...
            </div>
          ) : publicProducts.length === 0 ? (
            <div style={{ padding: spacing[6], textAlign: 'center', color: colors.textSecondary }}>
              Không tìm thấy lô nông sản công khai phù hợp.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: spacing[4] }}>
              {publicProducts.map((item) => {
                const thumb = item.images?.[0]?.path;
                return (
                  <Link
                    key={item._id}
                    to={`/trace/${item._id}`}
                    style={{
                      display: 'grid',
                      gap: 10,
                      padding: spacing[4],
                      borderRadius: borderRadius.lg,
                      border: `1px solid ${colors.neutral[200]}`,
                      background: '#fff',
                      textDecoration: 'none',
                      color: colors.textPrimary,
                    }}
                  >
                    {thumb && (
                      <img
                        src={thumb}
                        alt={item.name}
                        style={{ width: '100%', height: 148, objectFit: 'cover', borderRadius: 10 }}
                      />
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <code style={{ fontSize: 11.5, fontWeight: 700, color: '#0d7650' }}>
                        {item.batch_code || item._id.slice(-8).toUpperCase()}
                      </code>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: item.status === 'recalled' ? '#FEE2E2' : item.status === 'completed' ? '#DBEAFE' : '#DCFCE7',
                          color: item.status === 'recalled' ? '#B91C1C' : item.status === 'completed' ? '#1D4ED8' : '#166534',
                        }}
                      >
                        {statusLabel[item.status] || item.status}
                      </span>
                    </div>
                    <strong style={{ fontSize: 15, lineHeight: 1.35 }}>{item.name}</strong>
                    <span style={{ fontSize: 12.5, color: colors.textSecondary }}>
                      {item.origin || 'Việt Nam'}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  const { product, events, qualityInspections = [], supplyChainRecords = [], onChain } = trace;
  const farmingArea = product.farming_area;
  const certifications = farmingArea?.certifications || [];
  const isRecalled = product.status === 'recalled';
  const currentUserId = user?._id || user?.userId || '';
  const productOwnerId =
    typeof product.created_by === 'string'
      ? product.created_by
      : product.created_by?._id || product.created_by?.userId || '';
  const canRetryBlockchain =
    isAuthenticated &&
    (user?.role === 'admin' ||
      user?.role === 'manager' ||
      (user?.role === 'farmer' && Boolean(productOwnerId) && productOwnerId === currentUserId));

  return (
    <div className="trace-public-page" style={{ display: 'grid', gap: spacing[5], maxWidth: 1120, margin: '0 auto' }}>
      {renderPublicBar()}
      {isRecalled && (
        <div
          role="alert"
          style={{
            background: '#FEF2F2',
            border: '2px solid #DC2626',
            borderRadius: borderRadius.xl,
            padding: `${spacing[4]} ${spacing[5]}`,
            color: '#991B1B',
            display: 'flex',
            alignItems: 'flex-start',
            gap: spacing[3],
            boxShadow: shadows.sm,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: '#FEE2E2',
              color: '#DC2626',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3 2.5 20h19L12 3Z" />
              <path d="M12 9v5M12 17h.01" />
            </svg>
          </span>
          <div>
            <strong style={{ display: 'block', fontSize: typography.sizes.lg, color: '#B91C1C' }}>
              CẢNH BÁO THU HỒI SẢN PHẨM
            </strong>
            <p style={{ margin: `${spacing[1]} 0 0`, fontSize: typography.sizes.sm, lineHeight: 1.6 }}>
              Lô nông sản này đã có thông báo thu hồi từ đơn vị quản lý. Quý khách không nên tiêu thụ và vui lòng kiểm tra chi tiết bên dưới hoặc liên hệ nhà cung cấp.
            </p>
          </div>
        </div>
      )}

      <section
        style={{
          ...pagePanel,
          padding: spacing[6],
          background: isRecalled
            ? 'linear-gradient(135deg, #7F1D1D 0%, #991B1B 100%)'
            : 'linear-gradient(135deg, #063d2f 0%, #0d6245 100%)',
          color: colors.surface,
        }}
      >
        <div style={{ display: 'flex', gap: spacing[6], flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 360px', minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing[2], marginBottom: spacing[3] }}>
              <div
                style={{
                  display: 'inline-flex',
                  borderRadius: borderRadius.full,
                  padding: '4px 12px',
                  background: 'rgba(255,255,255,0.14)',
                  fontSize: 12,
                  fontWeight: typography.weights.semibold,
                }}
              >
                {product.type === 'Plant' ? 'Trồng trọt' : 'Chăn nuôi'} · {product.category}
              </div>
              {product.batch_code && (
                <div
                  style={{
                    display: 'inline-flex',
                    borderRadius: borderRadius.full,
                    padding: '4px 12px',
                    background: 'rgba(255,255,255,0.18)',
                    fontFamily: typography.fontFamilyMono,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {product.batch_code}
                </div>
              )}
              {isRecalled && (
                <div
                  style={{
                    display: 'inline-flex',
                    borderRadius: borderRadius.full,
                    padding: '4px 12px',
                    background: '#FEF2F2',
                    color: '#B91C1C',
                    fontSize: 12,
                    fontWeight: typography.weights.bold,
                  }}
                >
                  ĐÃ THU HỒI
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: spacing[4], flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: spacing[4] }}>
              {product.images && product.images.length > 0 && (
                <a
                  href={typeof product.images[0] === 'string' ? product.images[0] : product.images[0].path}
                  target="_blank"
                  rel="noreferrer"
                  style={{ flexShrink: 0 }}
                >
                  <img
                    src={typeof product.images[0] === 'string' ? product.images[0] : product.images[0].path}
                    alt={product.name}
                    style={{
                      width: 112,
                      height: 112,
                      objectFit: 'cover',
                      borderRadius: borderRadius.xl,
                      border: '2px solid rgba(255,255,255,0.35)',
                      display: 'block',
                    }}
                  />
                </a>
              )}
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: 'clamp(24px, 3vw, 34px)',
                    fontWeight: typography.weights.bold,
                    lineHeight: 1.15,
                    marginBottom: spacing[2],
                  }}
                >
                  {product.name}
                </h1>
                {product.description && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: 14,
                      lineHeight: 1.65,
                      opacity: 0.9,
                    }}
                  >
                    {product.description}
                  </p>
                )}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: spacing[3],
                paddingTop: spacing[3],
                borderTop: '1px solid rgba(255,255,255,0.16)',
              }}
            >
              <div>
                <div style={{ fontSize: 11.5, opacity: 0.74 }}>Xuất xứ</div>
                <div style={{ fontWeight: typography.weights.semibold, fontSize: 14 }}>{product.origin}</div>
              </div>
              <div>
                <div style={{ fontSize: 11.5, opacity: 0.74 }}>Trạng thái</div>
                <div style={{ fontWeight: typography.weights.semibold, fontSize: 14 }}>
                  {statusLabel[product.status] || product.status}
                </div>
              </div>
              {product.cultivation_time && (
                <div>
                  <div style={{ fontSize: 11.5, opacity: 0.74 }}>Thời gian vụ</div>
                  <div style={{ fontWeight: typography.weights.semibold, fontSize: 14 }}>
                    {product.cultivation_time}
                  </div>
                </div>
              )}
              {!product.batch_code && (
                <div>
                  <div style={{ fontSize: 11.5, opacity: 0.74 }}>Mã hồ sơ</div>
                  <div style={{ fontFamily: typography.fontFamilyMono, fontSize: 11.5, opacity: 0.9, wordBreak: 'break-all' }}>
                    {product._id}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              ...pagePanel,
              padding: spacing[4],
              background: colors.surface,
              width: 224,
              margin: '0 auto',
              flexShrink: 0,
            }}
          >
            <QRCodeGenerator productId={product.batch_code || product._id} productName={product.batch_code || product.name} />
            <p
              style={{
                margin: `${spacing[2]} 0 0`,
                textAlign: 'center',
                color: colors.textSecondary,
                fontSize: 12,
              }}
            >
              Quét để mở hồ sơ truy xuất
            </p>
          </div>
        </div>
      </section>

      <LiveStreamSection cameras={product.live_cameras} />

      {supplyChainRecords.length > 0 && (
        <section style={{ ...pagePanel, padding: spacing[6] }}>
          <div style={{ marginBottom: spacing[5] }}>
            <h2 style={{ margin: 0, fontSize: typography.sizes.xl }}>Hành trình chuỗi cung ứng</h2>
            <p style={{ margin: `${spacing[1]} 0 0`, color: colors.textSecondary, fontSize: typography.sizes.sm }}>
              {supplyChainRecords.length} hoạt động từ sản xuất đến phân phối
            </p>
          </div>
          <div style={{ display: 'grid', gap: spacing[3] }}>
            {supplyChainRecords.map((record, index) => (
              <div key={record._id} style={{ display: 'grid', gridTemplateColumns: '38px minmax(0, 1fr) auto', gap: spacing[3], alignItems: 'start' }}>
                <div style={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: borderRadius.lg, background: record.operation_type === 'RECALL' ? '#fff0f0' : colors.primary[50], color: record.operation_type === 'RECALL' ? '#b91c1c' : colors.primary[700], fontWeight: 800 }}>
                  {record.operation_type === 'RECALL' ? '!' : index + 1}
                </div>
                <div style={{ paddingBottom: spacing[3], borderBottom: index < supplyChainRecords.length - 1 ? `1px solid ${colors.neutral[200]}` : 'none' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacing[2], alignItems: 'center' }}>
                    <strong style={{ fontSize: typography.sizes.sm }}>{record.title}</strong>
                    <span style={{ padding: `${spacing[1]} ${spacing[2]}`, borderRadius: borderRadius.full, background: colors.primary[50], color: colors.primary[700], fontSize: typography.sizes.xs, fontWeight: 600 }}>{supplyOperationLabel[record.operation_type] || record.operation_type}</span>
                  </div>
                  <p style={{ margin: `${spacing[1]} 0`, color: colors.textSecondary, fontSize: typography.sizes.xs }}>{record.description || record.location || 'Hoạt động chuỗi cung ứng'}</p>
                  <div style={{ color: colors.textMuted, fontSize: typography.sizes.xs }}>
                    {record.from_organization?.name && `Từ ${record.from_organization.name}`}{record.to_organization?.name && ` → ${record.to_organization.name}`}
                  </div>
                </div>
                <time style={{ color: colors.textMuted, fontSize: typography.sizes.xs, whiteSpace: 'nowrap' }}>{new Date(record.occurred_at).toLocaleDateString('vi-VN')}</time>
              </div>
            ))}
          </div>
        </section>
      )}

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: spacing[3],
        }}
      >
        {[
          {
            label: 'Sự kiện',
            value: `${overview.totalEvents}`,
            text: '#0d7650',
          },
          {
            label: 'Blockchain',
            value: `${overview.confirmedEvents}/${overview.totalEvents}`,
            text: '#1D4ED8',
          },
          {
            label: 'Chứng nhận',
            value: `${overview.certifications}`,
            text: '#92400E',
          },
        ].map((item) => (
          <div
            key={item.label}
            style={{
              ...pagePanel,
              padding: '14px 16px',
              background: colors.surface,
              textAlign: 'center',
            }}
          >
            <div
              style={{
                color: colors.textSecondary,
                fontSize: 11.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: 4,
              }}
            >
              {item.label}
            </div>
            <div
              style={{
                fontSize: 'clamp(20px, 2.5vw, 26px)',
                fontWeight: typography.weights.bold,
                color: item.text,
              }}
            >
              {item.value}
            </div>
          </div>
        ))}
      </section>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
          gap: spacing[5],
          alignItems: 'start',
        }}
      >
        {farmingArea && (
          <div style={{ ...pagePanel, padding: spacing[5], display: 'grid', gap: spacing[4], alignContent: 'start' }}>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: typography.sizes.xl,
                  fontWeight: typography.weights.bold,
                }}
              >
                Vùng canh tác
              </h2>
              <p
                style={{
                  margin: `${spacing[2]} 0 0`,
                  color: colors.textSecondary,
                  fontSize: typography.sizes.sm,
                }}
              >
                Bản đồ, địa chỉ và thông tin chủ sở hữu
              </p>
            </div>

            <div style={{ display: 'grid', gap: spacing[3] }}>
              <div>
                <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                  Tên vùng
                </div>
                <div style={{ fontWeight: typography.weights.semibold }}>
                  {farmingArea.name}
                </div>
              </div>
              <div>
                <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                  Địa chỉ
                </div>
                <div style={{ fontSize: typography.sizes.sm, lineHeight: 1.7 }}>
                  {farmingArea.address}
                </div>
              </div>
              {farmingArea.area_size && (
                <div>
                  <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                    Diện tích
                  </div>
                  <div style={{ fontWeight: typography.weights.semibold }}>
                    {farmingArea.area_size} ha
                  </div>
                </div>
              )}
              {farmingArea.owner && (
                <div>
                  <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                    Chủ sở hữu
                  </div>
                  <div style={{ fontWeight: typography.weights.semibold }}>
                    {farmingArea.owner.first_name} {farmingArea.owner.last_name}
                  </div>
                </div>
              )}
            </div>

            <FarmingAreaMap
              coordinates={farmingArea.coordinates}
              address={farmingArea.address}
              title="Bản đồ vùng canh tác"
              height={240}
              hideAddress
            />
          </div>
        )}

        {certifications.length > 0 && (
          <div style={{ ...pagePanel, padding: spacing[5], display: 'grid', gap: spacing[4], alignContent: 'start' }}>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: typography.sizes.xl,
                  fontWeight: typography.weights.bold,
                }}
              >
                Chứng nhận chất lượng
              </h2>
              <p
                style={{
                  margin: `${spacing[2]} 0 0`,
                  color: colors.textSecondary,
                  fontSize: typography.sizes.sm,
                }}
              >
                Danh sách chứng nhận đang gắn với vùng trồng
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: spacing[3] }}>
              {certifications.map((certification) => {
                const tone = certTone[certification.type] || certTone.Other;
                const expiredByDate =
                  Boolean(certification.expiry_date) &&
                  new Date(certification.expiry_date).getTime() < Date.now();
                const effectiveStatus =
                  certification.status === 'valid' && expiredByDate
                    ? 'expired'
                    : certification.status;
                const valid = effectiveStatus === 'valid';
                const badgeText =
                  effectiveStatus === 'valid'
                    ? 'Còn hiệu lực'
                    : effectiveStatus === 'revoked'
                      ? 'Đã thu hồi'
                      : 'Hết hạn';
                return (
                  <div
                    key={certification._id}
                    style={{
                      padding: spacing[4],
                      borderRadius: borderRadius.lg,
                      background: valid ? tone.bg : colors.neutral[50],
                      border: `1px solid ${valid ? tone.border : colors.neutral[200]}`,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: spacing[3],
                        alignItems: 'flex-start',
                        marginBottom: spacing[2],
                      }}
                    >
                      <div style={{ fontWeight: typography.weights.semibold, color: tone.text }}>
                        {certification.name}
                      </div>
                      <span
                        style={{
                          borderRadius: borderRadius.md,
                          padding: `${spacing[1]} ${spacing[2]}`,
                          fontSize: typography.sizes.xs,
                          fontWeight: typography.weights.semibold,
                          background: valid ? '#DCFCE7' : '#FEE2E2',
                          color: valid ? '#166534' : '#B91C1C',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {badgeText}
                      </span>
                    </div>
                    <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                      Loại: {certTypeLabel[certification.type] || certification.type}
                    </div>
                    <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                      Số chứng nhận: {certification.certificate_number}
                    </div>
                    <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                      Cấp bởi: {certification.issuing_authority}
                    </div>
                    {certification.expiry_date && (
                      <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                        Hạn sử dụng: {new Date(certification.expiry_date).toLocaleDateString('vi-VN')}
                      </div>
                    )}
                    {isSafeDocumentUrl(certification.document_url) && (
                      <a
                        href={certification.document_url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ display: 'inline-block', marginTop: spacing[2], fontSize: typography.sizes.xs, fontWeight: 600, color: colors.primary[700] }}
                      >
                        Xem tài liệu chứng nhận ↗
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Quality inspection evidence */}
        {qualityInspections.length > 0 && (
          <div style={{
            background: colors.surface,
            borderRadius: borderRadius.xl,
            padding: spacing[5],
            border: `1px solid ${colors.neutral[200]}`,
            boxShadow: shadows.sm,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing[3], marginBottom: spacing[4] }}>
              <div style={{
                width: 40, height: 40, borderRadius: borderRadius.lg,
                background: '#eaf8ef', color: '#0d7650',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                <svg viewBox="0 0 24 24" fill="none" width="20" height="20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 2.6 4h8.8a3 3 0 0 0 2.6-4l-5-9V3M7.5 15h9" />
                </svg>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: typography.sizes.lg, fontWeight: typography.weights.semibold }}>
                  Kiểm nghiệm chất lượng
                </h3>
                <p style={{ margin: 0, color: colors.textSecondary, fontSize: typography.sizes.sm }}>
                  {qualityInspections.length} phiếu kiểm nghiệm
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: spacing[3] }}>
              {qualityInspections.map((inspection) => (
                <div key={inspection._id} style={{
                  padding: spacing[4],
                  borderRadius: borderRadius.lg,
                  border: `1px solid ${inspection.result === 'passed' ? '#bde5ca' : inspection.result === 'failed' ? '#fecaca' : '#f7dfa1'}`,
                  background: inspection.result === 'passed' ? '#f2fbf5' : inspection.result === 'failed' ? '#fff5f5' : '#fffaf0',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: spacing[2], marginBottom: spacing[2] }}>
                    <strong style={{ fontSize: typography.sizes.sm }}>{inspection.report_number}</strong>
                    <span style={{
                      fontSize: typography.sizes.xs,
                      fontWeight: typography.weights.semibold,
                      color: inspection.result === 'passed' ? '#166534' : inspection.result === 'failed' ? '#b91c1c' : '#92400e',
                    }}>
                      {inspection.result === 'passed' ? '✓ Đạt yêu cầu' : inspection.result === 'failed' ? '✕ Không đạt' : '◷ Chờ kết quả'}
                    </span>
                  </div>
                  <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                    {inspection.laboratory}
                  </div>
                  <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                    Lấy mẫu: {new Date(inspection.sample_date).toLocaleDateString('vi-VN')}
                  </div>
                  {inspection.summary && <p style={{ margin: `${spacing[2]} 0 0`, fontSize: typography.sizes.xs }}>{inspection.summary}</p>}
                  {isSafeDocumentUrl(inspection.document_url) && (
                    <a
                      href={inspection.document_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ display: 'inline-block', marginTop: spacing[2], fontSize: typography.sizes.xs, color: colors.primary[700] }}
                    >
                      Xem phiếu gốc ↗
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Blockchain Card */}
        {onChain && (
          <div style={{ ...pagePanel, padding: spacing[5], display: 'grid', gap: spacing[4], alignContent: 'start' }}>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: typography.sizes.xl,
                  fontWeight: typography.weights.bold,
                }}
              >
                Liên kết blockchain
              </h2>
              <p
                style={{
                  margin: `${spacing[2]} 0 0`,
                  color: colors.textSecondary,
                  fontSize: typography.sizes.sm,
                }}
              >
                Chủ sở hữu lô và số hành động đã ghi
              </p>
            </div>

            <div
              style={{
                padding: spacing[4],
                borderRadius: borderRadius.lg,
                background: '#EFF6FF',
              }}
            >
              <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary }}>
                Địa chỉ ví sở hữu
              </div>
              <div
                style={{
                  marginTop: spacing[1],
                  fontFamily: typography.fontFamilyMono,
                  fontSize: typography.sizes.xs,
                  color: '#1D4ED8',
                  wordBreak: 'break-all',
                }}
              >
                {onChain.owner}
              </div>
            </div>

            <div
              style={{
                padding: spacing[4],
                borderRadius: borderRadius.lg,
                background: '#DCFCE7',
                color: '#166534',
              }}
            >
              <div style={{ fontWeight: typography.weights.bold }}>
                {onChain.actions.length} sự kiện đã được ghi
              </div>
              <div style={{ fontSize: typography.sizes.sm, marginTop: spacing[1] }}>
                Dữ liệu đã có dấu vết trên blockchain và có thể đối chiếu.
              </div>
            </div>
          </div>
        )}
      </section>

      <section style={{ ...pagePanel, padding: spacing[6], display: 'grid', gap: spacing[5] }}>
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: typography.sizes['2xl'],
              fontWeight: typography.weights.bold,
            }}
          >
            Lịch sử truy xuất
          </h2>
          <p
            style={{
              margin: `${spacing[2]} 0 0`,
              color: colors.textSecondary,
              fontSize: typography.sizes.sm,
            }}
          >
            Toàn bộ sự kiện đã được ghi nhận cho lô nông sản này
          </p>
        </div>

        {events.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              color: colors.textSecondary,
              padding: spacing[8],
            }}
          >
            Chưa có sự kiện nào được ghi nhận.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: spacing[4] }}>
            {events.map((event, index) => {
              const config = eventTypeConfig[event.eventType] || {
                label: event.eventType,
                color: colors.neutral[500],
                soft: colors.neutral[100],
              };
              const result = verifyResults[event._id];

              return (
                <article
                  key={event._id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '44px minmax(0, 1fr)',
                    gap: spacing[3],
                    position: 'relative',
                  }}
                >
                  <div style={{ position: 'relative' }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: borderRadius.lg,
                        background: config.soft,
                        border: `2px solid ${config.color}`,
                        color: config.color,
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: typography.weights.bold,
                      }}
                    >
                      {index + 1}
                    </div>
                    {index < events.length - 1 && (
                      <div
                        style={{
                          position: 'absolute',
                          left: 21,
                          top: 48,
                          width: 2,
                          bottom: `-${spacing[4]}`,
                          background: colors.neutral[200],
                        }}
                      />
                    )}
                  </div>

                  <div
                    style={{
                      minWidth: 0,
                      borderRadius: borderRadius.xl,
                      background: colors.neutral[50],
                      border: `1px solid ${colors.neutral[200]}`,
                      padding: spacing[4],
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: spacing[3],
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        marginBottom: spacing[3],
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'inline-flex',
                            borderRadius: borderRadius.full,
                            padding: `${spacing[1]} ${spacing[3]}`,
                            background: config.soft,
                            color: config.color,
                            fontSize: typography.sizes.xs,
                            fontWeight: typography.weights.semibold,
                            marginBottom: spacing[2],
                          }}
                        >
                          {config.label}
                        </div>
                        <div
                          style={{
                            fontSize: typography.sizes.sm,
                            color: colors.textSecondary,
                          }}
                        >
                          {new Date(event.createdAt).toLocaleString('vi-VN')}
                        </div>
                      </div>

                      <BlockchainBadge
                        status={event.onChainStatus}
                        txHash={event.txHash}
                      />
                    </div>

                    <p
                      style={{
                        margin: 0,
                        color: colors.textPrimary,
                        lineHeight: 1.75,
                        marginBottom: spacing[3],
                      }}
                    >
                      {event.description}
                    </p>

                    <TraceEventMedia
                      images={event.images}
                      videos={event.videos}
                    />

                    {visibleDetails(event.details).length > 0 && (
                      <div
                        style={{
                          padding: spacing[4],
                          borderRadius: borderRadius.lg,
                          background: colors.surface,
                          border: `1px solid ${colors.neutral[200]}`,
                          marginBottom: spacing[3],
                        }}
                      >
                        <div
                          style={{
                            fontSize: typography.sizes.xs,
                            color: colors.textSecondary,
                            marginBottom: spacing[2],
                          }}
                        >
                          Chi tiết kỹ thuật
                        </div>
                        <dl
                          style={{
                            margin: 0,
                            display: 'grid',
                            gap: spacing[2],
                            fontSize: typography.sizes.sm,
                            lineHeight: 1.55,
                          }}
                        >
                          {visibleDetails(event.details).map(([key, value], idx, list) => (
                            <div
                              key={key}
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                justifyContent: 'space-between',
                                alignItems: 'baseline',
                                gap: '2px 14px',
                                paddingBottom: idx < list.length - 1 ? spacing[2] : 0,
                                borderBottom: idx < list.length - 1 ? `1px solid ${colors.neutral[100]}` : 'none',
                              }}
                            >
                              <dt style={{ color: colors.textSecondary, fontWeight: typography.weights.medium }}>
                                {detailLabel(key)}
                              </dt>
                              <dd
                                style={{
                                  margin: 0,
                                  color: colors.textPrimary,
                                  fontWeight: typography.weights.semibold,
                                  wordBreak: 'break-word',
                                  maxWidth: '100%',
                                }}
                              >
                                {formatDetailValue(value, key)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: spacing[3], flexWrap: 'wrap', alignItems: 'center' }}>
                      {event.onChainStatus === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => handleVerify(event._id)}
                          disabled={verifying === event._id}
                          style={{
                            border: `1px solid ${colors.primary[300]}`,
                            borderRadius: borderRadius.lg,
                            padding: `${spacing[2]} ${spacing[3]}`,
                            background: colors.primary[50],
                            color: colors.primary[700],
                            fontWeight: typography.weights.semibold,
                            cursor:
                              verifying === event._id ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {verifying === event._id
                            ? 'Đang kiểm tra...'
                            : 'Xác minh blockchain'}
                        </button>
                      )}

                      {canRetryBlockchain &&
                        event.eventType !== 'STATUS_UPDATE' &&
                        ['failed', 'skipped'].includes(event.onChainStatus) && (
                          <button
                            type="button"
                            onClick={() => handleRetry(event._id)}
                            disabled={retrying === event._id}
                            style={{
                              fontSize: typography.sizes.xs,
                              cursor: retrying === event._id ? 'not-allowed' : 'pointer',
                              padding: `${spacing[2]} ${spacing[3]}`,
                              border: '1px solid #f59e0b',
                              borderRadius: borderRadius.md,
                              background: '#fffbeb',
                              color: '#92400e',
                              fontWeight: typography.weights.medium,
                            }}
                          >
                            {retrying === event._id
                              ? '⏳ Đang ghi lại...'
                              : '↻ Ghi lại blockchain'}
                          </button>
                        )}

                      {result && (
                        <div
                          style={{
                            borderRadius: borderRadius.lg,
                            padding: `${spacing[2]} ${spacing[3]}`,
                            background: result.verified ? '#DCFCE7' : (result as any).error ? '#FEF3C7' : '#FEE2E2',
                            color: result.verified ? '#166534' : (result as any).error ? '#92400E' : '#B91C1C',
                            fontSize: typography.sizes.sm,
                            fontWeight: typography.weights.semibold,
                          }}
                        >
                          {result.verified
                            ? '✓ Dữ liệu khớp với blockchain'
                            : (result as any).error
                              ? 'Không thể kết nối mạng blockchain để xác minh'
                              : '✕ Dữ liệu không khớp với blockchain'}
                        </div>
                      )}


                      {retryError[event._id] && (
                        <span style={{ fontSize: typography.sizes.xs, color: '#b91c1c' }}>
                          {retryError[event._id]}
                        </span>
                      )}
                    </div>

                    {event.dataHash && (
                      <div
                        style={{
                          marginTop: spacing[3],
                          padding: `${spacing[2]} ${spacing[3]}`,
                          borderRadius: borderRadius.lg,
                          background: colors.surface,
                          border: `1px solid ${colors.neutral[200]}`,
                          fontSize: typography.sizes.xs,
                          color: colors.textSecondary,
                        }}
                      >
                        <span>Hash: </span>
                        <span
                          style={{
                            fontFamily: typography.fontFamilyMono,
                            color: colors.neutral[500],
                            wordBreak: 'break-all',
                          }}
                        >
                          {event.dataHash}
                        </span>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default TraceDetailPage;
