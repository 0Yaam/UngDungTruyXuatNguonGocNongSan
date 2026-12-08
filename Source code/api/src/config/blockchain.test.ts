import test from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import env from './env';
import { getProvider, getSigner } from './blockchain';

test('reuses a nonce manager for sequential blockchain writes', () => {
  const originalKey = env.BLOCKCHAIN_PRIVATE_KEY;
  if (!env.BLOCKCHAIN_PRIVATE_KEY) {
    env.BLOCKCHAIN_PRIVATE_KEY =
      '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
  }
  try {
    const signer = getSigner();

    assert.ok(signer instanceof ethers.NonceManager);
    assert.strictEqual(getSigner(), signer);
  } finally {
    env.BLOCKCHAIN_PRIVATE_KEY = originalKey;
  }
});

test('disables JsonRpcProvider cacheTimeout so nonce resets fetch fresh node state', () => {
  const provider = getProvider();
  assert.strictEqual(provider._getOption('cacheTimeout'), -1);
});
