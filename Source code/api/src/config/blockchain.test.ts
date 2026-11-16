import test from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { getSigner } from './blockchain';

test('reuses a nonce manager for sequential blockchain writes', () => {
  const signer = getSigner();

  assert.ok(signer instanceof ethers.NonceManager);
  assert.strictEqual(getSigner(), signer);
});
