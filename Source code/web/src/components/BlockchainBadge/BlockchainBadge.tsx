import React, { useState } from 'react';

interface Props {
  status: 'confirmed' | 'pending' | 'failed' | 'skipped' | string;
  txHash?: string;
}

const EXPLORER_BASE = (process.env.REACT_APP_BLOCK_EXPLORER_URL || '').replace(/\/+$/, '');

const StatusIcon: React.FC<{ status: string }> = ({ status }) => {
  if (status === 'confirmed') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12.2 2.4 2.4 4.8-5" />
      </svg>
    );
  }
  if (status === 'pending') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  if (status === 'failed') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-6 6M9 9l6 6" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
    </svg>
  );
};

const BlockchainBadge: React.FC<Props> = ({ status, txHash }) => {
  const [copied, setCopied] = useState(false);

  const config = {
    confirmed: { label: 'Đã xác minh trên Blockchain', color: '#166534', bg: '#f0fdf4', border: '#bbf7d0' },
    pending: { label: 'Đang chờ xác nhận', color: '#a16207', bg: '#fefce8', border: '#fde68a' },
    failed: { label: 'Ghi blockchain thất bại', color: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
    skipped: { label: 'Lưu nội bộ (không lên chuỗi)', color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' },
  };
  const c = config[status as keyof typeof config] || {
    label: `Trạng thái: ${status}`,
    color: '#475569',
    bg: '#f1f5f9',
    border: '#cbd5e1',
  };

  const handleCopy = () => {
    if (!txHash) return;
    navigator.clipboard?.writeText(txHash).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        padding: '4px 11px',
        borderRadius: 16,
        backgroundColor: c.bg,
        border: `1px solid ${c.border}`,
        color: c.color,
        fontSize: 12.5,
        fontWeight: 600,
      }}
    >
      <StatusIcon status={status} />
      <span>{c.label}</span>
      {txHash && (
        EXPLORER_BASE ? (
          <a
            href={`${EXPLORER_BASE}/tx/${txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: c.color, fontSize: 12, fontFamily: 'monospace' }}
            title={txHash}
          >
            {txHash.slice(0, 10)}...
          </a>
        ) : (
          <button
            type="button"
            onClick={handleCopy}
            title={`Nhấn để sao chép mã giao dịch: ${txHash}`}
            style={{
              border: 'none',
              background: 'rgba(0,0,0,0.06)',
              color: c.color,
              fontSize: 12,
              fontFamily: 'monospace',
              borderRadius: 6,
              padding: '2px 6px',
              cursor: 'pointer',
            }}
          >
            {copied ? 'Đã sao chép' : `${txHash.slice(0, 10)}...`}
          </button>
        )
      )}
    </div>
  );
};

export default BlockchainBadge;
