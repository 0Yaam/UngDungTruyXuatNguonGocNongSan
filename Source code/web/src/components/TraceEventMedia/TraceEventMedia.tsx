import React from 'react';
import type { TraceMedia } from '../../core/types';

interface TraceEventMediaProps {
  images?: TraceMedia[];
  videos?: TraceMedia[];
}

const mediaUrl = (media: TraceMedia): string | null => {
  const raw = typeof media === 'string' ? media : media?.path;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\u0000-\u001F\u007F\\]/.test(trimmed)) return null;
  const normalized = trimmed.startsWith('uploads/') ? `/${trimmed}` : trimmed;
  if (normalized.startsWith('/uploads/')) {
    try {
      const decoded = decodeURIComponent(normalized);
      if (
        normalized.includes('..') ||
        decoded.includes('..') ||
        decoded.includes('\\') ||
        normalized.length <= '/uploads/'.length
      ) {
        return null;
      }
      return normalized;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(normalized);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname
      ? parsed.href
      : null;
  } catch {
    return null;
  }
};

const mediaName = (media: TraceMedia, fallback: string) =>
  typeof media === 'string' ? media.split('/').pop() || fallback : media.filename || fallback;

const TraceEventMedia: React.FC<TraceEventMediaProps> = ({
  images = [],
  videos = [],
}) => {
  const safeImages = images
    .map((image) => ({ image, src: mediaUrl(image) }))
    .filter((entry): entry is { image: TraceMedia; src: string } => Boolean(entry.src));
  const safeVideos = videos
    .map((video) => ({ video, src: mediaUrl(video) }))
    .filter((entry): entry is { video: TraceMedia; src: string } => Boolean(entry.src));

  if (!safeImages.length && !safeVideos.length) return null;

  return (
    <div
      aria-label="Hình ảnh và video nhật ký"
      style={{
        display: 'grid',
        gridTemplateColumns:
          safeImages.length + safeVideos.length === 1
            ? 'minmax(0, 420px)'
            : 'repeat(auto-fill, minmax(min(100%, 220px), 320px))',
        gap: 12,
        marginBottom: 16,
      }}
    >
      {safeImages.map(({ image, src }, index) => (
        <a
          key={`${src}-${index}`}
          href={src}
          target="_blank"
          rel="noreferrer"
          title="Nhấn để xem ảnh gốc"
          style={{
            display: 'block',
            overflow: 'hidden',
            borderRadius: 12,
            border: '1px solid #e2e8f0',
            background: '#f8fafc',
          }}
        >
          <img
            src={src}
            alt={mediaName(image, `Ảnh nhật ký ${index + 1}`)}
            style={{
              width: '100%',
              height: 220,
              objectFit: 'cover',
              display: 'block',
            }}
          />
        </a>
      ))}
      {safeVideos.map(({ video, src }, index) => (
        <video
          key={`${src}-${index}`}
          src={src}
          aria-label={mediaName(video, `Video nhật ký ${index + 1}`)}
          controls
          preload="metadata"
          style={{
            width: '100%',
            height: 220,
            objectFit: 'cover',
            borderRadius: 12,
            background: '#102218',
          }}
        />
      ))}
    </div>
  );
};

export default TraceEventMedia;
