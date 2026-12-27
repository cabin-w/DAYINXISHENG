export type ErrorStage = 'config' | 'parse' | 'llm' | 'format';

export type HelpTopic = 'parser' | 'llm';

export interface AppErrorOptions {
  code: string;
  title: string;
  detail: string;
  hint?: string;
  stage: ErrorStage;
  technical?: string;
  retryable?: boolean;
  helpTopic?: HelpTopic;
}

/**
 * An error written for the person holding the phone. `detail` explains what
 * happened; `hint` says what to try next. Provider output is kept in
 * `technical` and only shown when the user expands diagnostics.
 */
export class AppError extends Error {
  readonly code: string;
  readonly title: string;
  readonly detail: string;
  readonly hint?: string;
  readonly stage: ErrorStage;
  readonly technical?: string;
  readonly retryable: boolean;
  readonly helpTopic?: HelpTopic;

  constructor(options: AppErrorOptions) {
    super(options.detail);
    this.name = 'AppError';
    this.code = options.code;
    this.title = options.title;
    this.detail = options.detail;
    this.hint = options.hint;
    this.stage = options.stage;
    this.technical = options.technical;
    this.retryable = options.retryable ?? true;
    this.helpTopic = options.helpTopic;
  }
}

export class RequestCancelledError extends Error {
  constructor(message = '请求已取消') {
    super(message);
    this.name = 'RequestCancelledError';
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

export function isCancelledError(value: unknown): value is RequestCancelledError {
  return (
    value instanceof RequestCancelledError ||
    (value instanceof DOMException && value.name === 'AbortError')
  );
}

export function asAppError(value: unknown, fallback: AppErrorOptions): AppError {
  if (value instanceof AppError) return value;
  return new AppError({
    ...fallback,
    technical: value instanceof Error ? value.message : String(value),
  });
}

export function truncateTechnical(value: string, maxLength = 700): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength)}…` : clean;
}
