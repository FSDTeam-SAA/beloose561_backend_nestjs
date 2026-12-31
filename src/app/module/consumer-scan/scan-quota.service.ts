import { HttpException, Injectable } from '@nestjs/common';
import config from '../../config';

/**
 * Caps AI photo scans per user per UTC day, so the Anthropic account
 * can't be drained by one account. In memory: resets on restart.
 */
@Injectable()
export class ScanQuotaService {
  private readonly used = new Map<string, { day: string; count: number }>();

  constructor(
    private readonly limit: number = config.anthropic.dailyScanLimit,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Counts one scan for the user, or throws 429 once the limit is reached. */
  consume(userId: string): void {
    const day = this.now().toISOString().slice(0, 10);
    const entry = this.used.get(userId);
    const count = entry?.day === day ? entry.count : 0;
    if (count >= this.limit) {
      throw new HttpException(
        `You've reached today's limit of ${this.limit} photo scans. Please try again tomorrow, or use Scan Barcode.`,
        429,
      );
    }
    this.used.set(userId, { day, count: count + 1 });
  }
}
