import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import env from '../config/env';
import { UnprocessableEntityError } from '../utils/errors';
import {
  attachLiveDiseaseWebSocket,
  decodeLiveImage,
  shouldPersistLiveEvent,
  smoothLiveResults,
  type LiveDiseaseStreamDeps,
} from './liveDiseaseStream.service';
import type { PlantDiseaseInferenceResult } from './plantDiseaseInference.service';

const TOMATO_ID = '65f000000000000000000001';
const POTATO_ID = '65f000000000000000000002';
const MANGO_ID = '65f000000000000000000003';
const FARMER_ID = '65f000000000000000000099';
const FRAME_DATA_URL = 'data:image/jpeg;base64,AQID';

const TOMATO_CROP = { code: 'tomato', label: 'Tomato', aliases: ['tomato', 'ca chua'], classIndexes: [0] };
const POTATO_CROP = { code: 'potato', label: 'Potato', aliases: ['potato', 'khoai tay'], classIndexes: [1] };

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const result = (
  code: string,
  confidence: number,
  crop = TOMATO_CROP
): PlantDiseaseInferenceResult => ({
  candidates: [
    {
      disease_code: code,
      disease_name: code,
      confidence,
      risk_level: 'high',
      description: code,
      recommendations: [],
      is_healthy: false,
    },
  ],
  status: 'completed',
  engine: 'onnx',
  warnings: [],
  modelVersion: 'test',
  crop,
});

const createWsHarness = async (deps: LiveDiseaseStreamDeps) => {
  const server = http.createServer();
  const wss = attachLiveDiseaseWebSocket(server, {
    authenticate: async () => ({ userId: FARMER_ID, role: 'farmer' }),
    ...deps,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const ws = new WebSocket(`ws://127.0.0.1:${port}${env.LIVE_DISEASE_PATH}`);

  const queue: any[] = [];
  const waiters: Array<(msg: any) => void> = [];
  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(parsed);
    else queue.push(parsed);
  });

  const nextMessage = (timeoutMs = 3000): Promise<any> => {
    if (queue.length) return Promise.resolve(queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onMsg);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for WS message after ${timeoutMs}ms`));
      }, timeoutMs);
      const onMsg = (msg: any) => {
        clearTimeout(timer);
        resolve(msg);
      };
      waiters.push(onMsg);
    });
  };

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const connected = await nextMessage();
  assert.equal(connected.type, 'connected');

  const close = async () => {
    ws.close();
    await new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.CLOSED) resolve();
      else ws.once('close', () => resolve());
    });
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return { ws, nextMessage, queue, close };
};

test('decodes allowed image data URL into a Buffer', () => {
  assert.deepEqual(decodeLiveImage('data:image/jpeg;base64,AQID'), Buffer.from([1, 2, 3]));
  assert.throws(() => decodeLiveImage('AQID'));
});

test('smooths confidence across recent frames', () => {
  const smoothed = smoothLiveResults([result('late_blight', 0.4), result('late_blight', 0.8)]);
  assert.equal(smoothed.candidates[0].confidence, 0.6);
});

test('applies disease cooldown and ignores healthy results', () => {
  const persisted = new Map<string, number>();
  const disease = result('late_blight', 0.9).candidates[0];
  assert.equal(shouldPersistLiveEvent(persisted, disease, 10_000, 5_000), true);
  assert.equal(shouldPersistLiveEvent(persisted, disease, 12_000, 5_000), false);
  assert.equal(shouldPersistLiveEvent(persisted, disease, 16_000, 5_000), true);
  assert.equal(
    shouldPersistLiveEvent(persisted, { ...disease, disease_code: 'healthy', is_healthy: true }, 20_000, 5_000),
    false
  );
});

test('live disease WS rejects malformed JSON, non-object payloads, and invalid product ObjectIds cleanly', async () => {
  let findProductCalls = 0;
  const harness = await createWsHarness({
    findProduct: async () => {
      findProductCalls += 1;
      return null;
    },
  });
  try {
    harness.ws.send('not-json{{{');
    const badJson = await harness.nextMessage();
    assert.equal(badJson.type, 'error');
    assert.equal(badJson.message, 'Invalid JSON payload');

    for (const payload of ['null', '123', '"hello"', '[1,2]']) {
      harness.ws.send(payload);
      const nonObj = await harness.nextMessage();
      assert.equal(nonObj.type, 'error');
      assert.equal(nonObj.message, 'Message payload must be a JSON object');
    }

    harness.ws.send(JSON.stringify({ type: 'start', product: 'not-an-objectid' }));
    const badId = await harness.nextMessage();
    assert.equal(badId.type, 'error');
    assert.equal(badId.message, 'Invalid product id');
    assert.equal(findProductCalls, 0);

    // 12-char string must also be rejected before hitting Mongoose
    harness.ws.send(JSON.stringify({ type: 'start', product: 'XOAI-2610-01' }));
    const badId12 = await harness.nextMessage();
    assert.equal(badId12.type, 'error');
    assert.equal(badId12.message, 'Invalid product id');
    assert.equal(findProductCalls, 0);

    harness.ws.send(JSON.stringify({ type: 'unknown' }));
    const badType = await harness.nextMessage();
    assert.equal(badType.type, 'error');
    assert.equal(badType.message, 'Unsupported message type');
  } finally {
    await harness.close();
  }
});

test('live disease WS preserves previous product and crop when switching to an unsupported crop fails', async () => {
  const products: Record<string, any> = {
    [TOMATO_ID]: { _id: TOMATO_ID, name: 'Cà chua hữu cơ', category: 'Cà chua', type: 'Plant', created_by: FARMER_ID },
    [MANGO_ID]: { _id: MANGO_ID, name: 'Xoài Cát Hòa Lộc', category: 'Xoài', type: 'Plant', created_by: FARMER_ID },
  };
  const persistedRecords: Record<string, unknown>[] = [];

  const harness = await createWsHarness({
    findProduct: async (id) => products[id] || null,
    resolveSupportedCrop: async (name) => {
      if (name.includes('Cà chua')) return TOMATO_CROP;
      throw new UnprocessableEntityError(`Unsupported crop: ${name}`, 'UNSUPPORTED_CROP');
    },
    inferPlantDisease: async (_imgs, crop) => result(`${crop.code}_late_blight`, 0.91, crop),
    createDetection: async (payload) => {
      persistedRecords.push(payload);
    },
  });

  try {
    // 1. Start valid tomato session
    harness.ws.send(JSON.stringify({ type: 'start', product: TOMATO_ID, sessionId: 'sess-tomato' }));
    const ready = await harness.nextMessage();
    assert.equal(ready.type, 'ready');
    assert.equal(ready.crop, 'tomato');
    assert.equal(ready.sessionId, 'sess-tomato');

    // 2. Attempt switch to unsupported mango product -> must fail without mutating state.productId
    harness.ws.send(JSON.stringify({ type: 'start', product: MANGO_ID, sessionId: 'sess-mango' }));
    const err = await harness.nextMessage();
    assert.equal(err.type, 'error');
    assert.match(err.message, /Unsupported crop/);

    // 3. Subsequent frame must still run and persist onto TOMATO_ID (never MANGO_ID!)
    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'f-after-failed-switch', image: FRAME_DATA_URL }));
    const frameResult = await harness.nextMessage();
    assert.equal(frameResult.type, 'result');
    assert.equal(frameResult.frameId, 'f-after-failed-switch');
    assert.equal(frameResult.sessionId, 'sess-tomato');
    assert.equal(frameResult.persisted, true);
    assert.equal(persistedRecords.length, 1);
    assert.equal(persistedRecords[0].product, TOMATO_ID);
    assert.equal(persistedRecords[0].crop_name, 'Tomato');
  } finally {
    await harness.close();
  }
});

test('live disease WS drops mid-inference stale frames on product switch and resets smoothing/cooldown on same-product new sessionId', async () => {
  const products: Record<string, any> = {
    [TOMATO_ID]: { _id: TOMATO_ID, name: 'Cà chua bi', category: 'Cà chua', type: 'Plant', created_by: FARMER_ID },
    [POTATO_ID]: { _id: POTATO_ID, name: 'Khoai tây Đà Lạt', category: 'Khoai tây', type: 'Plant', created_by: FARMER_ID },
  };
  const persistedRecords: Record<string, unknown>[] = [];
  const firstFrameInference = createDeferred<PlantDiseaseInferenceResult>();
  let inferenceCalls = 0;

  const harness = await createWsHarness({
    findProduct: async (id) => products[id] || null,
    resolveSupportedCrop: async (name) => (name.includes('Cà chua') ? TOMATO_CROP : POTATO_CROP),
    inferPlantDisease: async (_imgs, crop) => {
      inferenceCalls += 1;
      if (inferenceCalls === 1) return firstFrameInference.promise;
      if (inferenceCalls === 2) return result(`${crop.code}_blight`, 0.9, crop);
      return result(`${crop.code}_blight`, 0.7, crop);
    },
    createDetection: async (payload) => {
      persistedRecords.push(payload);
    },
    cooldownMs: 60_000,
    smoothingWindow: 5,
  });

  try {
    // Start tomato session and send frame 1 (held mid-inference)
    harness.ws.send(JSON.stringify({ type: 'start', product: TOMATO_ID, sessionId: 'sess-1' }));
    assert.equal((await harness.nextMessage()).crop, 'tomato');

    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'stale-tomato-frame', image: FRAME_DATA_URL }));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(inferenceCalls, 1);

    // Switch to potato while frame 1 is still running
    harness.ws.send(JSON.stringify({ type: 'start', product: POTATO_ID, sessionId: 'sess-1' }));
    const switchedReady = await harness.nextMessage();
    assert.equal(switchedReady.type, 'ready');
    assert.equal(switchedReady.crop, 'potato');

    // Queue a potato frame while stale tomato inference is still resolving
    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'potato-frame-1', image: FRAME_DATA_URL }));

    // Resolve stale tomato inference -> must be discarded without persisting or emitting result
    firstFrameInference.resolve(result('tomato_blight', 0.95, TOMATO_CROP));

    const potatoResult = await harness.nextMessage();
    assert.equal(potatoResult.type, 'result');
    assert.equal(potatoResult.frameId, 'potato-frame-1');
    assert.equal(potatoResult.candidates[0].disease_code, 'potato_blight');
    assert.equal(potatoResult.candidates[0].confidence, 0.9);
    assert.equal(potatoResult.persisted, true);
    assert.equal(persistedRecords.length, 1);
    assert.equal(persistedRecords[0].product, POTATO_ID);

    // Re-start SAME product (potato) with NEW sessionId -> must reset smoothing window & cooldown!
    harness.ws.send(JSON.stringify({ type: 'start', product: POTATO_ID, sessionId: 'sess-2' }));
    const restartedReady = await harness.nextMessage();
    assert.equal(restartedReady.type, 'ready');
    assert.equal(restartedReady.sessionId, 'sess-2');
    assert.equal(restartedReady.crop, 'potato');

    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'potato-frame-2', image: FRAME_DATA_URL }));
    const restartedResult = await harness.nextMessage();
    assert.equal(restartedResult.type, 'result');
    assert.equal(restartedResult.sessionId, 'sess-2');
    // Confidence must be 0.7 (not averaged with 0.9 from sess-1!) and cooldown must be cleared
    assert.equal(restartedResult.candidates[0].confidence, 0.7);
    assert.equal(restartedResult.persisted, true);
    assert.equal(persistedRecords.length, 2);
    assert.equal((persistedRecords[1].live_session as any).session_id, 'sess-2');
  } finally {
    await harness.close();
  }
});

test('live disease WS drops superseded out-of-order concurrent start messages (both success and error)', async () => {
  const slowTomatoLookup = createDeferred<any>();
  const slowFailingLookup = createDeferred<any>();
  const fastPotato = { _id: POTATO_ID, name: 'Khoai tây', category: 'Khoai tây', type: 'Plant', created_by: FARMER_ID };
  const persistedRecords: Record<string, unknown>[] = [];

  const harness = await createWsHarness({
    findProduct: async (id) => {
      if (id === TOMATO_ID) return slowTomatoLookup.promise;
      if (id === MANGO_ID) return slowFailingLookup.promise;
      if (id === POTATO_ID) return fastPotato;
      return null;
    },
    resolveSupportedCrop: async (name) => {
      if (name.includes('Cà chua')) return TOMATO_CROP;
      if (name.includes('Khoai tây')) return POTATO_CROP;
      throw new UnprocessableEntityError(`Unsupported crop: ${name}`, 'UNSUPPORTED_CROP');
    },
    inferPlantDisease: async (_imgs, crop) => result(`${crop.code}_blight`, 0.88, crop),
    createDetection: async (payload) => {
      persistedRecords.push(payload);
    },
  });

  try {
    // 1. Slow start(tomato) + slow failing start(mango) superseded immediately by fast start(potato)
    harness.ws.send(JSON.stringify({ type: 'start', product: TOMATO_ID, sessionId: 'old-start' }));
    harness.ws.send(JSON.stringify({ type: 'start', product: MANGO_ID, sessionId: 'old-fail-start' }));
    harness.ws.send(JSON.stringify({ type: 'start', product: POTATO_ID, sessionId: 'new-start' }));

    const ready = await harness.nextMessage();
    assert.equal(ready.type, 'ready');
    assert.equal(ready.crop, 'potato');
    assert.equal(ready.sessionId, 'new-start');

    // Resolve older slow start(tomato) AND reject older slow start(mango) -> neither may clobber or emit stale messages
    slowTomatoLookup.resolve({
      _id: TOMATO_ID,
      name: 'Cà chua chậm',
      category: 'Cà chua',
      type: 'Plant',
      created_by: FARMER_ID,
    });
    slowFailingLookup.resolve({
      _id: MANGO_ID,
      name: 'Xoài chậm',
      category: 'Xoài',
      type: 'Plant',
      created_by: FARMER_ID,
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.queue.length, 0);

    // Frame must still execute on POTATO_ID / new-start
    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'after-race', image: FRAME_DATA_URL }));
    const res = await harness.nextMessage();
    assert.equal(res.type, 'result');
    assert.equal(res.sessionId, 'new-start');
    assert.equal(res.candidates[0].disease_code, 'potato_blight');
    assert.equal(persistedRecords.length, 1);
    assert.equal(persistedRecords[0].product, POTATO_ID);
  } finally {
    await harness.close();
  }
});

test('live disease WS enforces maxConnections strictly under concurrent async upgrades', async () => {
  const server = http.createServer();
  const wss = attachLiveDiseaseWebSocket(server, {
    maxConnections: 2,
    authenticate: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return { userId: FARMER_ID, role: 'farmer' };
    },
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const sockets: WebSocket[] = [];
  try {
    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () =>
        new Promise<string>((resolve) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}${env.LIVE_DISEASE_PATH}`);
          sockets.push(ws);
          ws.once('open', () => resolve('OPEN'));
          ws.once('unexpected-response', (_req, res) => resolve(`HTTP_${res.statusCode}`));
          ws.once('error', (err) => resolve(`ERR_${err.message}`));
        })
      )
    );
    const opened = outcomes.filter((item) => item === 'OPEN').length;
    const rejected503 = outcomes.filter((item) => item === 'HTTP_503').length;
    assert.equal(opened, 2);
    assert.equal(rejected503, 3);
    assert.equal(wss.clients.size, 2);
  } finally {
    for (const ws of sockets) ws.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('live disease WS rolls back cooldown on transient createDetection failure so subsequent frames persist', async () => {
  let createCalls = 0;
  const harness = await createWsHarness({
    findProduct: async (id) => ({
      _id: id,
      name: 'Cà chua hữu cơ',
      category: 'Cà chua',
      type: 'Plant',
      created_by: FARMER_ID,
    }),
    resolveSupportedCrop: async () => TOMATO_CROP,
    inferPlantDisease: async (_imgs, crop) => result('tomato_late_blight', 0.92, crop),
    createDetection: async () => {
      createCalls += 1;
      if (createCalls === 1) throw new Error('Transient DB write failure');
    },
    cooldownMs: 60_000,
  });

  try {
    harness.ws.send(JSON.stringify({ type: 'start', product: TOMATO_ID, sessionId: 'sess-retry' }));
    const ready = await harness.nextMessage();
    assert.equal(ready.type, 'ready');

    // Frame 1: inference succeeds, createDetection fails -> returns result with persisted=false and rolls back cooldown
    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'f1', image: FRAME_DATA_URL }));
    const res1 = await harness.nextMessage();
    assert.equal(res1.type, 'result');
    assert.equal(res1.frameId, 'f1');
    assert.equal(res1.persisted, false);
    assert.equal(createCalls, 1);

    // Frame 2: within cooldown window, retries persistence cleanly and succeeds
    harness.ws.send(JSON.stringify({ type: 'frame', frameId: 'f2', image: FRAME_DATA_URL }));
    const res2 = await harness.nextMessage();
    assert.equal(res2.type, 'result');
    assert.equal(res2.frameId, 'f2');
    assert.equal(res2.persisted, true);
    assert.equal(createCalls, 2);
  } finally {
    await harness.close();
  }
});
