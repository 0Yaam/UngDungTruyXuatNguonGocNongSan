import { createHash, randomBytes } from 'crypto';
import { promises as dns } from 'dns';
import net from 'net';
import os from 'os';
import { FilterQuery } from 'mongoose';
import Camera, { CameraPurpose, CameraSourceType, CameraStatusOverride, ICamera } from '../models/Camera';
import CameraTaskRun from '../models/CameraTaskRun';
import FarmingArea from '../models/FarmingArea';
import Product from '../models/Product';
import env from '../config/env';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors';
import { validateSafeDocumentUrl } from '../utils/urlValidation';
import { removeMediaMtxPath, syncMediaMtxPath } from './mediaMtx.service';

type CameraInput = Partial<{
  name: string;
  description: string;
  source_type: CameraSourceType;
  purpose: CameraPurpose;
  stream_path: string;
  source_url: string;
  playback_url: string;
  snapshot_url: string;
  username: string;
  password: string;
  farming_area: string;
  product: string;
  is_enabled: boolean;
  status_override: CameraStatusOverride;
  location: string;
  metadata: Record<string, unknown>;
}>;

const hashKey = (value: string) => createHash('sha256').update(value).digest('hex');
const cleanPath = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const cameraCode = () => `CAM-${randomBytes(4).toString('hex').toUpperCase()}`;

const BLOCKED_INTERNAL_HOSTS = new Set([
  '169.254.169.254',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'metadata.internal',
  'mongo',
  'blockchain',
  'api',
  'web',
  'host.docker.internal',
  'gateway.docker.internal',
]);

const DOCKER_COMPOSE_BLOCKED_CONTAINER = /^[a-z0-9_-]+-(api|web|mongo|blockchain)-\d+$/i;
const DOCKER_COMPOSE_MEDIAMTX_CONTAINER = /^[a-z0-9_-]+-mediamtx-\d+$/i;

const parseMediaControlEndpoint = () => {
  try {
    const parsed = new URL(env.MEDIA_CONTROL_API_BASE);
    return {
      host: parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, ''),
      port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80'),
    };
  } catch {
    return { host: 'mediamtx', port: '9997' };
  }
};

const MEDIA_CONTROL_ENDPOINT = parseMediaControlEndpoint();
const MEDIA_CONTROL_PORTS = new Set([MEDIA_CONTROL_ENDPOINT.port, '9997']);
const INTERNAL_SERVICE_PORTS = new Set([
  String(env.PORT),
  MEDIA_CONTROL_ENDPOINT.port,
  '9997',
  '27017',
  '8545',
]);

const effectivePortOf = (parsed: URL): string => {
  if (parsed.port) return parsed.port;
  switch (parsed.protocol.toLowerCase()) {
    case 'https:':
      return '443';
    case 'http:':
      return '80';
    case 'rtsps:':
      return '322';
    case 'rtsp:':
      return '554';
    default:
      return '';
  }
};

const normalizeHostString = (raw: string): string =>
  raw.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0].replace(/\.+$/, '');

const parseIpv4Octets = (host: string): [number, number, number, number] | null => {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets as [number, number, number, number];
};

const isBlockedIpv4 = ([a, b]: [number, number, number, number]): boolean =>
  a === 0 || (a === 169 && b === 254);

const isLoopbackIpv4 = ([a]: [number, number, number, number]): boolean => a === 127;

const parseIpv6Groups = (raw: string): number[] | null => {
  const ip = raw.split('%')[0].toLowerCase();
  if (!ip.includes(':')) return null;

  let normalized = ip;
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = parseIpv4Octets(tail);
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const parts = segment.split(':');
    const out: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      out.push(Number.parseInt(part, 16));
    }
    return out;
  };

  const left = parseSegment(halves[0]);
  if (!left) return null;
  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }
  const right = parseSegment(halves[1]);
  if (!right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
};

const extractEmbeddedIpv4 = (groups: number[]): [number, number, number, number] => [
  groups[6] >> 8,
  groups[6] & 0xff,
  groups[7] >> 8,
  groups[7] & 0xff,
];

const isIpv4MappedGroups = (groups: number[]): boolean =>
  groups[0] === 0 &&
  groups[1] === 0 &&
  groups[2] === 0 &&
  groups[3] === 0 &&
  groups[4] === 0 &&
  groups[5] === 0xffff;

const isIpv4TranslatedGroups = (groups: number[]): boolean =>
  groups[0] === 0 &&
  groups[1] === 0 &&
  groups[2] === 0 &&
  groups[3] === 0 &&
  groups[4] === 0xffff &&
  groups[5] === 0;

const isLoopbackIpv6 = (groups: number[]): boolean => {
  const isPureLoopback =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1;
  if (isPureLoopback) return true;
  if (isIpv4MappedGroups(groups) || isIpv4TranslatedGroups(groups)) {
    return isLoopbackIpv4(extractEmbeddedIpv4(groups));
  }
  return false;
};

const isBlockedIpv6 = (groups: number[]): boolean => {
  // :: (unspecified / all zeros)
  if (groups.every((group) => group === 0)) return true;

  // fe80::/10 (link-local IPv6)
  if ((groups[0] & 0xffc0) === 0xfe80) return true;

  // fd00:ec2::254 (AWS IPv6 Instance Metadata Service)
  if (
    groups[0] === 0xfd00 &&
    groups[1] === 0x0ec2 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 0x0254
  ) {
    return true;
  }

  const embeddedIpv4 = extractEmbeddedIpv4(groups);

  // ::ffff:0:0/96 (IPv4-mapped IPv6) and ::ffff:0:0:0/96 (RFC 2765 IPv4-translated)
  if ((isIpv4MappedGroups(groups) || isIpv4TranslatedGroups(groups)) && isBlockedIpv4(embeddedIpv4)) {
    return true;
  }

  // ::/96 (IPv4-compatible IPv6, excluding loopback ::1)
  const isIpv4Compatible =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    !(groups[6] === 0 && groups[7] === 1);
  if (isIpv4Compatible && isBlockedIpv4(embeddedIpv4)) return true;

  // 64:ff9b::/96 (NAT64 well-known prefix) and 64:ff9b:1::/48 (RFC 8215 local-use NAT64)
  const isNat64 =
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    (groups[2] === 0 || groups[2] === 0x0001) &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0;
  if (isNat64 && isBlockedIpv4(embeddedIpv4)) return true;

  return false;
};

const isBlockedIpForPort = (rawIp: string, port: string): boolean => {
  const ip = normalizeHostString(rawIp);
  const ipv4 = parseIpv4Octets(ip);
  if (ipv4) {
    if (isBlockedIpv4(ipv4)) return true;
    if (isLoopbackIpv4(ipv4) && INTERNAL_SERVICE_PORTS.has(port)) return true;
    return false;
  }
  const ipv6 = parseIpv6Groups(ip);
  if (ipv6) {
    if (isBlockedIpv6(ipv6)) return true;
    if (isLoopbackIpv6(ipv6) && INTERNAL_SERVICE_PORTS.has(port)) return true;
    return false;
  }
  return false;
};

const isBlockedCameraHost = (parsed: URL): boolean => {
  const host = normalizeHostString(parsed.hostname);
  const port = effectivePortOf(parsed);
  if (!host) return true;
  if (BLOCKED_INTERNAL_HOSTS.has(host)) return true;
  if (
    host.endsWith('.metadata.google.internal') ||
    host.endsWith('.metadata.goog') ||
    DOCKER_COMPOSE_BLOCKED_CONTAINER.test(host)
  ) {
    return true;
  }
  if (
    (host === 'mediamtx' ||
      host === MEDIA_CONTROL_ENDPOINT.host ||
      DOCKER_COMPOSE_MEDIAMTX_CONTAINER.test(host)) &&
    MEDIA_CONTROL_PORTS.has(port)
  ) {
    return true;
  }
  if ((host === 'localhost' || host.endsWith('.localhost')) && INTERNAL_SERVICE_PORTS.has(port)) {
    return true;
  }
  return isBlockedIpForPort(host, port);
};

interface InternalServiceIpSnapshot {
  expiresAt: number;
  alwaysBlocked: Set<string>;
  mediaMtxControl: Set<string>;
  selfInterfaces: Set<string>;
}

let internalIpCache: InternalServiceIpSnapshot | null = null;

const getInternalServiceIps = async (): Promise<InternalServiceIpSnapshot> => {
  const now = Date.now();
  if (internalIpCache && internalIpCache.expiresAt > now) {
    return internalIpCache;
  }

  const alwaysBlocked = new Set<string>();
  const mediaMtxControl = new Set<string>();
  const selfInterfaces = new Set<string>();

  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const normalized = normalizeHostString(entry.address);
      if (normalized) selfInterfaces.add(normalized);
    }
  }

  const lookupHost = async (hostname: string): Promise<string[]> => {
    try {
      const records = await dns.lookup(hostname, { all: true });
      return records.map((record) => normalizeHostString(record.address)).filter(Boolean);
    } catch {
      return [];
    }
  };

  const blockedServiceNames = ['api', 'web', 'mongo', 'blockchain'];
  const mediaMtxHosts = Array.from(new Set(['mediamtx', MEDIA_CONTROL_ENDPOINT.host].filter(Boolean)));
  const [serviceResults, mediaResults] = await Promise.all([
    Promise.all(blockedServiceNames.map(lookupHost)),
    Promise.all(mediaMtxHosts.map(lookupHost)),
  ]);

  for (const addresses of serviceResults) {
    for (const addr of addresses) {
      const ipv4 = parseIpv4Octets(addr);
      const ipv6 = parseIpv6Groups(addr);
      if ((ipv4 && isLoopbackIpv4(ipv4)) || (ipv6 && isLoopbackIpv6(ipv6))) continue;
      alwaysBlocked.add(addr);
    }
  }

  for (const addresses of mediaResults) {
    for (const addr of addresses) {
      const ipv4 = parseIpv4Octets(addr);
      const ipv6 = parseIpv6Groups(addr);
      if ((ipv4 && isLoopbackIpv4(ipv4)) || (ipv6 && isLoopbackIpv6(ipv6))) continue;
      mediaMtxControl.add(addr);
    }
  }

  internalIpCache = {
    expiresAt: now + 30_000,
    alwaysBlocked,
    mediaMtxControl,
    selfInterfaces,
  };
  return internalIpCache;
};

export const assertSafeCameraHttpUrl = (value: string, field = 'URL') => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new BadRequestError(`${field} không hợp lệ`, 'INVALID_CAMERA_URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new BadRequestError(`${field} không hỗ trợ giao thức ${parsed.protocol}`, 'INVALID_CAMERA_PROTOCOL');
  }
  if (isBlockedCameraHost(parsed)) {
    throw new BadRequestError(`${field} không được trỏ tới dịch vụ nội bộ bị hạn chế`, 'FORBIDDEN_CAMERA_HOST');
  }
  return parsed;
};

export const assertSafeCameraTarget = async (
  value: string,
  protocols: string[],
  field = 'URL'
): Promise<URL> => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new BadRequestError(`${field} không hợp lệ`, 'INVALID_CAMERA_URL');
  }
  if (!protocols.includes(parsed.protocol)) {
    throw new BadRequestError(`${field} không hỗ trợ giao thức ${parsed.protocol}`, 'INVALID_CAMERA_PROTOCOL');
  }
  if (isBlockedCameraHost(parsed)) {
    throw new BadRequestError(`${field} không được trỏ tới dịch vụ nội bộ bị hạn chế`, 'FORBIDDEN_CAMERA_HOST');
  }

  const host = normalizeHostString(parsed.hostname);
  const port = effectivePortOf(parsed);
  let addresses: string[] = [];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      const resolved = await dns.lookup(host, { all: true });
      addresses = resolved.map((record) => normalizeHostString(record.address)).filter(Boolean);
    } catch {
      // Allow offline/unresolvable external hostnames to proceed to standard connection handling.
      addresses = [];
    }
  }

  if (addresses.length) {
    const internalIps = await getInternalServiceIps();
    for (const addr of addresses) {
      if (
        isBlockedIpForPort(addr, port) ||
        internalIps.alwaysBlocked.has(addr) ||
        (internalIps.mediaMtxControl.has(addr) && MEDIA_CONTROL_PORTS.has(port)) ||
        (internalIps.selfInterfaces.has(addr) && INTERNAL_SERVICE_PORTS.has(port))
      ) {
        throw new BadRequestError(
          `${field} không được trỏ tới dịch vụ nội bộ bị hạn chế`,
          'FORBIDDEN_CAMERA_HOST'
        );
      }
    }
  }

  return parsed;
};

export const assertSafeCameraHttpTarget = (value: string, field = 'URL'): Promise<URL> =>
  assertSafeCameraTarget(value, ['http:', 'https:'], field);

const assertUrl = async (
  value: string | undefined,
  protocols: string[],
  field: string,
  allowLocalUpload = false
) => {
  if (!value) return;
  if (allowLocalUpload && value.startsWith('/uploads/')) {
    try {
      validateSafeDocumentUrl(value, `${field} không hợp lệ`);
    } catch {
      throw new BadRequestError(`${field} không hợp lệ`, 'INVALID_CAMERA_URL');
    }
    return;
  }
  if (value.toLowerCase().startsWith('phone://')) {
    if (protocols.includes('phone:')) return;
    throw new BadRequestError(`${field} không hỗ trợ giao thức phone:`, 'INVALID_CAMERA_PROTOCOL');
  }
  await assertSafeCameraTarget(value, protocols, field);
};

const assertOptionalString = (value: unknown, fieldLabel: string): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestError(`${fieldLabel} không hợp lệ`);
  }
  return value.trim();
};

const associationAccess = async (data: CameraInput, userId: string, role: string) => {
  if (data.farming_area) {
    const area = await FarmingArea.findById(data.farming_area).select('owner');
    if (!area) throw new NotFoundError('Không tìm thấy vùng trồng');
    if (role === 'farmer' && area.owner.toString() !== userId) {
      throw new UnauthorizedError('Bạn chỉ được gắn camera vào vùng trồng của mình');
    }
  }
  if (data.product) {
    const product = await Product.findOne({ _id: data.product, isDeleted: { $ne: true } }).select('created_by');
    if (!product) throw new NotFoundError('Không tìm thấy lô nông sản');
    if (role === 'farmer' && product.created_by.toString() !== userId) {
      throw new UnauthorizedError('Bạn chỉ được gắn camera vào lô của mình');
    }
  }
};

const accessFilter = (userId: string, role: string): FilterQuery<ICamera> =>
  role === 'farmer' ? { owner: userId } : {};

const effectiveStatus = (camera: any) => {
  if (!camera.is_enabled) return 'offline';
  if (camera.status_override !== 'auto') return camera.status_override;
  if (!camera.last_seen) return 'offline';
  return Date.now() - new Date(camera.last_seen).getTime() <= env.CAMERA_OFFLINE_AFTER_MS
    ? 'online'
    : 'offline';
};

export const toCameraResponse = (camera: any, includeSecrets = false) => {
  const value = camera.toObject ? camera.toObject() : { ...camera };
  value.status = effectiveStatus(value);
  if (value.stream_path && value.source_type === 'mediamtx') {
    value.stream_urls = {
      webrtc: `${env.MEDIA_PUBLIC_WEBRTC_BASE.replace(/\/$/, '')}/${value.stream_path}`,
      hls: `${env.MEDIA_PUBLIC_HLS_BASE.replace(/\/$/, '')}/${value.stream_path}/index.m3u8`,
    };
  }
  delete value.ingest_key_hash;
  if (!includeSecrets) {
    delete value.source_url;
    delete value.username;
    delete value.password;
  }
  return value;
};

const derivePlayback = (data: CameraInput, code: string) => {
  if (data.source_type === 'phone') return `phone://${code}`;
  if (data.playback_url?.trim()) return data.playback_url.trim();
  if (data.source_type && data.source_type !== 'mediamtx') {
    throw new BadRequestError('Vui lòng nhập URL phát (http/https) cho loại nguồn này', 'PLAYBACK_URL_REQUIRED');
  }
  const streamPath = cleanPath(data.stream_path || code.toLowerCase());
  if (!streamPath) throw new BadRequestError('Vui lòng nhập đường dẫn stream', 'STREAM_PATH_REQUIRED');
  return `${env.MEDIA_PUBLIC_WEBRTC_BASE.replace(/\/$/, '')}/${streamPath}`;
};

export const listCameras = async (userId: string, role: string, query: Record<string, unknown>) => {
  const filter: FilterQuery<ICamera> = accessFilter(userId, role);
  if (query.farming_area) filter.farming_area = String(query.farming_area);
  if (query.product) filter.product = String(query.product);
  if (query.enabled === 'true') filter.is_enabled = true;
  const cameras = await Camera.find(filter)
    .populate('farming_area', 'name address')
    .populate('product', 'name category status')
    .sort({ createdAt: -1 });
  return cameras.map((camera) => toCameraResponse(camera));
};

export const getCamera = async (id: string, userId: string, role: string, includeSecrets = false) => {
  const query = Camera.findOne({ _id: id, ...accessFilter(userId, role) })
    .populate('farming_area', 'name address')
    .populate('product', 'name category status');
  if (includeSecrets) query.select('+source_url +username +password +ingest_key_hash');
  const camera = await query;
  if (!camera) throw new NotFoundError('Không tìm thấy camera');
  return camera;
};

const assertUniqueStreamPath = async (streamPath: string, excludeId?: string) => {
  if (!streamPath) return;
  const query: FilterQuery<ICamera> = { stream_path: streamPath };
  if (excludeId) query._id = { $ne: excludeId };
  const conflict = await Camera.exists(query);
  if (conflict) {
    throw new BadRequestError(
      `Đường dẫn stream "${streamPath}" đã được sử dụng bởi camera khác`,
      'DUPLICATE_STREAM_PATH'
    );
  }
};

export const createCamera = async (data: CameraInput, userId: string, role: string) => {
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name) throw new BadRequestError('Vui lòng nhập tên camera');
  if (!data.farming_area) {
    throw new BadRequestError(
      'Camera nông nghiệp phải được gắn với một vùng trồng',
      'FARMING_AREA_REQUIRED'
    );
  }
  const description = assertOptionalString(data.description, 'Mô tả camera');
  const location = assertOptionalString(data.location, 'Vị trí camera');
  const trimmedSource = assertOptionalString(data.source_url, 'URL nguồn');
  const trimmedPlayback = assertOptionalString(data.playback_url, 'URL phát');
  const trimmedSnapshot = assertOptionalString(data.snapshot_url, 'URL snapshot');
  const username = assertOptionalString(data.username, 'Tên đăng nhập camera');
  if (data.password !== undefined && data.password !== null && typeof data.password !== 'string') {
    throw new BadRequestError('Mật khẩu camera không hợp lệ');
  }
  await associationAccess(data, userId, role);
  const code = cameraCode();
  const ingestKey = randomBytes(24).toString('base64url');
  const sourceType = data.source_type || 'mediamtx';
  if (data.stream_path !== undefined && data.stream_path !== null && typeof data.stream_path !== 'string') {
    throw new BadRequestError('Đường dẫn stream không hợp lệ', 'STREAM_PATH_REQUIRED');
  }
  const rawStreamPath = typeof data.stream_path === 'string' ? data.stream_path.trim() : '';
  const streamPath = rawStreamPath ? cleanPath(rawStreamPath) : cleanPath(code.toLowerCase());
  if (rawStreamPath && !streamPath) {
    throw new BadRequestError('Đường dẫn stream không hợp lệ', 'STREAM_PATH_REQUIRED');
  }
  await assertUniqueStreamPath(streamPath);
  const playbackUrl = derivePlayback(
    { ...data, playback_url: trimmedPlayback, source_type: sourceType, stream_path: streamPath },
    code
  );
  await assertUrl(
    playbackUrl,
    sourceType === 'phone' ? ['phone:'] : ['http:', 'https:'],
    'URL phát'
  );
  await assertUrl(trimmedSource || undefined, ['rtsp:', 'rtsps:', 'http:', 'https:'], 'URL nguồn');
  await assertUrl(trimmedSnapshot || undefined, ['http:', 'https:'], 'URL snapshot', true);

  const camera = await Camera.create({
    name,
    description: description || undefined,
    location: location || undefined,
    code,
    source_type: sourceType,
    purpose: data.purpose || 'field_overview',
    stream_path: streamPath,
    source_url: trimmedSource || undefined,
    playback_url: playbackUrl,
    snapshot_url: trimmedSnapshot || undefined,
    username: username || undefined,
    password: data.password || undefined,
    farming_area: data.farming_area,
    product: data.product || undefined,
    is_enabled: data.is_enabled !== false,
    status_override: data.status_override || 'auto',
    metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : undefined,
    owner: userId,
    ingest_key_hash: hashKey(ingestKey),
  });
  try {
    await syncMediaMtxPath(camera);
  } catch (error) {
    await camera.deleteOne();
    throw error;
  }
  await camera.populate('farming_area', 'name address');
  await camera.populate('product', 'name category status');
  return { camera: toCameraResponse(camera), ingest_key: ingestKey };
};

export const updateCamera = async (id: string, data: CameraInput, userId: string, role: string) => {
  const camera = await getCamera(id, userId, role, true);
  const previousStreamPath = camera.stream_path;
  const previousSourceType = camera.source_type;
  const previousSourceUrl = camera.source_url;
  const previousConfiguration = camera.toObject({ depopulate: true });
  if ('farming_area' in data && !data.farming_area) {
    throw new BadRequestError(
      'Camera nông nghiệp phải được gắn với một vùng trồng',
      'FARMING_AREA_REQUIRED'
    );
  }
  await associationAccess(data, userId, role);
  const effectiveSourceType = data.source_type || camera.source_type;
  const trimmedPlayback = assertOptionalString(data.playback_url, 'URL phát');
  const trimmedSource = assertOptionalString(data.source_url, 'URL nguồn');
  const trimmedSnapshot = assertOptionalString(data.snapshot_url, 'URL snapshot');
  if (data.password !== undefined && data.password !== null && typeof data.password !== 'string') {
    throw new BadRequestError('Mật khẩu camera không hợp lệ');
  }
  if (effectiveSourceType !== 'phone') {
    await assertUrl(trimmedPlayback || undefined, ['http:', 'https:'], 'URL phát');
  }
  await assertUrl(trimmedSource || undefined, ['rtsp:', 'rtsps:', 'http:', 'https:'], 'URL nguồn');
  await assertUrl(trimmedSnapshot || undefined, ['http:', 'https:'], 'URL snapshot', true);
  const allowed: (keyof CameraInput)[] = [
    'name', 'description', 'source_type', 'purpose', 'stream_path', 'source_url', 'playback_url',
    'snapshot_url', 'username', 'password', 'farming_area', 'product', 'is_enabled',
    'status_override', 'location', 'metadata',
  ];
  for (const key of allowed) {
    if (data[key] !== undefined) {
      if (key === 'name') {
        const cleanedName = typeof data.name === 'string' ? data.name.trim() : '';
        if (!cleanedName) throw new BadRequestError('Vui lòng nhập tên camera');
        camera.name = cleanedName;
      } else if (key === 'stream_path') {
        if (data.stream_path !== null && typeof data.stream_path !== 'string') {
          throw new BadRequestError('Đường dẫn stream không hợp lệ', 'STREAM_PATH_REQUIRED');
        }
        const rawPath = typeof data.stream_path === 'string' ? data.stream_path.trim() : '';
        if (!rawPath) {
          continue;
        }
        const cleaned = cleanPath(rawPath);
        if (!cleaned) throw new BadRequestError('Đường dẫn stream không hợp lệ', 'STREAM_PATH_REQUIRED');
        await assertUniqueStreamPath(cleaned, camera._id.toString());
        camera.stream_path = cleaned;
      } else if (key === 'product' && !data.product) {
        camera.product = undefined;
      } else if (key === 'source_url') {
        camera.source_url = trimmedSource || undefined;
      } else if (key === 'snapshot_url') {
        camera.snapshot_url = trimmedSnapshot || undefined;
      } else if (key === 'playback_url') {
        if (trimmedPlayback) {
          camera.playback_url = trimmedPlayback;
        } else if (effectiveSourceType !== 'phone' && effectiveSourceType !== 'mediamtx') {
          throw new BadRequestError(
            'Vui lòng nhập URL phát (http/https) cho loại nguồn này',
            'PLAYBACK_URL_REQUIRED'
          );
        }
      } else if (key === 'description' || key === 'location' || key === 'username') {
        const cleanedText = assertOptionalString(data[key], key);
        (camera as any)[key] = cleanedText || undefined;
      } else {
        (camera as any)[key] = data[key];
      }
    }
  }
  if (!camera.ingest_key_hash) {
    camera.ingest_key_hash = hashKey(randomBytes(24).toString('base64url'));
  }
  if (typeof camera.last_error === 'string' && camera.last_error.length > 500) {
    camera.last_error = camera.last_error.slice(0, 500);
  }
  const mediaBase = env.MEDIA_PUBLIC_WEBRTC_BASE.replace(/\/$/, '');
  if (camera.source_type === 'phone') {
    camera.playback_url = `phone://${camera.code}`;
  } else if (
    !camera.playback_url ||
    camera.playback_url.toLowerCase().startsWith('phone://') ||
    (trimmedPlayback === '' && camera.source_type === 'mediamtx') ||
    (camera.source_type === 'mediamtx' &&
      trimmedPlayback === undefined &&
      previousStreamPath &&
      camera.stream_path &&
      camera.stream_path !== previousStreamPath &&
      camera.playback_url === `${mediaBase}/${previousStreamPath}`)
  ) {
    if (camera.source_type === 'mediamtx') {
      const derivedPath = cleanPath(camera.stream_path || camera.code.toLowerCase());
      if (derivedPath && derivedPath !== camera.stream_path) {
        await assertUniqueStreamPath(derivedPath, camera._id.toString());
      }
      camera.stream_path = derivedPath;
      camera.playback_url = `${mediaBase}/${derivedPath}`;
    } else {
      throw new BadRequestError(
        'Vui lòng nhập URL phát (http/https) cho loại nguồn này',
        'PLAYBACK_URL_REQUIRED'
      );
    }
  }
  await camera.save();
  try {
    if (camera.source_type === 'mediamtx' && camera.is_enabled && camera.source_url) {
      await syncMediaMtxPath(camera);
    } else if (previousSourceType === 'mediamtx' && previousStreamPath && previousSourceUrl) {
      await removeMediaMtxPath(previousStreamPath).catch(() => undefined);
    }
  } catch (error) {
    await Camera.replaceOne({ _id: camera._id }, previousConfiguration);
    throw error;
  }
  if (previousStreamPath && previousStreamPath !== camera.stream_path && previousSourceUrl) {
    await removeMediaMtxPath(previousStreamPath).catch(() => undefined);
  }
  await camera.populate('farming_area', 'name address');
  await camera.populate('product', 'name category status');
  return toCameraResponse(camera);
};

export const deleteCamera = async (id: string, userId: string, role: string) => {
  const camera = await getCamera(id, userId, role, true);
  if (camera.source_type === 'mediamtx' && camera.stream_path) {
    await removeMediaMtxPath(camera.stream_path);
  }
  await CameraTaskRun.deleteMany({ camera: camera._id });
  await camera.deleteOne();
  return toCameraResponse(camera);
};

export const rotateIngestKey = async (id: string, userId: string, role: string) => {
  const camera = await getCamera(id, userId, role, true);
  const ingestKey = randomBytes(24).toString('base64url');
  camera.ingest_key_hash = hashKey(ingestKey);
  if (typeof camera.last_error === 'string' && camera.last_error.length > 500) {
    camera.last_error = camera.last_error.slice(0, 500);
  }
  await camera.save();
  return { camera: toCameraResponse(camera), ingest_key: ingestKey };
};

export const heartbeatByAgent = async (code: string, ingestKey: string, error?: string) => {
  const camera = await Camera.findOne({ code: code.toUpperCase() }).select('+ingest_key_hash');
  if (!camera || hashKey(ingestKey) !== camera.ingest_key_hash) {
    throw new UnauthorizedError('Thông tin xác thực camera không hợp lệ');
  }
  camera.last_seen = new Date();
  camera.last_error = typeof error === 'string' && error.trim() ? error.trim().slice(0, 500) : undefined;
  await camera.save();
  return toCameraResponse(camera);
};
