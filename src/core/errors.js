export class MumrError extends Error {
  constructor(
    message,
    {
      code = 'MUMR_ERROR',
      status = 500,
      retryable = false,
      retryAfter = null,
      provider = null,
      details = null,
    } = {}
  ) {
    super(message);
    this.name = 'MumrError';
    this.code = code;
    this.status = status;
    this.retryable = Boolean(retryable);
    this.retryAfter = retryAfter != null && Number.isFinite(Number(retryAfter)) ? Number(retryAfter) : null;
    this.provider = provider || null;
    this.details = details ?? null;
  }
}
