import type { Server as HttpServer, IncomingMessage } from 'http';
import { randomUUID } from 'crypto';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import env from '../config/env';
import User from '../models/User';
import Product from '../models/Product';
import DiseaseDetection, {
  type IDiseaseCandidate,
} from '../models/DiseaseDetection';
import { verifyJWT } from '../utils/jwt';
import {
  inferPlantDisease,
  resolveSupportedCrop,
  type PlantDiseaseInferenceResult,
} from './plantDiseaseInference.service';

type ClientMessage =
  | {
      type: 'start';
      product: string;
      sessionId?: string;
      device?: {
        id?: string;
        name?: string;
        platform?: string;
        appVersion?: string;
      };
    }
  | { type: 'frame'; frameId?: string; image: string };

interface AuthenticatedUser {
  userId: string;
  role: string;
}

interface QueuedFrame {
  frameId: string;
  image: Buffer;
}

interface DeviceMetadata {
  id?: string;
  name?: string;
  platform?: string;
  appVersion?: string;
}

interface SessionState {
  socket: WebSocket;
  user: AuthenticatedUser;
  sessionId: string;
  productId?: string;
  crop?: Awaited<ReturnType<typeof resolveSupportedCrop>>;
  device?: DeviceMetadata;
  processing: boolean;
  queued?: QueuedFrame;
  recent: PlantDiseaseInferenceResult[];
  lastPersisted: Map<string, number>;
  startSequence: number;
  sessionGeneration: number;
  closed: boolean;
}

interface LiveProductRecord {
  _id: { toString(): string };
  name: string;
  category?: string;
  type: string;
  created_by: { toString(): string };
}

export interface LiveDiseaseStreamDeps {
  authenticate?: (request: IncomingMessage) => Promise<AuthenticatedUser>;
  findProduct?: (productId: string) => Promise<LiveProductRecord | null>;
  resolveSupportedCrop?: typeof resolveSupportedCrop;
  inferPlantDisease?: typeof inferPlantDisease;
  createDetection?: (payload: Record<string, unknown>) => Promise<unknown>;
  smoothingWindow?: number;
  cooldownMs?: number;
  maxConnections?: number;
}

const INTERNAL_ROLES = new Set(['admin', 'manager', 'farmer']);
const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/;

const send = (socket: WebSocket, message: unknown) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};

const parseToken = (request: IncomingMessage): string | null => {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7);
  const protocol = request.headers['sec-websocket-protocol'];
  const protocols = Array.isArray(protocol) ? protocol : protocol?.split(',');
  const bearer = protocols?.map((value) => value.trim()).find((value) => value.startsWith('bearer.'));
  if (bearer) return bearer.slice(7);
  const url = new URL(request.url || '/', 'http://localhost');
  return url.searchParams.get('token');
};

export const decodeLiveImage = (image: string): Buffer => {
  if (typeof image !== 'string') throw new Error('image must be a base64 data URL');
  const match = DATA_URL.exec(image);
  if (!match) throw new Error('Only JPEG, PNG, or WebP data URLs are accepted');
  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length) throw new Error('Image frame is empty');
  if (buffer.length > env.LIVE_DISEASE_MAX_FRAME_BYTES) {
    throw new Error(`Image frame exceeds ${env.LIVE_DISEASE_MAX_FRAME_BYTES} bytes`);
  }
  return buffer;
};

export const smoothLiveResults = (
  results: PlantDiseaseInferenceResult[]
): PlantDiseaseInferenceResult => {
  if (!results.length) throw new Error('At least one result is required');
  const latest = results[results.length - 1];
  const byCode = new Map<string, { candidate: IDiseaseCandidate; total: number }>();
  for (const result of results) {
    for (const candidate of result.candidates) {
      const current = byCode.get(candidate.disease_code);
      byCode.set(candidate.disease_code, {
        candidate,
        total: (current?.total || 0) + candidate.confidence,
      });
    }
  }
  const candidates = Array.from(byCode.values())
    .map(({ candidate, total }) => ({
      ...candidate,
      confidence: Number((total / results.length).toFixed(6)),
    }))
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, 3);
  return { ...latest, candidates };
};

export const shouldPersistLiveEvent = (
  lastPersisted: Map<string, number>,
  disease: IDiseaseCandidate,
  now: number,
  cooldownMs: number
): boolean => {
  if (disease.is_healthy || disease.risk_level === 'low') return false;
  const previous = lastPersisted.get(disease.disease_code) || 0;
  if (now - previous < cooldownMs) return false;
  lastPersisted.set(disease.disease_code, now);
  return true;
};

const defaultAuthenticate = async (request: IncomingMessage): Promise<AuthenticatedUser> => {
  const token = parseToken(request);
  if (!token) throw new Error('Authentication token is required');
  const payload = verifyJWT(token);
  if (!payload?.userId) throw new Error('Forbidden');
  const user = await User.findById(payload.userId).select('isActive role').lean();
  if (!user || user.isActive === false) throw new Error('Account is unavailable');
  if (!INTERNAL_ROLES.has(user.role)) throw new Error('Forbidden');
  return { userId: payload.userId, role: user.role };
};

const defaultFindProduct = async (productId: string): Promise<LiveProductRecord | null> =>
  Product.findOne({
    _id: productId,
    isDeleted: { $ne: true },
  }).select('name category type created_by') as Promise<LiveProductRecord | null>;

const defaultCreateDetection = async (payload: Record<string, unknown>) =>
  DiseaseDetection.create(payload);

const sanitizeDevice = (device: unknown): DeviceMetadata | undefined => {
  if (!device || typeof device !== 'object' || Array.isArray(device)) return undefined;
  const raw = device as Record<string, unknown>;
  return {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 120) : undefined,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : undefined,
    platform: typeof raw.platform === 'string' ? raw.platform.slice(0, 60) : undefined,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion.slice(0, 60) : undefined,
  };
};

export const attachLiveDiseaseWebSocket = (
  server: HttpServer,
  deps: LiveDiseaseStreamDeps = {}
) => {
  const authenticate = deps.authenticate ?? defaultAuthenticate;
  const findProduct = deps.findProduct ?? defaultFindProduct;
  const resolveCrop = deps.resolveSupportedCrop ?? resolveSupportedCrop;
  const runInference = deps.inferPlantDisease ?? inferPlantDisease;
  const createDetection = deps.createDetection ?? defaultCreateDetection;
  const smoothingWindow = Math.max(1, deps.smoothingWindow ?? env.LIVE_DISEASE_SMOOTHING_WINDOW);
  const cooldownMs = deps.cooldownMs ?? env.LIVE_DISEASE_EVENT_COOLDOWN_MS;
  const maxConnections = deps.maxConnections ?? env.LIVE_DISEASE_MAX_CONNECTIONS;

  let activeInferenceCount = 0;
  let pendingUpgrades = 0;
  const readySessions: SessionState[] = [];

  const startSession = async (
    state: SessionState,
    message: Partial<Extract<ClientMessage, { type: 'start' }>>
  ) => {
    const seq = ++state.startSequence;
    const rawProductId = typeof message.product === 'string' ? message.product.trim() : '';
    if (!rawProductId) throw new Error('product is required');
    if (!OBJECT_ID_PATTERN.test(rawProductId)) throw new Error('Invalid product id');

    let product: LiveProductRecord | null;
    let crop: Awaited<ReturnType<typeof resolveSupportedCrop>>;
    try {
      product = await findProduct(rawProductId);
      if (state.closed || state.startSequence !== seq) return;
      if (!product) throw new Error('Product not found');
      if (product.type !== 'Plant') throw new Error('Live disease detection supports plant products only');
      if (state.user.role === 'farmer' && product.created_by?.toString() !== state.user.userId) {
        throw new Error('Forbidden');
      }
      crop = await resolveCrop(product.name, product.category);
      if (state.closed || state.startSequence !== seq) return;
    } catch (error) {
      if (state.closed || state.startSequence !== seq) return;
      throw error;
    }

    const nextProductId = product._id.toString();
    const requestedSessionId =
      typeof message.sessionId === 'string' ? message.sessionId.trim() : '';
    const nextSessionId = (requestedSessionId || state.sessionId).slice(0, 120);
    const shouldReset =
      state.productId !== nextProductId || state.sessionId !== nextSessionId;

    if (shouldReset) {
      state.recent = [];
      state.lastPersisted = new Map();
      state.queued = undefined;
      state.sessionGeneration += 1;
    }

    state.productId = nextProductId;
    state.crop = crop;
    state.sessionId = nextSessionId;
    state.device = sanitizeDevice(message.device);
    send(state.socket, { type: 'ready', sessionId: state.sessionId, crop: state.crop.code });
  };

  const persistDetection = async (
    snapshot: {
      productId: string;
      sessionId: string;
      userId: string;
      device?: DeviceMetadata;
      lastPersisted: Map<string, number>;
    },
    result: PlantDiseaseInferenceResult,
    frameId: string
  ) => {
    if (result.status !== 'completed' || !result.candidates.length) return false;
    const top = result.candidates[0];
    const now = Date.now();
    const previousPersistedAt = snapshot.lastPersisted.get(top.disease_code);
    if (!shouldPersistLiveEvent(snapshot.lastPersisted, top, now, cooldownMs)) return false;
    try {
      await createDetection({
        product: snapshot.productId,
        crop_name: result.crop.label,
        source: 'live',
        live_session: {
          session_id: snapshot.sessionId,
          device_id: snapshot.device?.id,
          device_name: snapshot.device?.name,
          platform: snapshot.device?.platform,
          app_version: snapshot.device?.appVersion,
          frame_id: frameId,
        },
        symptoms: [],
        images: [],
        candidates: result.candidates,
        top_disease: top,
        overall_risk: top.risk_level,
        model_version: result.modelVersion,
        analysis_status: result.status,
        inference_engine: result.engine,
        warnings: result.warnings,
        detected_by: snapshot.userId,
      });
      return true;
    } catch (error) {
      if (previousPersistedAt === undefined) {
        snapshot.lastPersisted.delete(top.disease_code);
      } else {
        snapshot.lastPersisted.set(top.disease_code, previousPersistedAt);
      }
      console.error('Failed to persist live disease detection:', error);
      return false;
    }
  };

  const schedule = (state: SessionState) => {
    if (state.closed || state.processing || !state.queued) return;
    if (!readySessions.includes(state)) readySessions.push(state);
    drainQueue();
  };

  const drainQueue = () => {
    while (activeInferenceCount < maxConnections && readySessions.length) {
      const state = readySessions.shift()!;
      if (state.closed || state.processing || !state.queued || !state.crop || !state.productId) continue;
      const frame = state.queued;
      const activeProductId = state.productId;
      const activeSessionId = state.sessionId;
      const activeGeneration = state.sessionGeneration;
      const activeDevice = state.device ? { ...state.device } : undefined;
      const activeLastPersisted = state.lastPersisted;
      const activeCrop = state.crop;
      state.queued = undefined;
      state.processing = true;
      activeInferenceCount += 1;
      runInference([{ filename: `${frame.frameId}.jpg`, buffer: frame.image }], activeCrop)
        .then(async (result) => {
          if (
            state.closed ||
            state.sessionGeneration !== activeGeneration ||
            state.productId !== activeProductId ||
            state.sessionId !== activeSessionId
          ) {
            return;
          }
          state.recent.push(result);
          state.recent.splice(0, Math.max(0, state.recent.length - smoothingWindow));
          const smoothed = smoothLiveResults(state.recent);
          const persisted = await persistDetection(
            {
              productId: activeProductId,
              sessionId: activeSessionId,
              userId: state.user.userId,
              device: activeDevice,
              lastPersisted: activeLastPersisted,
            },
            smoothed,
            frame.frameId
          );
          if (
            state.closed ||
            state.sessionGeneration !== activeGeneration ||
            state.productId !== activeProductId ||
            state.sessionId !== activeSessionId
          ) {
            return;
          }
          send(state.socket, {
            type: 'result',
            frameId: frame.frameId,
            sessionId: activeSessionId,
            candidates: smoothed.candidates,
            status: smoothed.status,
            warnings: smoothed.warnings,
            persisted,
          });
        })
        .catch((error) => {
          if (
            state.closed ||
            state.sessionGeneration !== activeGeneration ||
            state.productId !== activeProductId ||
            state.sessionId !== activeSessionId
          ) {
            return;
          }
          send(state.socket, {
            type: 'error',
            frameId: frame.frameId,
            message: error instanceof Error ? error.message : 'Inference failed',
          });
        })
        .finally(() => {
          state.processing = false;
          activeInferenceCount -= 1;
          schedule(state);
          drainQueue();
        });
    }
  };

  const handleMessage = async (state: SessionState, raw: RawData) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      throw new Error('Invalid JSON payload');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Message payload must be a JSON object');
    }
    const message = parsed as Partial<ClientMessage>;
    if (message.type === 'start') {
      await startSession(state, message);
      return;
    }
    if (message.type !== 'frame') {
      throw new Error('Unsupported message type');
    }
    if (!state.crop || !state.productId) {
      throw new Error('Start session before sending frames');
    }
    const frameId =
      typeof message.frameId === 'string' && message.frameId.trim()
        ? message.frameId.trim().slice(0, 120)
        : randomUUID();
    state.queued = {
      frameId,
      image: decodeLiveImage(message.image as string),
    };
    schedule(state);
  };

  const webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: env.LIVE_DISEASE_MAX_FRAME_BYTES * 2,
  });
  server.on('upgrade', (request, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== env.LIVE_DISEASE_PATH) return;
    if (webSocketServer.clients.size + pendingUpgrades >= maxConnections) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    pendingUpgrades += 1;
    let releasedPending = false;
    const releasePending = () => {
      if (!releasedPending) {
        releasedPending = true;
        pendingUpgrades = Math.max(0, pendingUpgrades - 1);
      }
    };
    authenticate(request)
      .then((user) => {
        if (socket.destroyed) {
          releasePending();
          return;
        }
        if (webSocketServer.clients.size >= maxConnections) {
          releasePending();
          socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        try {
          webSocketServer.handleUpgrade(request, socket, head, (ws) => {
            const state: SessionState = {
              socket: ws,
              user,
              sessionId: randomUUID(),
              processing: false,
              recent: [],
              lastPersisted: new Map(),
              startSequence: 0,
              sessionGeneration: 0,
              closed: false,
            };
            ws.on('message', (raw) =>
              handleMessage(state, raw).catch((error) =>
                send(ws, {
                  type: 'error',
                  message: error instanceof Error ? error.message : 'Request failed',
                })
              )
            );
            ws.on('close', () => {
              state.closed = true;
              state.queued = undefined;
              const index = readySessions.indexOf(state);
              if (index >= 0) readySessions.splice(index, 1);
            });
            send(ws, { type: 'connected', sessionId: state.sessionId });
          });
        } finally {
          releasePending();
        }
      })
      .catch(() => {
        releasePending();
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      });
  });
  return webSocketServer;
};
