import { createHash } from 'crypto';
import { createTbankToken, verifyTbankToken } from './tbank-token';

describe('T-Bank token signature', () => {
  const password = 'secret_terminal_password';

  it('hashes sorted scalar fields with Password and ignores Token and nested objects', () => {
    const payload = {
      TerminalKey: '123456',
      Amount: 100000,
      OrderId: 'mm_abc',
      Success: true,
      Data: { Ignored: 'nested' },
      Items: [{ Name: 'nested' }],
      Token: 'should_be_ignored',
    };
    const expected = createHash('sha256').update(`100000mm_abc${password}true123456`, 'utf8').digest('hex');
    expect(createTbankToken(payload, password)).toBe(expected);
  });

  it('verifies valid webhook token and rejects tampering', () => {
    const notification = { TerminalKey: '123456', OrderId: 'mm_abc', Success: true, Status: 'CONFIRMED', PaymentId: 777, Amount: 100000 };
    const Token = createTbankToken(notification, password);
    expect(verifyTbankToken({ ...notification, Token }, password)).toBe(true);
    expect(verifyTbankToken({ ...notification, Amount: 100, Token }, password)).toBe(false);
    expect(verifyTbankToken({ ...notification, Token }, 'wrong_password')).toBe(false);
    expect(verifyTbankToken({ ...notification, Token: 'bad' }, password)).toBe(false);
  });
});
