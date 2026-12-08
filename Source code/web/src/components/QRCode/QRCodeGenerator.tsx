import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';

interface Props {
  productId: string;
  productName?: string;
}

const sanitizeFilename = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'san-pham';

const QRCodeGenerator: React.FC<Props> = ({ productId, productName }) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const traceUrl = `${window.location.origin}/trace/${encodeURIComponent(productId)}`;

  const handleDownload = () => {
    const canvas = canvasRef.current?.querySelector('canvas');
    if (!canvas) return;

    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.download = `qr-${sanitizeFilename(productName || productId)}.png`;
    link.href = url;
    link.click();
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(traceUrl).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <div style={{ textAlign: 'center' }}>
      <div ref={canvasRef}>
        <QRCodeCanvas value={traceUrl} size={172} level="H" includeMargin />
      </div>
      <div
        title={traceUrl}
        style={{
          fontSize: 12,
          fontWeight: 700,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          color: '#063d2f',
          background: '#eff8f2',
          border: '1px solid #cce3d5',
          borderRadius: 8,
          padding: '4px 8px',
          marginTop: 6,
          marginBottom: 10,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {productId}
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        <button
          type="button"
          onClick={handleDownload}
          style={{
            padding: '8px 14px',
            borderRadius: 10,
            border: 'none',
            background: '#146843',
            color: '#ffffff',
            fontWeight: 700,
            cursor: 'pointer',
            fontSize: 13,
            width: '100%',
          }}
        >
          Tải mã QR
        </button>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            padding: '7px 14px',
            borderRadius: 10,
            border: '1px solid #d5e2da',
            background: '#ffffff',
            color: '#17352a',
            fontWeight: 600,
            cursor: 'pointer',
            fontSize: 12,
            width: '100%',
          }}
        >
          {copied ? 'Đã sao chép đường dẫn' : 'Sao chép đường dẫn'}
        </button>
      </div>
    </div>
  );
};

export default QRCodeGenerator;
