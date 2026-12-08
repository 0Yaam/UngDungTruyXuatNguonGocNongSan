import type { ActionType } from '../../models/TraceEvent';
import { ACTION_TYPES } from '../../models/TraceEvent';
import { BadRequestError } from '../../utils/errors';
import { hashEventData } from './hash.service';
import {
  getBlockchainReadContract,
  getBlockchainSigner,
  getBlockchainWriteContract,
} from './client.service';
import type { BlockchainTxResult, RecordActionResult } from './types';

// Traceability.sol ActionType enum supports indices 0..6 (excludes STATUS_UPDATE).
const ONCHAIN_ACTION_COUNT = 7;

let writeQueue: Promise<unknown> = Promise.resolve();

const runSerializedWrite = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => undefined);
  return next;
};

const resetNonce = () => {
  try {
    getBlockchainSigner().reset();
  } catch {
    // Ignore reset failure when signer is uninitialized.
  }
};

const isNonceError = (error: any): boolean => {
  const code = String(error?.code || '').toUpperCase();
  const message = String(
    error?.error?.message || error?.shortMessage || error?.message || ''
  ).toLowerCase();
  return (
    code === 'NONCE_EXPIRED' ||
    message.includes('nonce too high') ||
    message.includes('nonce too low') ||
    message.includes('nonce has already been used') ||
    message.includes('invalid nonce')
  );
};

const runWithFreshNonce = async <T>(fn: () => Promise<T>): Promise<T> => {
  resetNonce();
  try {
    return await fn();
  } catch (error) {
    resetNonce();
    if (isNonceError(error)) {
      return await fn();
    }
    throw error;
  }
};

export const createBatchOnChain = async (
  batchId: string
): Promise<BlockchainTxResult> =>
  runSerializedWrite(() =>
    runWithFreshNonce(async () => {
      const contract = getBlockchainWriteContract();
      const tx = await contract.createBatch(batchId);
      const receipt = await tx.wait();

      return {
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber,
      };
    })
  );

const isBatchAlreadyExistsError = (error: any): boolean => {
  const message = String(
    error?.reason || error?.shortMessage || error?.error?.message || error?.message || ''
  ).toLowerCase();
  return message.includes('batch already exists');
};

export const ensureBatchOnChain = async (
  batchId: string
): Promise<{ created: boolean; txHash?: string; blockNumber?: number }> =>
  runSerializedWrite(async () => {
    const readonlyContract = getBlockchainReadContract();
    const exists = await readonlyContract.batchExists(batchId);
    if (exists) {
      return { created: false };
    }

    try {
      const result = await runWithFreshNonce(async () => {
        const contract = getBlockchainWriteContract();
        const tx = await contract.createBatch(batchId);
        const receipt = await tx.wait();

        return {
          created: true,
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
        };
      });
      return result;
    } catch (error) {
      if (isBatchAlreadyExistsError(error)) {
        return { created: false };
      }
      throw error;
    }
  });

export const recordActionOnChain = async (
  batchId: string,
  eventData: Record<string, unknown>,
  eventType: ActionType
): Promise<RecordActionResult> => {
  const actionTypeIndex = ACTION_TYPES.indexOf(eventType);
  if (actionTypeIndex < 0 || actionTypeIndex >= ONCHAIN_ACTION_COUNT) {
    throw new BadRequestError(
      `Loại sự kiện "${eventType}" không hỗ trợ ghi lên smart contract`
    );
  }

  return runSerializedWrite(() =>
    runWithFreshNonce(async () => {
      const contract = getBlockchainWriteContract();
      const dataHash = hashEventData(eventData);

      const tx = await contract.addAction(batchId, dataHash, actionTypeIndex);
      const receipt = await tx.wait();

      const readonlyContract = getBlockchainReadContract();
      const count = await readonlyContract.getActionCount(batchId);
      const actionIndex = Number(count) - 1;

      return {
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        dataHash,
        actionIndex,
      };
    })
  );
};
