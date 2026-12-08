import { BadRequestError } from './errors';

const CONTROL_OR_SPACE = /[\s\u0000-\u001F\u007F]/;
const UPLOAD_PREFIX = '/uploads/';

const validateLocalUploadPath = (value: string, errorMessage: string): string => {
  if (
    value.length <= UPLOAD_PREFIX.length ||
    value.includes('?') ||
    value.includes('#') ||
    value.includes('\\') ||
    value.includes('//') ||
    value.includes('..') ||
    value.endsWith('/') ||
    CONTROL_OR_SPACE.test(value)
  ) {
    throw new BadRequestError(errorMessage);
  }

  let current = value;
  for (let pass = 0; pass < 5; pass += 1) {
    if (/%25/i.test(current)) {
      throw new BadRequestError(errorMessage);
    }
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      throw new BadRequestError(errorMessage);
    }
    if (
      !next.startsWith(UPLOAD_PREFIX) ||
      next.length <= UPLOAD_PREFIX.length ||
      next.includes('?') ||
      next.includes('#') ||
      next.includes('\\') ||
      next.includes('//') ||
      next.includes('..') ||
      next.endsWith('/') ||
      CONTROL_OR_SPACE.test(next) ||
      next.split('/').length !== current.split('/').length
    ) {
      throw new BadRequestError(errorMessage);
    }
    if (next === current) {
      break;
    }
    current = next;
    if (pass === 4) {
      throw new BadRequestError(errorMessage);
    }
  }

  const relativeSegments = current.slice(UPLOAD_PREFIX.length).split('/');
  if (
    !relativeSegments.length ||
    relativeSegments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('..') ||
        segment.includes('\\') ||
        segment.includes('?') ||
        segment.includes('#')
    )
  ) {
    throw new BadRequestError(errorMessage);
  }

  return value;
};

export const validateSafeDocumentUrl = (
  url: string | undefined,
  errorMessage = 'URL tài liệu không hợp lệ'
): string | undefined => {
  if (url === undefined || url === null || url === '') return undefined;
  if (typeof url !== 'string') {
    throw new BadRequestError(errorMessage);
  }
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  if (CONTROL_OR_SPACE.test(trimmed)) {
    throw new BadRequestError(errorMessage);
  }

  if (trimmed.startsWith(UPLOAD_PREFIX)) {
    return validateLocalUploadPath(trimmed, errorMessage);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestError(errorMessage);
  }

  const protocol = parsed.protocol.toLowerCase();
  if ((protocol !== 'http:' && protocol !== 'https:') || !parsed.hostname) {
    throw new BadRequestError(errorMessage);
  }

  return trimmed;
};

export const validateSafeStreamUrl = (
  url: string | undefined,
  errorMessage = 'URL live stream không hợp lệ'
): string => {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!trimmed || CONTROL_OR_SPACE.test(trimmed)) {
    throw new BadRequestError(errorMessage);
  }

  if (trimmed.toLowerCase().startsWith('phone://')) {
    const key = trimmed.slice('phone://'.length);
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(key)) {
      throw new BadRequestError(errorMessage);
    }
    return `phone://${key.toUpperCase()}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestError(errorMessage);
  }

  const protocol = parsed.protocol.toLowerCase();
  if ((protocol !== 'http:' && protocol !== 'https:') || !parsed.hostname) {
    throw new BadRequestError(errorMessage);
  }

  return trimmed;
};

export const redactUrlCredentials = (value: string): string => {
  if (!value.includes('://') || !value.includes('@')) return value;
  return value.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/?#\s]+)@/gi, '$1[REDACTED]@');
};

export const sanitizeMediaItems = (
  items: unknown,
  errorMessage = 'Đường dẫn tệp đính kèm không hợp lệ'
): Array<{ path: string; filename: string; mimeType?: string }> => {
  if (!Array.isArray(items)) return [];

  const sanitized: Array<{ path: string; filename: string; mimeType?: string }> = [];
  for (const item of items) {
    if (typeof item === 'string') {
      const safePath = validateSafeDocumentUrl(item, errorMessage);
      if (!safePath) continue;
      const parts = safePath.split('/');
      sanitized.push({
        path: safePath,
        filename: parts[parts.length - 1] || 'file',
      });
      continue;
    }

    if (item && typeof item === 'object') {
      const raw = item as { path?: unknown; filename?: unknown; mimeType?: unknown };
      const rawPath = typeof raw.path === 'string' ? raw.path : '';
      const safePath = validateSafeDocumentUrl(rawPath, errorMessage);
      if (!safePath) continue;
      const rawFilename = typeof raw.filename === 'string' ? raw.filename.trim() : '';
      const rawMimeType = typeof raw.mimeType === 'string' ? raw.mimeType.trim() : '';
      sanitized.push({
        path: safePath,
        filename: rawFilename || safePath.split('/').pop() || 'file',
        ...(rawMimeType ? { mimeType: rawMimeType } : {}),
      });
    }
  }

  return sanitized;
};
