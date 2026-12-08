import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  farmingAreaApi,
  type CreateFarmingAreaData,
  type FarmingArea,
} from '../../core/api/farmingArea.api';
import {
  locationApi,
  type Coordinates,
  type LocationSuggestion,
} from '../../core/api/location.api';
import { useAuth } from '../../core/hooks/useAuth';
import useModalA11y from '../../components/ui/useModalA11y';
import FarmingAreaMap from '../../components/Map/FarmingAreaMap';
import FarmingAreaMapPicker from '../../components/Map/FarmingAreaMapPicker';
import {
  borderRadius,
  colors,
  shadows,
  spacing,
  typography,
} from '../../core/theme';

interface FarmingAreaFormState {
  name: string;
  address: string;
  areaSize: string;
  description: string;
  status: 'active' | 'inactive';
  coordinates?: Coordinates;
}

const panelStyle: React.CSSProperties = {
  background: colors.surface,
  border: `1px solid ${colors.neutral[200]}`,
  borderRadius: borderRadius['2xl'],
  boxShadow: shadows.md,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: `${spacing[3]} ${spacing[4]}`,
  borderRadius: borderRadius.lg,
  border: `1px solid ${colors.neutral[300]}`,
  fontSize: typography.sizes.base,
  background: colors.surface,
  outline: 'none',
};

const emptyForm = (): FarmingAreaFormState => ({
  name: '',
  address: '',
  areaSize: '',
  description: '',
  status: 'active',
  coordinates: undefined,
});

const ownerName = (area: FarmingArea) => {
  const first = area.owner?.first_name?.trim() || '';
  const last = area.owner?.last_name?.trim() || '';
  return `${first} ${last}`.trim() || area.owner?.email || 'Chưa cập nhật';
};

const areaText = (value?: number) =>
  typeof value === 'number' ? `${value.toFixed(value % 1 === 0 ? 0 : 1)} ha` : 'Chưa cập nhật';

const FarmingAreaPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [areas, setAreas] = useState<FarmingArea[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteArea, setConfirmDeleteArea] = useState<FarmingArea | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  useModalA11y(Boolean(confirmDeleteArea), () => !deletingId && setConfirmDeleteArea(null), '.area-confirm-modal');
  const [formData, setFormData] = useState<FarmingAreaFormState>(emptyForm());
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const skipNextSearchRef = useRef(false);

  const loadAreas = useCallback(async () => {
    setLoading(true);
    setError('');
    setLoadError('');
    try {
      const response =
        user?.role === 'farmer'
          ? await farmingAreaApi.getMyAreas()
          : await farmingAreaApi.getAll();
      setAreas(response.data.farmingAreas || []);
    } catch {
      setLoadError('Không tải được danh sách vùng trồng. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void loadAreas();
  }, [loadAreas]);

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }
    const query = formData.address.trim();
    if (!showForm || query.length < 3) {
      setSuggestions([]);
      setSearching(false);
      searchAbortRef.current?.abort();
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const next = await locationApi.searchAddress(query, controller.signal);
        setSuggestions(next);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setSuggestions([]);
          setLocationMessage('Không tìm được gợi ý địa chỉ lúc này.');
        }
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [formData.address, showForm]);

  const stats = useMemo(
    () => ({
      total: areas.length,
      mapped: areas.filter((item) => item.coordinates).length,
      active: areas.filter((item) => item.status === 'active').length,
      totalArea: areas.reduce(
        (sum, item) => sum + (typeof item.area_size === 'number' ? item.area_size : 0),
        0
      ),
    }),
    [areas]
  );

  const filteredAreas = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    if (!keyword) return areas;
    return areas.filter((area) => {
      const hay = `${area.name} ${area.address} ${area.description || ''} ${ownerName(area)}`.toLocaleLowerCase('vi');
      return hay.includes(keyword);
    });
  }, [areas, search]);

  const resetForm = () => {
    setFormData(emptyForm());
    setShowForm(false);
    setEditingId(null);
    setSuggestions([]);
    setLocationMessage('');
    searchAbortRef.current?.abort();
    reverseAbortRef.current?.abort();
  };

  const openCreateForm = () => {
    setFormData(emptyForm());
    setShowForm(true);
    setEditingId(null);
    setLocationMessage('Nhập địa chỉ để lấy gợi ý, hoặc bấm trên bản đồ để đặt ghim.');
  };

  const selectSuggestion = (suggestion: LocationSuggestion) => {
    skipNextSearchRef.current = true;
    setFormData((prev) => ({
      ...prev,
      address: suggestion.displayName || suggestion.name,
      coordinates: suggestion.coordinates,
    }));
    setSuggestions([]);
    setLocationMessage('Đã cập nhật vị trí từ địa chỉ gợi ý.');
  };

  const handleCoordinateChange = async (coordinates: Coordinates) => {
    setFormData((prev) => ({
      ...prev,
      coordinates,
    }));
    setLocationMessage('Đang lấy địa chỉ gần nhất từ bản đồ...');

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    try {
      const result = await locationApi.reverseGeocode(coordinates, controller.signal);
      if (result) {
        skipNextSearchRef.current = true;
        setFormData((prev) => ({
          ...prev,
          coordinates,
          address: result.displayName || prev.address,
        }));
        setSuggestions([]);
        setLocationMessage('Đã cập nhật địa chỉ gần nhất từ bản đồ.');
      } else {
        setLocationMessage('Đã cập nhật tọa độ. Bạn có thể bổ sung địa chỉ nếu cần.');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setLocationMessage('Đã cập nhật tọa độ nhưng chưa lấy được địa chỉ.');
      }
    }
  };

  const saveArea = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    if (!formData.name.trim()) {
      setError('Vui lòng nhập tên vùng trồng.');
      return;
    }
    if (!formData.address.trim()) {
      setError('Vui lòng nhập địa chỉ hoặc chọn vị trí trên bản đồ.');
      return;
    }

    const payload: CreateFarmingAreaData & { status?: 'active' | 'inactive' } = {
      name: formData.name.trim(),
      address: formData.address.trim(),
      description: editingId ? formData.description.trim() : (formData.description.trim() || undefined),
      area_size: formData.areaSize ? Number(formData.areaSize) : undefined,
      coordinates: formData.coordinates,
      ...(editingId ? { status: formData.status } : {}),
    };

    if (
      payload.area_size !== undefined &&
      (!Number.isFinite(payload.area_size) || payload.area_size <= 0)
    ) {
      setError('Diện tích phải lớn hơn 0.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await farmingAreaApi.update(editingId, payload);
        setSuccess(`Đã cập nhật vùng trồng “${payload.name}”.`);
      } else {
        await farmingAreaApi.create(payload);
        setSuccess(`Đã tạo vùng trồng “${payload.name}”.`);
      }
      await loadAreas();
      resetForm();
    } catch (err: any) {
      setError(err?.message || 'Không lưu được vùng trồng.');
    } finally {
      setSubmitting(false);
    }
  };

  const editArea = (area: FarmingArea) => {
    skipNextSearchRef.current = true;
    setEditingId(area._id);
    setShowForm(true);
    setFormData({
      name: area.name,
      address: area.address,
      areaSize: typeof area.area_size === 'number' ? String(area.area_size) : '',
      description: area.description || '',
      status: area.status === 'inactive' ? 'inactive' : 'active',
      coordinates: area.coordinates,
    });
    setLocationMessage('Bạn có thể sửa địa chỉ, chọn gợi ý hoặc kéo ghim trên bản đồ.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const confirmDelete = async () => {
    if (!confirmDeleteArea || deletingId) return;
    const id = confirmDeleteArea._id;
    const areaName = confirmDeleteArea.name;
    setDeletingId(id);
    try {
      setError('');
      await farmingAreaApi.delete(id);
      setSuccess(`Đã xóa vùng trồng “${areaName}”.`);
      setConfirmDeleteArea(null);
      await loadAreas();
    } catch (err: any) {
      setError(err?.message || 'Không xóa được vùng trồng.');
      setConfirmDeleteArea(null);
    } finally {
      setDeletingId(null);
    }
  };

  if (loadError) return (
    <div className="feature-page farming-page" role="alert" style={{ padding: spacing[6], textAlign: 'center' }}>
      <p>{loadError}</p>
      <button type="button" onClick={() => void loadAreas()} style={{ minHeight: 44, padding: `0 ${spacing[5]}`, border: 0, borderRadius: borderRadius.lg, background: colors.primary[700], color: colors.surface, cursor: 'pointer' }}>Thử lại</button>
    </div>
  );

  return (
    <div className="feature-page farming-page" style={{ display: 'grid', gap: spacing[5] }}>
      <header className="feature-page-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing[4], flexWrap: 'wrap', marginBottom: 0 }}>
        <div>
          <span className="cert-eyebrow">BẢN ĐỒ VÙNG TRỒNG</span>
          <h1 style={{ margin: '4px 0 0', fontSize: typography.sizes['2xl'], fontWeight: typography.weights.bold }}>
            Quản lý vùng trồng
          </h1>
          <p style={{ margin: `${spacing[2]} 0 0`, color: colors.textSecondary, fontSize: typography.sizes.sm }}>
            Cập nhật địa chỉ, diện tích và tọa độ bản đồ để liên kết với hồ sơ truy xuất và chứng nhận.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          style={{
            border: 'none',
            borderRadius: borderRadius.lg,
            padding: `${spacing[3]} ${spacing[5]}`,
            background: colors.primary[700],
            color: colors.surface,
            fontWeight: typography.weights.semibold,
            cursor: 'pointer',
            minHeight: 42,
          }}
        >
          + Tạo vùng trồng mới
        </button>
      </header>

      <section className="cert-stats" style={{ marginBottom: 0 }} aria-label="Thống kê vùng trồng">
        <article><span>Tổng số vùng</span><strong>{stats.total}</strong></article>
        <article className="is-good"><span>Đã gắn bản đồ</span><strong>{stats.mapped}</strong></article>
        <article><span>Đang hoạt động</span><strong>{stats.active}</strong></article>
        <article><span>Tổng diện tích</span><strong>{stats.totalArea.toFixed(1)} ha</strong></article>
      </section>

      {error && (
        <div role="alert" className="cert-notice is-error" style={{ marginBottom: 0 }}>
          <span>{error}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button>
        </div>
      )}
      {success && (
        <div role="status" className="cert-notice is-success" style={{ marginBottom: 0 }}>
          <span>{success}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => setSuccess('')}>×</button>
        </div>
      )}

      {showForm && (
        <section className="feature-form-card" style={{ ...panelStyle, padding: spacing[6], display: 'grid', gap: spacing[6] }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: spacing[4], flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: typography.sizes.xl, fontWeight: typography.weights.bold }}>
                {editingId ? 'Cập nhật vùng trồng' : 'Tạo vùng trồng mới'}
              </h2>
              <p style={{ margin: `${spacing[2]} 0 0`, color: colors.textSecondary, fontSize: typography.sizes.sm }}>
                Nhập địa chỉ để lấy gợi ý, hoặc chọn vị trí trực tiếp trên bản đồ.
              </p>
            </div>
            <button type="button" onClick={resetForm} style={{ border: `1px solid ${colors.neutral[300]}`, borderRadius: borderRadius.xl, padding: `${spacing[3]} ${spacing[4]}`, background: colors.surface, color: colors.textSecondary, fontWeight: typography.weights.semibold, cursor: 'pointer' }}>
              Đóng biểu mẫu
            </button>
          </div>

          <form onSubmit={saveArea}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: spacing[6] }}>
              <div style={{ display: 'grid', gap: spacing[4] }}>
                <label style={{ display: 'grid', gap: spacing[2] }}>
                  <span style={{ fontWeight: typography.weights.semibold }}>Tên vùng trồng *</span>
                  <input value={formData.name} onChange={(event) => setFormData((prev) => ({ ...prev, name: event.target.value }))} placeholder="Ví dụ: Khu trồng rau hữu cơ Đà Lạt" style={inputStyle} />
                </label>

                <label style={{ display: 'grid', gap: spacing[2] }}>
                  <span style={{ fontWeight: typography.weights.semibold }}>Địa chỉ *</span>
                  <div style={{ position: 'relative' }}>
                    <input value={formData.address} onChange={(event) => setFormData((prev) => ({ ...prev, address: event.target.value }))} placeholder="Nhập xã, huyện, tỉnh hoặc địa điểm cụ thể" style={inputStyle} />
                    {(searching || suggestions.length > 0) && (
                      <div style={{ position: 'absolute', top: 'calc(100% + 8px)', left: 0, right: 0, zIndex: 10, ...panelStyle, overflow: 'hidden' }}>
                        {searching && <div style={{ padding: spacing[3], color: colors.textSecondary, fontSize: typography.sizes.sm }}>Đang tìm địa chỉ phù hợp...</div>}
                        {!searching && suggestions.map((suggestion) => (
                          <button key={suggestion.id} type="button" onClick={() => selectSuggestion(suggestion)} style={{ width: '100%', textAlign: 'left', border: 'none', borderTop: `1px solid ${colors.neutral[200]}`, background: colors.surface, padding: spacing[3], cursor: 'pointer' }}>
                            <div style={{ fontWeight: typography.weights.semibold, marginBottom: spacing[1] }}>{suggestion.name}</div>
                            <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary, lineHeight: 1.6 }}>{suggestion.displayName}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </label>

                <label style={{ display: 'grid', gap: spacing[2] }}>
                  <span style={{ fontWeight: typography.weights.semibold }}>Diện tích (ha)</span>
                  <input type="number" min="0" step="0.1" value={formData.areaSize} onChange={(event) => setFormData((prev) => ({ ...prev, areaSize: event.target.value }))} placeholder="Ví dụ: 2.5" style={inputStyle} />
                </label>

                {editingId && (
                  <label style={{ display: 'grid', gap: spacing[2] }}>
                    <span style={{ fontWeight: typography.weights.semibold }}>Trạng thái hoạt động</span>
                    <select value={formData.status} onChange={(event) => setFormData((prev) => ({ ...prev, status: event.target.value as 'active' | 'inactive' }))} style={inputStyle}>
                      <option value="active">Đang hoạt động</option>
                      <option value="inactive">Tạm dừng</option>
                    </select>
                  </label>
                )}

                <label style={{ display: 'grid', gap: spacing[2] }}>
                  <span style={{ fontWeight: typography.weights.semibold }}>Mô tả ngắn</span>
                  <textarea value={formData.description} onChange={(event) => setFormData((prev) => ({ ...prev, description: event.target.value }))} rows={5} placeholder="Mô tả cây trồng, quy mô, thông tin nhận biết..." style={{ ...inputStyle, resize: 'vertical', minHeight: 132 }} />
                </label>

                <div style={{ display: 'flex', gap: spacing[2], flexWrap: 'wrap' }}>
                  {formData.coordinates && (
                    <>
                      <span style={{ background: colors.primary[50], color: colors.primary[700], borderRadius: borderRadius.full, padding: `${spacing[2]} ${spacing[3]}`, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold }}>
                        Lat: {formData.coordinates.lat.toFixed(6)}
                      </span>
                      <span style={{ background: colors.neutral[100], color: colors.textSecondary, borderRadius: borderRadius.full, padding: `${spacing[2]} ${spacing[3]}`, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold }}>
                        Lng: {formData.coordinates.lng.toFixed(6)}
                      </span>
                    </>
                  )}
                </div>

                <div style={{ ...panelStyle, padding: spacing[4], background: colors.neutral[50] }}>
                  <div style={{ fontWeight: typography.weights.semibold, marginBottom: spacing[2] }}>Trạng thái vị trí</div>
                  <div style={{ color: colors.textSecondary, fontSize: typography.sizes.sm, lineHeight: 1.7 }}>
                    {locationMessage || 'Nhập địa chỉ để lấy gợi ý, hoặc kéo ghim trên bản đồ để chọn đúng vị trí.'}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: spacing[3], flexWrap: 'wrap' }}>
                  <button type="submit" disabled={submitting} style={{ border: 'none', borderRadius: borderRadius.xl, padding: `${spacing[4]} ${spacing[5]}`, background: submitting ? colors.neutral[400] : colors.primary[600], color: colors.surface, fontWeight: typography.weights.semibold, cursor: submitting ? 'not-allowed' : 'pointer' }}>
                    {submitting ? 'Đang lưu...' : editingId ? 'Cập nhật vùng trồng' : 'Lưu vùng trồng'}
                  </button>
                  <button type="button" onClick={resetForm} style={{ border: `1px solid ${colors.neutral[300]}`, borderRadius: borderRadius.xl, padding: `${spacing[4]} ${spacing[5]}`, background: colors.surface, color: colors.textSecondary, fontWeight: typography.weights.semibold, cursor: 'pointer' }}>
                    Hủy
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gap: spacing[4], alignContent: 'start' }}>
                <FarmingAreaMapPicker coordinates={formData.coordinates} address={formData.address} height={420} onCoordinatesChange={handleCoordinateChange} />
                <div style={{ ...panelStyle, padding: spacing[4], background: 'linear-gradient(180deg, rgba(240,253,244,0.9) 0%, rgba(255,255,255,0.95) 100%)' }}>
                  <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary, marginBottom: spacing[2] }}>
                    Bản ghi sẽ được lưu với
                  </div>
                  <div style={{ fontSize: typography.sizes.lg, fontWeight: typography.weights.bold, marginBottom: spacing[2] }}>
                    {formData.name.trim() || 'Tên vùng trồng sẽ hiện ở đây'}
                  </div>
                  <div style={{ color: colors.textSecondary, fontSize: typography.sizes.sm, lineHeight: 1.7 }}>
                    {formData.address.trim() || 'Địa chỉ và vị trí chọn trên bản đồ giúp trang chi tiết hiển thị rõ ràng hơn.'}
                  </div>
                </div>
              </div>
            </div>
          </form>
        </section>
      )}

      <section style={{ display: 'grid', gap: spacing[4] }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing[4], flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: typography.sizes.xl, fontWeight: typography.weights.bold }}>
              Danh sách vùng trồng ({filteredAreas.length})
            </h2>
            <p style={{ margin: `${spacing[1]} 0 0`, color: colors.textSecondary, fontSize: typography.sizes.sm }}>
              Xem nhanh vị trí, chủ sở hữu và tình trạng cập nhật bản đồ.
            </p>
          </div>
          <input
            type="search"
            aria-label="Tìm kiếm vùng trồng"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên vùng, địa chỉ, chủ sở hữu..."
            style={{
              height: 40,
              minWidth: 270,
              padding: '0 12px',
              border: '1px solid #d5e2da',
              borderRadius: 10,
              background: '#fff',
              color: '#17352a',
              fontSize: 13,
            }}
          />
        </div>

        {loading ? (
          <div style={{ ...panelStyle, padding: spacing[8], textAlign: 'center', color: colors.textSecondary }}>
            Đang tải danh sách vùng trồng...
          </div>
        ) : areas.length === 0 ? (
          <div style={{ ...panelStyle, padding: spacing[8], textAlign: 'center' }}>
            <div style={{ fontSize: typography.sizes['2xl'], fontWeight: typography.weights.bold, marginBottom: spacing[2] }}>
              Chưa có vùng trồng nào
            </div>
            <p style={{ margin: 0, color: colors.textSecondary, lineHeight: 1.7 }}>
              Tạo vùng đầu tiên để hiển thị bản đồ và liên kết với lô nông sản.
            </p>
            <button type="button" onClick={openCreateForm} style={{ marginTop: spacing[4], border: 'none', borderRadius: borderRadius.xl, padding: `${spacing[4]} ${spacing[5]}`, background: colors.primary[600], color: colors.surface, fontWeight: typography.weights.semibold, cursor: 'pointer' }}>
              Tạo vùng trồng
            </button>
          </div>
        ) : filteredAreas.length === 0 ? (
          <div style={{ ...panelStyle, padding: spacing[6], textAlign: 'center', color: colors.textSecondary }}>
            Không tìm thấy vùng trồng nào khớp với từ khóa “{search}”.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: spacing[5] }}>
            {filteredAreas.map((area) => (
              <article key={area._id} style={{ ...panelStyle, padding: spacing[5], display: 'grid', gap: spacing[4] }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: spacing[3], flexWrap: 'wrap', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: typography.sizes.xs, color: colors.textSecondary, marginBottom: spacing[1] }}>Vùng trồng</div>
                    <h3 style={{ margin: 0, fontSize: typography.sizes.xl, fontWeight: typography.weights.bold }}>{area.name}</h3>
                  </div>
                  <div style={{ display: 'flex', gap: spacing[2], flexWrap: 'wrap' }}>
                    <span style={{ borderRadius: borderRadius.full, padding: `${spacing[1]} ${spacing[3]}`, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold, ...(area.status === 'active' ? { background: colors.primary[50], color: colors.primary[700] } : { background: '#FEF3C7', color: '#B45309' }) }}>
                      {area.status === 'active' ? 'Đang hoạt động' : 'Tạm dừng'}
                    </span>
                    <button type="button" onClick={() => editArea(area)} style={{ border: `1px solid ${colors.neutral[300]}`, borderRadius: borderRadius.full, padding: `${spacing[1]} ${spacing[3]}`, background: colors.surface, color: colors.textSecondary, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold, cursor: 'pointer' }}>
                      Sửa
                    </button>
                    {isAdmin && (
                      <button type="button" disabled={deletingId === area._id} onClick={() => setConfirmDeleteArea(area)} style={{ border: 'none', borderRadius: borderRadius.full, padding: `${spacing[1]} ${spacing[3]}`, background: '#FEF2F2', color: '#B91C1C', fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold, cursor: deletingId === area._id ? 'not-allowed' : 'pointer' }}>
                        {deletingId === area._id ? 'Đang xóa...' : 'Xóa'}
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ color: colors.textSecondary, fontSize: typography.sizes.sm, lineHeight: 1.7 }}>{area.address}</div>
                {area.description && <div style={{ padding: spacing[4], borderRadius: borderRadius.xl, background: colors.neutral[50], color: colors.textSecondary, fontSize: typography.sizes.sm, lineHeight: 1.7 }}>{area.description}</div>}
                <FarmingAreaMap coordinates={area.coordinates} address={area.address} hideAddress title="Bản đồ khu vực" height={220} />
                <div style={{ display: 'flex', gap: spacing[2], flexWrap: 'wrap' }}>
                  <span style={{ background: colors.neutral[100], color: colors.textSecondary, borderRadius: borderRadius.full, padding: `${spacing[2]} ${spacing[3]}`, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold }}>
                    Diện tích: {areaText(area.area_size)}
                  </span>
                  <span style={{ background: colors.primary[50], color: colors.primary[700], borderRadius: borderRadius.full, padding: `${spacing[2]} ${spacing[3]}`, fontSize: typography.sizes.xs, fontWeight: typography.weights.semibold }}>
                    Chủ sở hữu: {ownerName(area)}
                  </span>
                </div>
                <div style={{ color: colors.textMuted, fontSize: typography.sizes.xs }}>
                  Cập nhật lần cuối: {new Date(area.updatedAt).toLocaleString('vi-VN')}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {confirmDeleteArea && (
        <div
          role="presentation"
          onMouseDown={(e) => e.target === e.currentTarget && !deletingId && setConfirmDeleteArea(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, display: 'grid', placeItems: 'center', padding: 18, background: 'rgba(10, 26, 18, 0.56)', backdropFilter: 'blur(4px)' }}
        >
          <section
            className="area-confirm-modal"
            role="dialog"
            aria-modal="true"
            style={{ width: 'min(440px, 100%)', padding: 22, borderRadius: 16, background: '#fff', border: '1px solid #d9e3dc', boxShadow: '0 24px 60px rgba(6,38,24,0.22)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
              <div>
                <span className="cert-eyebrow">XÁC NHẬN XÓA</span>
                <h2 style={{ margin: '4px 0 0', fontSize: 19 }}>Xóa vùng trồng?</h2>
              </div>
              <button type="button" aria-label="Đóng" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteArea(null)} style={{ width: 32, height: 32, border: '1px solid #e2e8e4', borderRadius: 8, background: '#f8faf9', fontSize: 18, cursor: 'pointer' }}>×</button>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.6, color: '#475569' }}>
              Bạn có chắc muốn xóa vùng trồng <strong>{confirmDeleteArea.name}</strong>? Nếu vùng đang gắn với lô nông sản, chứng nhận hoặc camera, hệ thống sẽ từ chối xóa để bảo toàn dữ liệu.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" disabled={Boolean(deletingId)} onClick={() => setConfirmDeleteArea(null)} style={{ minHeight: 38, padding: '0 14px', borderRadius: 10, border: '1px solid #d5e2da', background: '#fff', color: '#17352a', fontWeight: 700, cursor: 'pointer' }}>Hủy</button>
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

export default FarmingAreaPage;
