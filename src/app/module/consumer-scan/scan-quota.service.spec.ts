import { HttpException } from '@nestjs/common';
import { ScanQuotaService } from './scan-quota.service';

describe('ScanQuotaService', () => {
  let now = new Date('2026-12-30T10:00:00Z');
  const quota = () => new ScanQuotaService(2, () => now);

  beforeEach(() => {
    now = new Date('2026-12-30T10:00:00Z');
  });

  it('allows scans up to the daily limit, then refuses with 429', () => {
    const q = quota();
    q.consume('u1');
    q.consume('u1');
    try {
      q.consume('u1');
      fail('expected the third scan to be refused');
    } catch (e) {
      expect(e).toBeInstanceOf(HttpException);
      expect((e as HttpException).getStatus()).toBe(429);
    }
  });

  it('counts each user separately', () => {
    const q = quota();
    q.consume('u1');
    q.consume('u1');
    expect(() => q.consume('u2')).not.toThrow();
  });

  it('resets on the next day', () => {
    const q = quota();
    q.consume('u1');
    q.consume('u1');
    now = new Date('2026-12-31T00:00:01Z');
    expect(() => q.consume('u1')).not.toThrow();
  });
});
