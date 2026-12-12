import { isOriginAllowed } from './origin-matcher';

describe('isOriginAllowed', () => {
  it('matches exact origins with optional trailing slash', () => {
    expect(isOriginAllowed('http://localhost:3001', ['http://localhost:3001/'], false)).toBe(true);
    expect(isOriginAllowed('http://localhost:3002', ['http://localhost:3001'], false)).toBe(false);
    expect(isOriginAllowed(undefined, ['http://localhost:3001'], false)).toBe(false);
  });

  it('allows dev tunnel subdomains only when wildcards are enabled', () => {
    const patterns = ['https://*.ngrok-free.app', 'https://*.ngrok.app'];
    expect(isOriginAllowed('https://15f4-31-130-130-17.ngrok-free.app', patterns, true)).toBe(true);
    expect(isOriginAllowed('https://abcd-1234.ngrok-free.app', patterns, true)).toBe(true);
    expect(isOriginAllowed('https://tunnel.ngrok.app', patterns, true)).toBe(true);
    expect(isOriginAllowed('https://15f4-31-130-130-17.ngrok-free.app', patterns, false)).toBe(false);
  });

  it('rejects foreign domains, scheme/port mismatch and credentials', () => {
    const patterns = ['https://*.ngrok-free.app'];
    expect(isOriginAllowed('https://ngrok-free.app', patterns, true)).toBe(false);
    expect(isOriginAllowed('https://ngrok-free.app.evil.com', patterns, true)).toBe(false);
    expect(isOriginAllowed('http://tunnel.ngrok-free.app', patterns, true)).toBe(false);
    expect(isOriginAllowed('https://tunnel.ngrok-free.app:8443', patterns, true)).toBe(false);
    expect(isOriginAllowed('https://user:pw@tunnel.ngrok-free.app', patterns, true)).toBe(false);
    expect(isOriginAllowed('https://tunnel.ngrok-free.app', ['not a url'], true)).toBe(false);
  });
});
