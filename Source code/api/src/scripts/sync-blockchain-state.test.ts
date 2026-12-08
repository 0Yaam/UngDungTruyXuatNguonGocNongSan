import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../models/User';
import FarmingArea from '../models/FarmingArea';
import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import { hashEventData } from '../services/blockchain/hash.service';
import { reconcileBlockchainState } from './sync-blockchain-state';

let memoryServer: MongoMemoryServer | null = null;
let farmerId = '';
let areaId = '';

const buildTestUri = (baseUri: string, dbName: string) => {
  const url = new URL(baseUri);
  url.pathname = `/${dbName}`;
  return url.toString();
};

const connectTestMongo = async () => {
  const dbName = `agritrace_sync_bc_${process.pid}_${Date.now()}`;
  const candidates: string[] = [];
  const envUri = process.env.DB_URI || process.env.MONGO_URI;
  if (envUri) {
    try {
      candidates.push(buildTestUri(envUri, dbName));
    } catch {
      // ignore invalid URI
    }
  }
  candidates.push(`mongodb://127.0.0.1:27017/${dbName}`);
  for (const uri of candidates) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 2000 });
      return;
    } catch {
      await mongoose.disconnect().catch(() => undefined);
    }
  }
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri(dbName));
};

before(async () => {
  await connectTestMongo();
  const farmer = await User.create({
    first_name: 'Sync',
    last_name: 'Tester',
    email: `sync.${Date.now()}@test.local`,
    password: 'Password@2026',
    role: 'farmer',
    isActive: true,
  });
  farmerId = farmer._id.toString();
  const area = await FarmingArea.create({
    name: 'Vùng Sync Test',
    address: 'Đà Lạt',
    area_size: 1.5,
    owner: farmer._id,
    status: 'active',
  });
  areaId = area._id.toString();
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    await Promise.allSettled(
      Object.values(mongoose.models).map((model) => model.init())
    );
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
  }
  if (memoryServer) {
    await memoryServer.stop().catch(() => undefined);
  }
});

test('reconcileBlockchainState skips cleanly when blockchain is not configured', async () => {
  const result = await reconcileBlockchainState({
    isConfigured: () => false,
  });
  assert.equal(result.skipped, true);
  assert.equal(result.batchesResynced, 0);
  assert.equal(result.eventsResynced, 0);
});

test('reconcileBlockchainState replays missing batches after Hardhat reset and is idempotent on warm restart', async () => {
  const product = await Product.create({
    name: 'Dưa lưới Sync Test',
    batch_code: `SYNC-${Date.now()}`,
    category: 'Trái cây',
    type: 'Plant',
    description: 'Kiểm thử đồng bộ lại blockchain sau cold restart',
    origin: 'Củ Chi',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 80,
    unit: 'kg',
    status: 'active',
    onChainBatchId: 'stale-id',
    batchTxHash: '0x' + '1'.repeat(64),
    created_by: farmerId,
  });
  const batchId = product._id.toString();
  await Product.updateOne({ _id: product._id }, { $set: { onChainBatchId: batchId } });

  const ev1 = await TraceEvent.create({
    product: product._id,
    batchId,
    eventType: 'SEEDING',
    description: 'Gieo hạt đợt 1',
    details: { seed: 'Taki' },
    recorded_by: farmerId,
    onChainStatus: 'confirmed',
    dataHashVersion: 'v2',
    dataHash: '0x' + '2'.repeat(64),
    txHash: '0x' + '3'.repeat(64),
    blockNumber: 2,
    actionIndex: 0,
  });
  const ev2 = await TraceEvent.create({
    product: product._id,
    batchId,
    eventType: 'HARVESTING',
    description: 'Thu hoạch đợt 1',
    details: { grade: 'A' },
    recorded_by: farmerId,
    onChainStatus: 'confirmed',
    dataHashVersion: 'v2',
    dataHash: '0x' + '4'.repeat(64),
    txHash: '0x' + '5'.repeat(64),
    blockNumber: 3,
    actionIndex: 1,
  });
  // STATUS_UPDATE and skipped events must NOT be replayed on-chain
  await TraceEvent.create({
    product: product._id,
    batchId,
    eventType: 'STATUS_UPDATE',
    description: 'Cập nhật trạng thái',
    recorded_by: farmerId,
    onChainStatus: 'skipped',
    dataHashVersion: 'v2',
  });
  await TraceEvent.create({
    product: product._id,
    batchId,
    eventType: 'WATERING',
    description: 'Tưới nước chưa lên chain',
    recorded_by: farmerId,
    onChainStatus: 'skipped',
    dataHashVersion: 'v2',
  });

  // In-memory mock chain (simulates freshly reset Hardhat node)
  const chainBatches = new Map<
    string,
    Array<{ dataHash: string; actionType: number; timestamp: number; recorder: string }>
  >();
  let blockNo = 1;
  let createCalls = 0;
  let recordCalls = 0;

  const mockDeps = {
    isConfigured: () => true,
    assertContractDeployed: async () => undefined,
    batchExistsOnChain: async (id: string) => chainBatches.has(id),
    getBatchHistoryFromChain: async (id: string) => ({
      batchId: id,
      owner: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
      actions: chainBatches.get(id) || [],
    }),
    createBatchOnChain: async (id: string) => {
      createCalls += 1;
      blockNo += 1;
      chainBatches.set(id, []);
      return {
        txHash: `0x${blockNo.toString(16).padStart(64, 'a')}`,
        blockNumber: blockNo,
      };
    },
    recordActionOnChain: async (
      id: string,
      eventData: Record<string, unknown>
    ) => {
      recordCalls += 1;
      blockNo += 1;
      const dataHash = hashEventData(eventData);
      const list = chainBatches.get(id) || [];
      const actionIndex = list.length;
      list.push({
        dataHash,
        actionType: 0,
        timestamp: Math.floor(Date.now() / 1000),
        recorder: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
      });
      chainBatches.set(id, list);
      return {
        txHash: `0x${blockNo.toString(16).padStart(64, 'b')}`,
        blockNumber: blockNo,
        dataHash,
        actionIndex,
      };
    },
  };

  // 1. Cold restart: chain is empty -> must replay batch + 2 confirmed events, preserve product edits
  const firstRun = await reconcileBlockchainState(mockDeps);
  assert.equal(firstRun.skipped, false);
  assert.equal(firstRun.batchesChecked, 1);
  assert.equal(firstRun.batchesResynced, 1);
  assert.equal(firstRun.eventsResynced, 2);
  assert.equal(createCalls, 1);
  assert.equal(recordCalls, 2);

  const updatedProduct = await Product.findById(product._id).lean();
  assert.equal(updatedProduct?.name, 'Dưa lưới Sync Test');
  assert.equal(updatedProduct?.current_quantity, 80);
  assert.notEqual(updatedProduct?.batchTxHash, '0x' + '1'.repeat(64));

  const updatedEv1 = await TraceEvent.findById(ev1._id).lean();
  const updatedEv2 = await TraceEvent.findById(ev2._id).lean();
  assert.equal(updatedEv1?.actionIndex, 0);
  assert.equal(updatedEv2?.actionIndex, 1);
  assert.equal(updatedEv1?.dataHash, chainBatches.get(batchId)?.[0].dataHash);
  assert.equal(updatedEv2?.dataHash, chainBatches.get(batchId)?.[1].dataHash);

  // 2. Warm restart: chain already matches -> ZERO writes!
  const secondRun = await reconcileBlockchainState(mockDeps);
  assert.equal(secondRun.skipped, false);
  assert.equal(secondRun.batchesChecked, 1);
  assert.equal(secondRun.batchesResynced, 0);
  assert.equal(secondRun.eventsResynced, 0);
  assert.equal(createCalls, 1);
  assert.equal(recordCalls, 2);

  // 3. Partial recovery: batch exists on chain with only 1 of 2 events -> replays only the 2nd event
  chainBatches.get(batchId)?.pop();
  const thirdRun = await reconcileBlockchainState(mockDeps);
  assert.equal(thirdRun.batchesResynced, 0);
  assert.equal(thirdRun.eventsResynced, 1);
  assert.equal(createCalls, 1);
  assert.equal(recordCalls, 3);
  assert.equal(chainBatches.get(batchId)?.length, 2);
});
