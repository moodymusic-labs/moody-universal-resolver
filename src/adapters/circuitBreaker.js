import { MumrError } from '../core/errors.js';

// Per-adapter health circuit breaker (clean-room pattern: failure threshold + cooldown window).
export class CircuitBreaker {
  constructor({ failureThreshold = 3, cooldownMs = 60_000, now = () => Date.now() } = {}) {
    this.failureThreshold = Math.max(1, Number(failureThreshold) || 3);
    this.cooldownMs = Math.max(0, Number(cooldownMs) || 60_000);
    this.now = now;
    this.failures = 0;
    this.openedAt = null;
  }

  isOpen() {
    if (this.openedAt === null) return false;
    if (this.now() - this.openedAt >= this.cooldownMs) {
      return false; // Half-open probe permitted
    }
    return true;
  }

  recordSuccess() {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure() {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openedAt = this.now();
    }
  }

  async execute(providerName, fn) {
    if (this.isOpen()) {
      throw new MumrError(`Circuit breaker open for provider "${providerName}".`, {
        code: 'PROVIDER_CIRCUIT_OPEN',
        status: 503,
        retryable: true,
        provider: providerName,
      });
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      if (err?.retryable !== false && !(err?.status >= 400 && err?.status < 500 && err?.status !== 429)) {
        this.recordFailure();
      }
      throw err;
    }
  }
}
