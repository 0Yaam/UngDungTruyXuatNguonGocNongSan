import { Types } from 'mongoose';
import Product from '../../models/Product';
import TraceEvent, { ACTION_TYPES, type ActionType } from '../../models/TraceEvent';
import { BadRequestError, NotFoundError } from '../../utils/errors';
import {
  decodeTraceabilityTransaction,
  getBlockchainProvider,
  getBlockchainReadContract,
} from './client.service';
import { hashEventData, hashEventDataLegacy } from './hash.service';
import type {
  BatchBlockchainSnapshot,
  BatchHistory,
  DecodedBlockchainTransaction,
  IndexedBlockchainTransaction,
  OnChainAction,
} from './types';

const actionTypeFromIndex = (index: number): ActionType | undefined =>
  ACTION_TYPES[index];

export const batchExistsOnChain = async (batchId: string): Promise<boolean> => {
  const contract = getBlockchainReadContract();
  return contract.batchExists(batchId);
};

export const getBatchHistoryFromChain = async (
  batchId: string
): Promise<BatchHistory> => {
  const contract = getBlockchainReadContract();
  const [owner, rawActions] = await contract.getHistory(batchId);

  const actions: OnChainAction[] = rawActions.map((action: any) => ({
    dataHash: action.dataHash,
    actionType: Number(action.actionType),
    timestamp: Number(action.timestamp),
    recorder: action.recorder,
  }));

  return { batchId, owner, actions };
};

export const verifyActionOnChain = async (
  batchId: string,
  actionIndex: number,
  eventData: Record<string, unknown>,
  hashVersion: 'v1' | 'v2' = 'v2'
): Promise<{
  verified: boolean;
  dataHash: string;
  dataHashVersion: 'v1' | 'v2';
}> => {
  const contract = getBlockchainReadContract();
  const dataHash =
    hashVersion === 'v1'
      ? hashEventDataLegacy(eventData)
      : hashEventData(eventData);
  const verified = await contract.verifyAction(batchId, actionIndex, dataHash);

  return { verified, dataHash, dataHashVersion: hashVersion };
};

export const getDecodedTransactionFromChain = async (
  txHash: string
): Promise<DecodedBlockchainTransaction> => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash || '')) {
    throw new BadRequestError('Mã giao dịch (txHash) không hợp lệ');
  }
  const provider = getBlockchainProvider();
  const [tx, receipt] = await withTimeout(
    Promise.all([
      provider.getTransaction(txHash),
      provider.getTransactionReceipt(txHash),
    ]),
    BLOCKCHAIN_READ_TIMEOUT_MS
  );

  if (!tx) {
    throw new NotFoundError(`Không tìm thấy giao dịch ${txHash}`);
  }

  const block =
    tx.blockNumber !== null
      ? await withTimeout(provider.getBlock(tx.blockNumber), BLOCKCHAIN_READ_TIMEOUT_MS).catch(() => null)
      : null;
  const parsed = decodeTraceabilityTransaction(tx.data);

  let batchId: string | undefined;
  let dataHash: string | undefined;
  let rawActionType: number | undefined;
  let actionType: ActionType | undefined;

  if (parsed?.name === 'createBatch') {
    batchId = String(parsed.args[0]);
  }

  if (parsed?.name === 'addAction') {
    batchId = String(parsed.args[0]);
    dataHash = String(parsed.args[1]);
    rawActionType = Number(parsed.args[2]);
    actionType = actionTypeFromIndex(rawActionType);
  }

  return {
    txHash,
    from: tx.from,
    to: tx.to ?? undefined,
    value: tx.value.toString(),
    blockNumber: tx.blockNumber ?? undefined,
    timestamp: block?.timestamp,
    status:
      receipt == null ? 'pending' : receipt.status === 1 ? 'confirmed' : 'failed',
    methodName: parsed?.name,
    batchId,
    dataHash,
    rawActionType,
    actionType,
  };
};

const BLOCKCHAIN_READ_TIMEOUT_MS = 2500;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race<T>([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const isPublicRole = (userRole?: string) => !userRole || userRole === 'consumer';

const resolveVisibleBatch = async (
  identifier: string,
  userRole?: string
): Promise<{
  resolvedBatchId: string;
  product: { _id: Types.ObjectId; batchTxHash?: string; createdAt?: Date } | null;
}> => {
  const normalized = (identifier || '').trim();
  if (!normalized) {
    throw new NotFoundError('Không tìm thấy thông tin lô blockchain');
  }

  const isObjectId = /^[a-fA-F0-9]{24}$/.test(normalized) && Types.ObjectId.isValid(normalized);
  const rawProduct = isObjectId
    ? await Product.findById(normalized).select('_id batchTxHash createdAt status isDeleted').lean()
    : await Product.findOne({
        batch_code: new RegExp(`^${escapeRegex(normalized)}$`, 'i'),
      })
        .select('_id batchTxHash createdAt status isDeleted')
        .lean();

  if (rawProduct) {
    if (rawProduct.isDeleted === true || (isPublicRole(userRole) && rawProduct.status === 'draft')) {
      throw new NotFoundError(`Không tìm thấy lô ${normalized}`);
    }
    return {
      resolvedBatchId: rawProduct._id.toString(),
      product: rawProduct,
    };
  }

  return {
    resolvedBatchId: normalized,
    product: null,
  };
};

export const getIndexedTransactionsForBatch = async (
  batchId: string,
  userRole?: string
): Promise<IndexedBlockchainTransaction[]> => {
  const { resolvedBatchId, product } = await resolveVisibleBatch(batchId, userRole);
  const events = await TraceEvent.find({
    batchId: resolvedBatchId,
    txHash: { $exists: true, $ne: '' },
  })
    .select(
      '_id txHash blockNumber createdAt eventType dataHash actionIndex onChainStatus'
    )
    .sort({ createdAt: 1 })
    .lean();

  const transactions: IndexedBlockchainTransaction[] = [];

  if (product?.batchTxHash) {
    transactions.push({
      kind: 'BATCH_CREATED',
      txHash: product.batchTxHash,
      timestamp: product.createdAt?.toISOString(),
      onChainStatus: 'confirmed',
    });
  }

  for (const event of events) {
    transactions.push({
      kind: 'TRACE_EVENT',
      txHash: event.txHash!,
      blockNumber: event.blockNumber,
      timestamp: event.createdAt?.toISOString(),
      eventId: event._id.toString(),
      eventType: event.eventType,
      dataHash: event.dataHash,
      actionIndex: event.actionIndex,
      onChainStatus: event.onChainStatus,
    });
  }

  return transactions;
};

export const getBatchBlockchainSnapshot = async (
  batchId: string,
  userRole?: string
): Promise<BatchBlockchainSnapshot> => {
  const { resolvedBatchId } = await resolveVisibleBatch(batchId, userRole);
  const [exists, indexedTransactions] = await Promise.all([
    withTimeout(batchExistsOnChain(resolvedBatchId), BLOCKCHAIN_READ_TIMEOUT_MS).catch(() => false),
    getIndexedTransactionsForBatch(resolvedBatchId, userRole),
  ]);

  const history = exists
    ? await withTimeout(
        getBatchHistoryFromChain(resolvedBatchId),
        BLOCKCHAIN_READ_TIMEOUT_MS
      ).catch(() => null)
    : null;

  return {
    batchId: resolvedBatchId,
    history,
    indexedTransactions,
  };
};
