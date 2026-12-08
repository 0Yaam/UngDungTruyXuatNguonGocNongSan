import React, { useMemo, useState } from 'react';
import type { LiveCamera } from '../../core/types';
import PhoneCameraPlayer from './PhoneCameraPlayer';
import { colors, spacing, borderRadius, shadows, typography } from '../../core/theme';

const parseHttpUrl = (url: string): URL | null => {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
};

const YOUTUBE_ID_RE = /^[\w-]{11}$/;

const extractYoutubeId = (parsed: URL, host: string): string | null => {
  const segments = parsed.pathname.split('/').filter(Boolean);
  let candidate: string | null = null;
  if (host === 'youtu.be') {
    candidate = segments[0] || null;
  } else if (parsed.pathname === '/watch') {
    candidate = parsed.searchParams.get('v');
  } else if (
    segments.length >= 2 &&
    (segments[0] === 'live' || segments[0] === 'embed' || segments[0] === 'shorts')
  ) {
    candidate = segments[1];
  }
  return candidate && YOUTUBE_ID_RE.test(candidate) ? candidate : null;
};

const toEmbedUrl = (url: string): string | null => {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'www.youtube-nocookie.com' ||
    host === 'youtu.be'
  ) {
    const youtubeId = extractYoutubeId(parsed, host);
    if (youtubeId) {
      return `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&mute=1&playsinline=1&rel=0`;
    }
  }

  if (host === 'player.vimeo.com' && parsed.pathname.startsWith('/video/')) {
    const videoIdMatch = parsed.pathname.match(/^\/video\/(\d+)/);
    if (videoIdMatch) {
      return `https://player.vimeo.com/video/${videoIdMatch[1]}?autoplay=1&muted=1`;
    }
  }

  if (host === 'vimeo.com' || host === 'www.vimeo.com') {
    const vimeoMatch = parsed.pathname.match(/^\/(\d+)/);
    if (vimeoMatch) {
      return `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1&muted=1`;
    }
  }

  return null;
};

const LiveStreamPlayer: React.FC<{ camera: LiveCamera }> = ({ camera }) => {
  const isPhoneCamera = camera.stream_url.trim().toLowerCase().startsWith('phone://');
  const embedUrl = useMemo(() => toEmbedUrl(camera.stream_url), [camera.stream_url]);
  const safeVideoUrl = useMemo(() => parseHttpUrl(camera.stream_url)?.href ?? null, [camera.stream_url]);

  if (isPhoneCamera) {
    return <PhoneCameraPlayer streamUrl={camera.stream_url} name={camera.name} />;
  }

  if (embedUrl) {
    return (
      <iframe
        title={camera.name}
        src={embedUrl}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        style={{
          width: '100%',
          aspectRatio: '16 / 9',
          border: 'none',
          borderRadius: borderRadius.lg,
          background: '#000',
        }}
      />
    );
  }

  if (!safeVideoUrl) {
    return (
      <div
        style={{
          width: '100%',
          aspectRatio: '16 / 9',
          borderRadius: borderRadius.lg,
          background: '#111827',
          color: '#e5e7eb',
          display: 'grid',
          placeItems: 'center',
          fontSize: typography.sizes.sm,
        }}
      >
        Đường dẫn luồng camera không hợp lệ.
      </div>
    );
  }

  return (
    <video
      src={safeVideoUrl}
      controls
      autoPlay
      muted
      playsInline
      style={{
        width: '100%',
        aspectRatio: '16 / 9',
        borderRadius: borderRadius.lg,
        background: '#000',
      }}
    >
      Trình duyệt không hỗ trợ phát stream này.
    </video>
  );
};

interface LiveStreamSectionProps {
  cameras?: LiveCamera[];
}

const getCameraKey = (camera: LiveCamera, index: number) =>
  camera._id || `${camera.name}-${camera.stream_url}-${index}`;

const LiveStreamSection: React.FC<LiveStreamSectionProps> = ({ cameras = [] }) => {
  const activeCameras = cameras.filter((camera) => camera.is_active !== false);
  const [selectedKey, setSelectedKey] = useState<string | null>(
    activeCameras[0] ? getCameraKey(activeCameras[0], 0) : null
  );

  if (activeCameras.length === 0) {
    return null;
  }

  const selectedEntry =
    activeCameras.find((camera, index) => getCameraKey(camera, index) === selectedKey) ??
    activeCameras[0];
  const selectedIndex = activeCameras.indexOf(selectedEntry);
  const activeSelectedKey = getCameraKey(selectedEntry, selectedIndex >= 0 ? selectedIndex : 0);
  const selectedCamera = selectedEntry;

  return (
    <div
      style={{
        background: colors.surface,
        borderRadius: borderRadius.xl,
        padding: spacing[6],
        border: `1px solid ${colors.neutral[200]}`,
        boxShadow: shadows.sm,
        marginBottom: spacing[6],
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: spacing[3],
          marginBottom: spacing[5],
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: borderRadius.lg,
            background: '#fee2e2',
            color: '#dc2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 22,
          }}
        >
          📹
        </div>
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: typography.sizes.xl,
              fontWeight: typography.weights.bold,
            }}
          >
            Camera trực tiếp
          </h2>
          <p
            style={{
              margin: `${spacing[1]} 0 0`,
              color: colors.textSecondary,
              fontSize: typography.sizes.sm,
            }}
          >
            {activeCameras.length} camera đang hoạt động tại vùng sản xuất
          </p>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: spacing[5],
        }}
      >
        <div>
          <LiveStreamPlayer camera={selectedCamera} />
          <div style={{ marginTop: spacing[3] }}>
            <div
              style={{
                fontWeight: typography.weights.semibold,
                fontSize: typography.sizes.base,
              }}
            >
              {selectedCamera.name}
            </div>
            {selectedCamera.location && (
              <div
                style={{
                  color: colors.textSecondary,
                  fontSize: typography.sizes.sm,
                  marginTop: spacing[1],
                }}
              >
                📍 {selectedCamera.location}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: spacing[3] }}>
          {activeCameras.map((camera, index) => {
            const key = getCameraKey(camera, index);
            const isSelected = key === activeSelectedKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedKey(key)}
                style={{
                  textAlign: 'left',
                  padding: spacing[4],
                  borderRadius: borderRadius.lg,
                  border: isSelected
                    ? `2px solid ${colors.primary[600]}`
                    : `1px solid ${colors.neutral[200]}`,
                  background: isSelected ? colors.primary[50] : colors.neutral[50],
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: spacing[2],
                    marginBottom: spacing[1],
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: '#ef4444',
                      boxShadow: '0 0 0 3px rgba(239,68,68,0.25)',
                    }}
                  />
                  <span
                    style={{
                      fontWeight: typography.weights.semibold,
                      fontSize: typography.sizes.sm,
                      color: colors.textPrimary,
                    }}
                  >
                    LIVE
                  </span>
                </div>
                <div style={{ fontWeight: typography.weights.medium }}>
                  {camera.name}
                </div>
                {camera.location && (
                  <div
                    style={{
                      fontSize: typography.sizes.xs,
                      color: colors.textSecondary,
                      marginTop: spacing[1],
                    }}
                  >
                    {camera.location}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LiveStreamSection;
