import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walletPaymentStatus } from './wallet-payment-status.ts';

const own = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

test('a success return without an attempt id never confirms a wallet credit', () => {
  assert.equal(walletPaymentStatus(null, [{ id: other, status: 'succeeded' }]), 'waiting');
  assert.equal(walletPaymentStatus('success', [{ id: own, status: 'succeeded' }]), 'waiting');
});

test('another successful topup cannot confirm the returned attempt', () => {
  assert.equal(walletPaymentStatus(own, [{ id: other, status: 'succeeded' }, { id: own, status: 'pending' }]), 'waiting');
  assert.equal(walletPaymentStatus(own, []), 'waiting');
});

test('only the matching server-confirmed attempt displays successful credit', () => {
  assert.equal(walletPaymentStatus(own, [{ id: own, status: 'succeeded' }]), 'confirmed');
});

test('failed and refunded attempts never display successful credit', () => {
  assert.equal(walletPaymentStatus(own, [{ id: own, status: 'failed' }]), 'failed');
  assert.equal(walletPaymentStatus(own, [{ id: own, status: 'refunded' }]), 'refunded');
  assert.equal(walletPaymentStatus(own, [{ id: own, status: 'refund_pending' }]), 'refund_review');
});
