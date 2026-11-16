import React from 'react';
import type { TraceMedia } from '../../core/types';

interface TraceEventMediaProps {
  images?: TraceMedia[];
  videos?: TraceMedia[];
}

const mediaUrl = (media: TraceMedia) => {
  const value = typeof media === 'string' ? media : media.path;
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('data:')) return value;
  return value.startsWith('/') ? value : `/${value}`;
};

const mediaName = (media: TraceMedia, fallback: string) =>
  typeof media === 'string' ? media.split('/').pop() || fallback : media.filename || fallback;

const TraceEventMedia: React.FC<TraceEventMediaProps> = ({
  images = [],
  videos = [],
}) => {
  if (!images.length && !videos.length) return null;

  return (
    <div
      aria-label="Hình ảnh và video nhật ký"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: 12,
        marginBottom: 16,
      }}
    >
      {images.map((image, index) => (
        <img
          key={`${mediaUrl(image)}-${index}`}
          src={mediaUrl(image)}
          alt={mediaName(image, `Ảnh nhật ký ${index + 1}`)}
          loading="lazy"
          style={{
            width: '100%',
            aspectRatio: '16 / 10',
            objectFit: 'cover',
            borderRadius: 12,
          }}
        />
      ))}
      {videos.map((video, index) => (
        <video
          key={`${mediaUrl(video)}-${index}`}
          src={mediaUrl(video)}
          aria-label={mediaName(video, `Video nhật ký ${index + 1}`)}
          controls
          preload="metadata"
          style={{
            width: '100%',
            aspectRatio: '16 / 10',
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
