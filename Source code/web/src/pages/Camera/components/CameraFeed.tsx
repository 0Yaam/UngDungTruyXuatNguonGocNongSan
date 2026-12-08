import React, { useEffect, useMemo, useRef, useState } from 'react';
import PhoneCameraPlayer from '../../../components/LiveStream/PhoneCameraPlayer';
import { Camera, CameraTaskRun, cameraApi } from '../../../core/api/camera.api';

interface CameraFeedProps {
  camera: Camera;
  compact?: boolean;
  aiTaskKey?: string;
}

interface FrameSize {
  width: number;
  height: number;
}

const parseSafeHttpUrl = (value?: string): string | null => {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
};

const CameraFeed: React.FC<CameraFeedProps> = ({ camera, compact = false, aiTaskKey }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const [analysis, setAnalysis] = useState<Pick<CameraTaskRun, 'status' | 'confidence' | 'result'>>();
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [frameSize, setFrameSize] = useState<FrameSize>({ width: 0, height: 0 });
  const [phoneLiveOnline, setPhoneLiveOnline] = useState(camera.status === 'online');
  const playbackUrl =
    camera.source_type === 'mediamtx'
      ? (camera.stream_urls?.webrtc || camera.playback_url)
      : camera.playback_url;
  const isPhoneCamera =
    camera.source_type === 'phone' ||
    camera.playback_url.trim().toLowerCase().startsWith('phone://');
  const safePlaybackUrl = useMemo(() => parseSafeHttpUrl(playbackUrl), [playbackUrl]);

  useEffect(() => {
    setPhoneLiveOnline(camera.status === 'online');
  }, [camera._id, camera.status]);

  useEffect(() => {
    const element = frameRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setFrameSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const phoneOffline = isPhoneCamera && !phoneLiveOnline && camera.status === 'offline';

    if (!aiTaskKey || compact || phoneOffline) {
      setAnalysis(undefined);
      setAnalyzing(false);
      setAnalysisError(
        phoneOffline && aiTaskKey
          ? 'Camera điện thoại đang ngoại tuyến. Hãy mở ứng dụng phát camera hoặc tải ảnh lên ở bảng bên phải.'
          : ''
      );
      return;
    }
    let stopped = false;
    let paused = false;
    let timer: number | undefined;
    let consecutiveErrors = 0;

    const detect = async () => {
      if (stopped || paused) return;
      setAnalyzing(true);
      try {
        const response = await cameraApi.preview(camera._id, aiTaskKey);
        if (!stopped) {
          consecutiveErrors = 0;
          setAnalysis(response.data.analysis);
          setAnalysisError('');
        }
      } catch (error: any) {
        if (!stopped) {
          consecutiveErrors += 1;
          const status = error?.response?.status;
          const msg =
            error?.response?.data?.message ||
            error?.response?.data?.msg ||
            'Không thể phân tích khung hình hiện tại.';
          if (status === 400 || status === 403 || status === 404 || consecutiveErrors >= 3) {
            paused = true;
            setAnalysisError(`${msg} (Đã tạm dừng tự động quét)`);
            setAnalyzing(false);
            return;
          }
          setAnalysisError(msg);
        }
      } finally {
        if (!stopped) {
          setAnalyzing(false);
          if (!paused && consecutiveErrors < 3) {
            const nextDelay = consecutiveErrors === 0 ? 2200 : consecutiveErrors * 4500;
            timer = window.setTimeout(detect, nextDelay);
          }
        }
      }
    };
    timer = window.setTimeout(detect, 300);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [
    aiTaskKey,
    camera._id,
    camera.status,
    compact,
    isPhoneCamera,
    phoneLiveOnline,
  ]);

  const detections = analysis?.result?.detections || [];
  const topDisease = analysis?.result?.top_disease;
  const sourceWidth = analysis?.result?.source_width || 16;
  const sourceHeight = analysis?.result?.source_height || 9;
  const fitted = useMemo(() => {
    const scale = Math.min(frameSize.width / sourceWidth, frameSize.height / sourceHeight);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    return { width, height, left: (frameSize.width - width) / 2, top: (frameSize.height - height) / 2 };
  }, [frameSize, sourceHeight, sourceWidth]);

  let media: React.ReactNode;
  if (isPhoneCamera) {
    media = (
      <PhoneCameraPlayer
        streamUrl={camera.playback_url}
        name={camera.name}
        onOnlineChange={setPhoneLiveOnline}
      />
    );
  } else if (!safePlaybackUrl) {
    media = (
      <div className="camera-live-media" style={{ display: 'grid', placeItems: 'center', color: '#e5e7eb', background: '#111827', padding: 16, textAlign: 'center' }}>
        Đường dẫn luồng camera không hợp lệ.
      </div>
    );
  } else if (camera.source_type === 'mjpeg' || /\.(jpe?g|png)(\?|$)/i.test(safePlaybackUrl)) {
    media = <img className="camera-live-media" src={safePlaybackUrl} alt={`Camera ${camera.name}`} />;
  } else if (camera.source_type === 'hls') {
    media = <video className="camera-live-media" src={safePlaybackUrl} controls autoPlay muted playsInline />;
  } else {
    media = (
      <iframe
        className="camera-live-media"
        src={safePlaybackUrl}
        title={camera.name}
        loading={compact ? 'lazy' : 'eager'}
        allow="autoplay; fullscreen; picture-in-picture"
      />
    );
  }

  return (
    <div ref={frameRef} className="camera-feed-frame">
      {media}
      {aiTaskKey && !compact && (
        <div className="camera-detection-layer" aria-live="polite">
          <span className={`camera-detection-state${analysisError ? ' is-error' : ''}`}>
            {analysisError ||
              (analyzing
                ? 'AI đang quét khung hình…'
                : detections.length
                  ? `${detections.length} vùng được phát hiện`
                  : topDisease
                    ? 'Đã phân loại khung hình'
                    : 'Sẵn sàng phân tích khung hình')}
          </span>
          {detections.map((detection, index) => (
            <div
              key={`${detection.disease_name}-${index}`}
              className={`camera-detection-box${detection.is_healthy ? ' is-healthy' : ''}`}
              style={{
                left: fitted.left + detection.box.x * fitted.width,
                top: fitted.top + detection.box.y * fitted.height,
                width: detection.box.width * fitted.width,
                height: detection.box.height * fitted.height,
              }}
            >
              <span>{detection.disease_name} · {(detection.confidence * 100).toFixed(0)}%</span>
            </div>
          ))}
          {!detections.length && topDisease && (
            <div className="camera-classification-result">
              {topDisease.disease_name} · {(topDisease.confidence * 100).toFixed(1)}%
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default React.memo(CameraFeed);
