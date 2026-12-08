import 'dotenv/config';
import { execFileSync } from 'child_process';
import path from 'path';
import mongoose, { Types } from 'mongoose';
import connectDB from '../config/db';
import env from '../config/env';
import User from '../models/User';
import Product from '../models/Product';
import TraceEvent, { type ActionType } from '../models/TraceEvent';
import {
  assertContractDeployed,
  batchExistsOnChain,
  createBatchOnChain,
  getBatchHistoryFromChain,
  hashEventData,
  hashEventDataLegacy,
  recordActionOnChain,
} from '../services/blockchain.service';

export interface ReconcileBlockchainResult {
  skipped: boolean;
  reason?: string;
  batchesChecked: number;
  batchesResynced: number;
  eventsResynced: number;
}

export interface ReconcileBlockchainDeps {
  isConfigured?: () => boolean;
  assertContractDeployed?: typeof assertContractDeployed;
  batchExistsOnChain?: typeof batchExistsOnChain;
  getBatchHistoryFromChain?: typeof getBatchHistoryFromChain;
  createBatchOnChain?: typeof createBatchOnChain;
  recordActionOnChain?: typeof recordActionOnChain;
}

const buildCoreData = (
  batchId: string,
  event: {
    eventType: ActionType;
    description: string;
    details?: Record<string, unknown>;
    recorded_by: { toString(): string };
  }
): Record<string, unknown> => ({
  batchId,
  eventType: event.eventType,
  description: event.description,
  details: event.details || {},
  recordedBy: event.recorded_by.toString(),
});

const computeExpectedHash = (
  coreData: Record<string, unknown>,
  hashVersion?: 'v1' | 'v2'
) => (hashVersion === 'v1' ? hashEventDataLegacy(coreData) : hashEventData(coreData));

export async function reconcileBlockchainState(
  deps: ReconcileBlockchainDeps = {}
): Promise<ReconcileBlockchainResult> {
  const isConfigured =
    deps.isConfigured ??
    (() => Boolean(env.CONTRACT_ADDRESS && env.BLOCKCHAIN_PRIVATE_KEY));

  if (!isConfigured()) {
    return {
      skipped: true,
      reason: 'blockchain-not-configured',
      batchesChecked: 0,
      batchesResynced: 0,
      eventsResynced: 0,
    };
  }

  const checkContract = deps.assertContractDeployed ?? assertContractDeployed;
  const checkBatchExists = deps.batchExistsOnChain ?? batchExistsOnChain;
  const readBatchHistory = deps.getBatchHistoryFromChain ?? getBatchHistoryFromChain;
  const createBatch = deps.createBatchOnChain ?? createBatchOnChain;
  const recordAction = deps.recordActionOnChain ?? recordActionOnChain;

  await checkContract();

  const [flaggedProductIds, confirmedEventProductIds] = await Promise.all([
    Product.find({
      isDeleted: { $ne: true },
      $or: [
        { onChainBatchId: { $exists: true, $nin: ['', null] } },
        { batchTxHash: { $exists: true, $nin: ['', null] } },
      ],
    }).distinct('_id'),
    TraceEvent.find({
      onChainStatus: 'confirmed',
      eventType: { $ne: 'STATUS_UPDATE' },
    }).distinct('product'),
  ]);

  const uniqueIds = Array.from(
    new Set(
      [...flaggedProductIds, ...confirmedEventProductIds]
        .filter(Boolean)
        .map((id) => id.toString())
    )
  ).map((id) => new Types.ObjectId(id));

  if (!uniqueIds.length) {
    return {
      skipped: false,
      batchesChecked: 0,
      batchesResynced: 0,
      eventsResynced: 0,
    };
  }

  const products = await Product.find({
    _id: { $in: uniqueIds },
    isDeleted: { $ne: true },
  })
    .select('_id onChainBatchId batchTxHash')
    .sort({ createdAt: 1 })
    .lean();

  let batchesChecked = 0;
  let batchesResynced = 0;
  let eventsResynced = 0;

  for (const product of products) {
    batchesChecked += 1;
    const batchId = product._id.toString();
    const confirmedEvents = await TraceEvent.find({
      product: product._id,
      onChainStatus: 'confirmed',
      eventType: { $ne: 'STATUS_UPDATE' },
    })
      .sort({ actionIndex: 1, createdAt: 1 })
      .lean();

    const exists = await checkBatchExists(batchId);
    let existingActionCount = 0;

    if (exists) {
      const history = await readBatchHistory(batchId);
      existingActionCount = history.actions.length;

      const allVerified = confirmedEvents.every((event) => {
        if (
          typeof event.actionIndex !== 'number' ||
          event.actionIndex < 0 ||
          event.actionIndex >= history.actions.length
        ) {
          return false;
        }
        const effectiveBatchId = event.batchId || batchId;
        const coreData = buildCoreData(effectiveBatchId, event as any);
        const expectedHash = computeExpectedHash(
          coreData,
          event.dataHashVersion || 'v1'
        );
        return (
          history.actions[event.actionIndex]?.dataHash?.toLowerCase() ===
          expectedHash.toLowerCase()
        );
      });

      if (allVerified) {
        continue;
      }

      // If existing actions already exceed or diverge from DB events, avoid duplicating
      // already-recorded events and only append missing tail actions.
      if (existingActionCount >= confirmedEvents.length) {
        continue;
      }
    } else {
      const batch = await createBatch(batchId);
      await Product.updateOne(
        { _id: product._id },
        {
          $set: {
            onChainBatchId: batchId,
            batchTxHash: batch.txHash,
          },
        }
      );
      batchesResynced += 1;
    }

    const eventsToReplay = confirmedEvents.slice(existingActionCount);
    for (const event of eventsToReplay) {
      const effectiveBatchId = event.batchId || batchId;
      const coreData = buildCoreData(effectiveBatchId, event as any);
      const result = await recordAction(
        batchId,
        coreData,
        event.eventType as ActionType
      );
      await TraceEvent.updateOne(
        { _id: event._id },
        {
          $set: {
            batchId: effectiveBatchId,
            dataHash: result.dataHash,
            dataHashVersion: 'v2',
            txHash: result.txHash,
            blockNumber: result.blockNumber,
            actionIndex: result.actionIndex,
            onChainStatus: 'confirmed',
          },
        }
      );
      eventsResynced += 1;
    }
  }

  return {
    skipped: false,
    batchesChecked,
    batchesResynced,
    eventsResynced,
  };
}

async function runCli() {
  const seedIfEmpty = process.argv.includes('--seed-if-empty');
  await connectDB(env.DB_URI);

  let shouldSeed = false;
  try {
    if (seedIfEmpty) {
      const [userCount, productCount] = await Promise.all([
        User.countDocuments(),
        Product.countDocuments(),
      ]);
      shouldSeed = userCount === 0 && productCount === 0;
    }

    if (!shouldSeed) {
      const result = await reconcileBlockchainState();
      console.log(JSON.stringify({ success: true, ...result }));
    }
  } finally {
    await mongoose.disconnect();
  }

  if (shouldSeed) {
    console.log('Empty database detected; seeding initial demo dataset...');
    const seedScript = path.join(__dirname, 'normalize-mongo-data.js');
    execFileSync(process.execPath, [seedScript], {
      stdio: 'inherit',
      env: process.env,
    });
  }
}

if (require.main === module) {
  runCli().catch((error) => {
    console.error('Blockchain state reconciliation failed:', error?.message || error);
    process.exitCode = 1;
  });
}
