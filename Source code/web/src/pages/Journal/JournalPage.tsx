import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axiosClient from '../../core/api/axiosClient';
import { productApi } from '../../core/api/product.api';
import { traceEventApi } from '../../core/api/traceEvent.api';
import { useAuth } from '../../core/hooks/useAuth';
import type { EventType, Product, TraceEvent } from '../../core/types';
import './JournalPage.css';

const eventOptions: Array<{ value: EventType; label: string; icon: string; hint: string }> = [
  { value: 'SEEDING', label: 'Gieo hạt', icon: '01', hint: 'Giống, mật độ và thời điểm xuống giống' },
  { value: 'FERTILIZING', label: 'Bón phân', icon: '02', hint: 'Loại phân, liều lượng và cách sử dụng' },
  { value: 'WATERING', label: 'Tưới nước', icon: '03', hint: 'Phương pháp tưới và điều kiện nguồn nước' },
  { value: 'PEST_CONTROL', label: 'Phòng trừ sâu bệnh', icon: '04', hint: 'Biện pháp xử lý và thuốc bảo vệ thực vật' },
  { value: 'HARVESTING', label: 'Thu hoạch', icon: '05', hint: 'Sản lượng, thời điểm và điều kiện thu hoạch' },
  { value: 'PACKAGING', label: 'Đóng gói', icon: '06', hint: 'Quy cách đóng gói và bảo quản' },
  { value: 'SHIPPING', label: 'Vận chuyển', icon: '07', hint: 'Phương tiện, tuyến đường và điều kiện vận chuyển' },
];

const onChainStatusText = (status: TraceEvent['onChainStatus']) => {
  if (status === 'confirmed') return 'Đã xác thực trên Blockchain';
  if (status === 'failed') return 'Chưa đồng bộ Blockchain (đã lưu nội bộ)';
  if (status === 'skipped') return 'Lưu nội bộ (chưa bật Blockchain)';
  return 'Đang xử lý đồng bộ';
};

const eventDetailHint: Record<EventType, { materialLabel: string; materialPlaceholder: string; dosageLabel: string; dosagePlaceholder: string }> = {
  SEEDING: { materialLabel: 'Giống sử dụng', materialPlaceholder: 'VD: Dưa lưới Ichiba F1', dosageLabel: 'Mật độ / số lượng', dosagePlaceholder: 'VD: 2.000 cây / nhà màng' },
  FERTILIZING: { materialLabel: 'Loại phân bón', materialPlaceholder: 'VD: Phân hữu cơ vi sinh', dosageLabel: 'Liều lượng', dosagePlaceholder: 'VD: 15 kg / 1.000 m²' },
  WATERING: { materialLabel: 'Nguồn nước / hệ thống', materialPlaceholder: 'VD: Tưới nhỏ giọt tự động', dosageLabel: 'Thời lượng / lưu lượng', dosagePlaceholder: 'VD: 25 phút · pH 6.5' },
  PEST_CONTROL: { materialLabel: 'Biện pháp / chế phẩm', materialPlaceholder: 'VD: Bẫy dính vàng sinh học', dosageLabel: 'Liều lượng / thời gian cách ly', dosagePlaceholder: 'VD: Không hóa chất / cách ly 7 ngày' },
  HARVESTING: { materialLabel: 'Tiêu chuẩn thu hoạch', materialPlaceholder: 'VD: Độ Brix >= 14%', dosageLabel: 'Sản lượng thu được', dosagePlaceholder: 'VD: 450 kg' },
  PACKAGING: { materialLabel: 'Quy cách đóng gói', materialPlaceholder: 'VD: Thùng carton 6 trái + tem QR', dosageLabel: 'Số lượng thùng / kiện', dosagePlaceholder: 'VD: 75 thùng' },
  SHIPPING: { materialLabel: 'Phương tiện / tuyến', materialPlaceholder: 'VD: Xe lạnh 8°C · Củ Chi → TP.HCM', dosageLabel: 'Nhiệt độ bảo quản', dosagePlaceholder: 'VD: 8°C - 10°C' },
  STATUS_UPDATE: { materialLabel: 'Thông số liên quan', materialPlaceholder: 'Nhập thông tin bổ sung...', dosageLabel: 'Ghi chú định lượng', dosagePlaceholder: 'Nhập nếu có...' },
};

const eventShortLabel: Record<string, string> = {
  SEEDING: 'Gieo hạt',
  FERTILIZING: 'Bón phân',
  WATERING: 'Tưới nước',
  PEST_CONTROL: 'Phòng trừ sâu bệnh',
  HARVESTING: 'Thu hoạch',
  PACKAGING: 'Đóng gói',
  SHIPPING: 'Vận chuyển',
  STATUS_UPDATE: 'Cập nhật trạng thái',
};

const formatShortDate = (value?: string) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
};

const errorMessage = (error: unknown) => {
  if (typeof error === 'object' && error && 'message' in error && typeof error.message === 'string') return error.message;
  return 'Không thể hoàn thành thao tác. Vui lòng thử lại.';
};

const JournalPage: React.FC = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const requestedProductId = params.get('product') || params.get('productId') || '';
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState(requestedProductId);
  const [lockedNotice, setLockedNotice] = useState('');
  const [eventType, setEventType] = useState<EventType>('SEEDING');
  const [description, setDescription] = useState('');
  const [operatorName, setOperatorName] = useState(() => user?.name || '');
  const [material, setMaterial] = useState('');
  const [dosage, setDosage] = useState('');
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [recentEvents, setRecentEvents] = useState<TraceEvent[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<TraceEvent | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setError('');
    setLockedNotice('');
    const req = user?.role === 'farmer' ? productApi.getMine() : productApi.getAll();
    req
      .then(({ data }) => {
        if (!active) return;
        const all = data.products || [];
        const editable = all.filter((item) => item.status !== 'completed' && item.status !== 'recalled');
        setProducts(editable);
        if (requestedProductId) {
          const foundEditable = editable.find((item) => item._id === requestedProductId);
          if (foundEditable) {
            setProductId(foundEditable._id);
          } else {
            const locked = all.find((item) => item._id === requestedProductId);
            if (locked) {
              setLockedNotice(`Lô "${locked.name}" đã hoàn tất hoặc bị thu hồi nên không thể ghi thêm nhật ký mới.`);
            }
            setProductId(editable[0]?._id || '');
          }
        } else {
          setProductId((current) => editable.some((item) => item._id === current) ? current : editable[0]?._id || '');
        }
      })
      .catch(() => { if (active) setLoadFailed(true); })
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [reloadCount, requestedProductId, user?.role]);

  const selectedProduct = useMemo(() => products.find((item) => item._id === productId), [products, productId]);
  const selectedEvent = eventOptions.find((item) => item.value === eventType)!;
  const detailMeta = eventDetailHint[eventType] || eventDetailHint.SEEDING;

  useEffect(() => {
    if (!productId) {
      setRecentEvents([]);
      return;
    }
    let active = true;
    setRecentLoading(true);
    traceEventApi
      .getByProduct(productId)
      .then(({ data }) => {
        if (!active) return;
        const sorted = [...(data.events || [])].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setRecentEvents(sorted.slice(0, 3));
      })
      .catch(() => {
        if (active) setRecentEvents([]);
      })
      .finally(() => {
        if (active) setRecentLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const mediaPreviews = useMemo(
    () =>
      mediaFiles.map((file) => ({
        file,
        isImage: file.type.startsWith('image/'),
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '',
      })),
    [mediaFiles]
  );

  useEffect(() => {
    return () => {
      mediaPreviews.forEach((item) => {
        if (item.url) URL.revokeObjectURL(item.url);
      });
    };
  }, [mediaPreviews]);

  const handleMediaChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(event.target.files || []);
    event.target.value = '';
    if (!incoming.length) return;
    const issues: string[] = [];
    const accepted: File[] = [];
    for (const file of incoming) {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isImage && !isVideo) {
        issues.push(`${file.name}: định dạng không được hỗ trợ.`);
      } else if (isImage && file.size > 5 * 1024 * 1024) {
        issues.push(`${file.name}: ảnh vượt quá 5 MB.`);
      } else if (isVideo && file.size > 50 * 1024 * 1024) {
        issues.push(`${file.name}: video vượt quá 50 MB.`);
      } else {
        accepted.push(file);
      }
    }
    const available = Math.max(0, 5 - mediaFiles.length);
    if (accepted.length > available) {
      issues.push('Mỗi sự kiện đính kèm tối đa 5 tệp.');
    }
    if (issues.length) setError(issues.join(' '));
    else setError('');
    setMediaFiles((current) => [...current, ...accepted.slice(0, available)]);
  };

  const removeMediaFile = (index: number) => {
    setMediaFiles((current) => current.filter((_, i) => i !== index));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setCreated(null);
    if (!productId || !description.trim()) {
      setError('Vui lòng chọn lô và nhập mô tả hoạt động.');
      return;
    }
    try {
      setSubmitting(true);
      const uploadedImages: Array<{ path: string; filename: string }> = [];
      const uploadedVideos: Array<{ path: string; filename: string; mimeType?: string }> = [];

      if (mediaFiles.length > 0) {
        const formData = new FormData();
        mediaFiles.forEach((file) => formData.append('files', file));
        const uploadRes = await axiosClient.post<{
          files: Array<{ path: string; filename: string; mimeType?: string; mediaType?: 'image' | 'video' }>;
        }>('/upload/media', formData, { headers: { 'Content-Type': 'multipart/form-data' } });

        for (const file of uploadRes.data.files || []) {
          if (file.mediaType === 'video' || file.mimeType?.startsWith('video/')) {
            uploadedVideos.push({ path: file.path, filename: file.filename, mimeType: file.mimeType });
          } else {
            uploadedImages.push({ path: file.path, filename: file.filename });
          }
        }
      }

      const details: Record<string, string> = {};
      if (operatorName.trim()) details.operator = operatorName.trim();
      if (material.trim()) details.material = material.trim();
      if (dosage.trim()) details.dosage = dosage.trim();

      const { data } = await traceEventApi.create({
        product: productId,
        eventType,
        description: description.trim(),
        details: Object.keys(details).length ? details : undefined,
        images: uploadedImages.length ? uploadedImages : undefined,
        videos: uploadedVideos.length ? uploadedVideos : undefined,
      });
      setCreated(data.traceEvent);
      setRecentEvents((current) => [data.traceEvent, ...current].slice(0, 3));
      setDescription('');
      setMaterial('');
      setDosage('');
      setMediaFiles([]);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="journal-state"><i />Đang tải danh sách lô...</div>;
  if (loadFailed) return <div className="journal-state" role="alert">Không tải được danh sách lô. <button type="button" onClick={() => setReloadCount((count) => count + 1)}>Thử lại</button></div>;

  return (
    <div className="journal-page">
      <header className="journal-heading">
        <div><span>NHẬT KÝ SẢN XUẤT</span><h1>Ghi hoạt động canh tác</h1><p>Cập nhật từng công đoạn để hoàn thiện hồ sơ truy xuất minh bạch.</p></div>
        {selectedProduct && selectedProduct.status !== 'draft' && (
          <Link to={`/trace/${selectedProduct.batch_code || selectedProduct._id}`}>Xem hồ sơ truy xuất <b>↗</b></Link>
        )}
      </header>

      <div className="journal-layout">
        <form className="journal-form" onSubmit={submit}>
          {lockedNotice && <div className="journal-message is-error" role="status">{lockedNotice}</div>}
          <div className="journal-section-head"><span>01</span><div><h2>Chọn lô nông sản</h2><p>Chỉ hiển thị các lô đang có thể cập nhật.</p></div></div>
          {!products.length ? <div className="journal-empty">Không có lô đang theo dõi. <Link to="/products">Tạo hoặc cập nhật lô</Link></div> : <label className="journal-field">Lô nông sản<select value={productId} onChange={(event) => setProductId(event.target.value)} required>{products.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.batch_code || item._id.slice(-8).toUpperCase()}</option>)}</select></label>}

          <div className="journal-section-head"><span>02</span><div><h2>Loại hoạt động</h2><p>Chọn công đoạn vừa được thực hiện.</p></div></div>
          <div className="journal-event-grid" role="radiogroup" aria-label="Loại hoạt động">{eventOptions.map((item) => <button aria-checked={eventType === item.value} className={eventType === item.value ? 'is-active' : ''} key={item.value} onClick={() => setEventType(item.value)} role="radio" type="button"><b>{item.icon}</b><span><strong>{item.label}</strong><small>{item.hint}</small></span></button>)}</div>

          <div className="journal-section-head"><span>03</span><div><h2>Mô tả & bằng chứng thực tế</h2><p>Thông tin và hình ảnh/video sẽ xuất hiện trong dòng thời gian truy xuất.</p></div></div>
          <label className="journal-field">Nội dung hoạt động *<textarea rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={`Mô tả ${selectedEvent.label.toLowerCase()}: diễn biến thực tế, tình trạng cây trồng/vật nuôi...`} required /></label>
          <div className="journal-details-grid">
            <label className="journal-field">
              <span>{detailMeta.materialLabel} (tùy chọn)</span>
              <input type="text" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder={detailMeta.materialPlaceholder} />
            </label>
            <label className="journal-field">
              <span>{detailMeta.dosageLabel} (tùy chọn)</span>
              <input type="text" value={dosage} onChange={(e) => setDosage(e.target.value)} placeholder={detailMeta.dosagePlaceholder} />
            </label>
            <label className="journal-field journal-field--wide">
              <span>Người thực hiện (tùy chọn)</span>
              <input type="text" value={operatorName} onChange={(e) => setOperatorName(e.target.value)} placeholder="Tên kỹ thuật viên hoặc nông hộ thực hiện" />
            </label>
          </div>
          <div className="journal-field">
            <span>Ảnh hoặc video đính kèm (tùy chọn, tối đa 5 tệp)</span>
            <label className="journal-upload">
              <input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple onChange={handleMediaChange} />
              <span className="journal-upload__icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 16V4m0 0-5 5m5-5 5 5" />
                  <path d="M4 15v5h16v-5" />
                </svg>
              </span>
              <strong>Chọn ảnh hoặc video từ thiết bị</strong>
              <small>Hỗ trợ JPG, PNG, WEBP, MP4, WEBM ({mediaFiles.length}/5 tệp đã chọn)</small>
            </label>
            {mediaPreviews.length > 0 && (
              <div className="journal-file-grid">
                {mediaPreviews.map((item, index) => (
                  <div className="journal-file-chip" key={`${item.file.name}-${item.file.lastModified}-${index}`}>
                    {item.isImage ? (
                      <img src={item.url} alt="" />
                    ) : (
                      <span className="journal-file-chip__vid">VIDEO</span>
                    )}
                    <span className="journal-file-chip__name" title={item.file.name}>{item.file.name}</span>
                    <button type="button" onClick={() => removeMediaFile(index)} aria-label={`Bỏ ${item.file.name}`}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <div className="journal-message is-error" role="alert">{error}</div>}
          {created && <div className="journal-message is-success" role="status"><strong>Đã ghi nhật ký thành công</strong><span>Blockchain: {onChainStatusText(created.onChainStatus)}</span></div>}
          <footer><button type="submit" disabled={submitting || !products.length}>{submitting ? 'Đang ghi nhận...' : 'Ghi vào nhật ký'}</button></footer>
        </form>

        <aside className="journal-summary">
          <span>TÓM TẮT BẢN GHI</span><h2>{selectedEvent.label}</h2>
          {selectedProduct ? (
            <>
              <div className="journal-product">
                <i aria-hidden="true">
                  {selectedProduct.type === 'Plant' ? (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 21V11" />
                      <path d="M12 13C7 13 4 9.5 4 5c4.5 0 8 2.5 8 8Z" />
                      <path d="M12 11c0-4.5 3.5-7 8-7 0 4.5-3 7-8 7Z" />
                    </svg>
                  ) : (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 10c0-2.5 2-4 5-4h4c3 0 5 1.5 5 4v5a2 2 0 0 1-2 2h-1v3h-2v-3H10v3H8v-3H7a2 2 0 0 1-2-2v-5Z" />
                    </svg>
                  )}
                </i>
                <div><strong>{selectedProduct.name}</strong><small>{selectedProduct.batch_code || selectedProduct._id.slice(-8).toUpperCase()}</small></div>
              </div>
              <dl>
                <div><dt>Xuất xứ</dt><dd>{selectedProduct.origin || 'Chưa cập nhật'}</dd></div>
                <div><dt>Loại lô</dt><dd>{selectedProduct.type === 'Plant' ? 'Cây trồng' : 'Vật nuôi'}</dd></div>
                <div><dt>Trạng thái</dt><dd>{selectedProduct.status === 'active' ? 'Đang theo dõi' : 'Bản nháp'}</dd></div>
                <div><dt>Số lượng hiện tại</dt><dd>{selectedProduct.current_quantity ?? 0} {selectedProduct.unit || 'kg'}</dd></div>
              </dl>
              <div className="journal-recent">
                <div className="journal-recent__head">
                  <strong>Sự kiện gần nhất của lô</strong>
                  <Link to={`/products/${selectedProduct._id}`}>Xem tất cả</Link>
                </div>
                {recentLoading ? (
                  <p className="journal-recent__empty">Đang tải nhật ký gần nhất...</p>
                ) : !recentEvents.length ? (
                  <p className="journal-recent__empty">Chưa có sự kiện nào được ghi cho lô này.</p>
                ) : (
                  <ul>
                    {recentEvents.map((ev) => (
                      <li key={ev._id}>
                        <div>
                          <span>{eventShortLabel[ev.eventType] || ev.eventType}</span>
                          <time>{formatShortDate(ev.createdAt)}</time>
                        </div>
                        <p>{ev.description}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : <p>Chưa có lô được chọn.</p>}
          <div className="journal-chain-note"><b>✓</b><p><strong>Sẵn sàng xác thực</strong><span>Sự kiện được gửi tới hệ thống blockchain ngay sau khi lưu.</span></p></div>
        </aside>
      </div>
    </div>
  );
};

export default JournalPage;
