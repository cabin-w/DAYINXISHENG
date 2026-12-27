import {
  AppError,
  RequestCancelledError,
  isAppError,
  truncateTechnical,
} from './errors';

export interface LLMRequest {
  apiBase: string;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  signal?: AbortSignal;
  onProgress?: (progress: { contentChars: number; reasoningChars: number }) => void;
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  maxTokens?: number;
}

export interface LLMResult {
  text: string;
  finishReason: string | null;
}

export interface LLMCredentials {
  apiBase: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_MAX_TOKENS = 8192;
export const LLM_IDLE_TIMEOUT_MS = 75_000;
export const LLM_TOTAL_TIMEOUT_MS = 300_000;

function normalizeInputBase(apiBase: string): string {
  const trimmed = apiBase.trim();
  if (!trimmed) return '';
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed);
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(trimmed);
  if (hasScheme) return trimmed;
  return `${isLocal ? 'http' : 'https'}://${trimmed}`;
}

export function isLocalApiBase(apiBase: string): boolean {
  try {
    const url = new URL(normalizeInputBase(apiBase));
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Turn a provider base URL (or a pasted full endpoint) into a chat completions URL. */
export function resolveChatEndpoint(apiBase: string): string {
  const normalized = normalizeInputBase(apiBase);
  if (!normalized) {
    throw new AppError({
      code: 'config-llm-missing',
      title: '还没有填写模型 API 地址',
      detail: '应用需要知道向哪个 OpenAI 兼容接口发送分析请求。',
      hint: '在「连接设置」里选择服务商，或填写以 /v1 结尾的兼容接口地址。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }

  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new AppError({
      code: 'config-llm-invalid',
      title: '模型 API 地址的格式不太对',
      detail: '这不是一个可以请求的网址。',
      hint: '请填写形如 https://api.deepseek.com/v1 的 OpenAI 兼容接口地址。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError({
      code: 'config-llm-invalid',
      title: '模型 API 地址需要使用 HTTP(S)',
      detail: '当前地址不是网页可请求的 HTTP(S) 接口。',
      hint: '请填写以 https:// 开头的 API 地址。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }

  url.hash = '';
  const path = url.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(path)) {
    url.pathname = path;
  } else if (path === '') {
    url.pathname = '/v1/chat/completions';
  } else if (/\/(?:v1|v4|compatible-mode\/v1)$/i.test(path)) {
    url.pathname = `${path}/chat/completions`;
  } else {
    url.pathname = `${path}/chat/completions`;
  }
  return url.toString();
}

export function isLLMConfigured(credentials: LLMCredentials): boolean {
  const hasBase = credentials.apiBase.trim().length > 0;
  const hasModel = credentials.model.trim().length > 0;
  const hasKey = credentials.apiKey.trim().length > 0;
  return hasBase && hasModel && hasKey;
}

export function validateLLMConfig(credentials: LLMCredentials): AppError | null {
  try {
    resolveChatEndpoint(credentials.apiBase);
  } catch (error) {
    if (isAppError(error)) return error;
    throw error;
  }

  if (!credentials.model.trim()) {
    return new AppError({
      code: 'config-model-missing',
      title: '还没有填写模型名称',
      detail: '同一个服务商通常提供多个模型，需要告诉应用调用哪一个。',
      hint: '在「连接设置」里填写模型 ID，例如 deepseek-chat 或 gpt-4o-mini。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }

  if (!credentials.apiKey.trim()) {
    return new AppError({
      code: 'config-key-missing',
      title: '还没有填写 API Key',
      detail: 'API Key 只会随请求发送到所选服务商的 API，并保存在当前浏览器中。',
      hint: '在「连接设置」里填好 Key；填写后会自动保存在本机。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }
  return null;
}

function extractContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const record = part as Record<string, unknown>;
          return typeof record.text === 'string' ? record.text : '';
        }
        return '';
      })
      .join('');
  }
  return '';
}

function extractServerErrorMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const root = payload as Record<string, unknown>;
  const error = root.error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const nested = error as Record<string, unknown>;
    if (typeof nested.message === 'string') return nested.message;
    if (typeof nested.detail === 'string') return nested.detail;
  }
  if (typeof root.message === 'string') return root.message;
  if (typeof root.msg === 'string') return root.msg;
  if (typeof root.detail === 'string') return root.detail;
  return '';
}

function parseErrorPayload(raw: string): { message: string; payload: unknown | null } {
  try {
    const payload = JSON.parse(raw);
    return { message: extractServerErrorMessage(payload), payload };
  } catch {
    return { message: '', payload: null };
  }
}

function mapLLMHttpError(status: number, serverMessage: string, raw: string): AppError {
  const base = {
    stage: 'llm' as const,
    technical: truncateTechnical(raw),
    helpTopic: 'llm' as const,
  };
  const suffix = serverMessage ? `服务端说明：${serverMessage}` : '';

  if (status === 401) {
    return new AppError({
      ...base,
      code: 'llm-auth',
      title: 'API Key 没有通过验证',
      detail: suffix || '模型服务拒绝了这次请求，API Key 可能填错、过期，或不属于当前服务商。',
      hint: '回到「连接设置」检查 API Key 与模型名称是否与所选服务商匹配。Key 只会发送给所选服务商。',
    });
  }
  if (status === 402) {
    return new AppError({
      ...base,
      code: 'llm-payment',
      title: '模型账户余额或额度不足',
      detail: suffix || '模型服务返回了需要付费/额度不足的状态。',
      hint: '检查服务商账户余额与用量限额后再试。',
    });
  }
  if (status === 403) {
    return new AppError({
      ...base,
      code: 'llm-forbidden',
      title: '模型服务拒绝了访问',
      detail: suffix || '这个 API Key 可能没有调用该模型的权限，或该模型尚未开通。',
      hint: '确认模型 ID 有权限使用；部分模型需要先在服务商控制台开通。',
    });
  }
  if (status === 404) {
    return new AppError({
      ...base,
      code: 'llm-not-found',
      title: '没有找到模型接口',
      detail: suffix || '接口返回了 404，可能是所选服务商没有这个模型 ID。',
      hint: '核对模型名称（DeepSeek 如 deepseek-chat，OpenAI 如 gpt-4o-mini）。',
    });
  }
  if (status === 408 || status === 504) {
    return new AppError({
      ...base,
      code: 'llm-timeout',
      title: '模型服务响应超时',
      detail: suffix || '模型服务在等待上游生成时超时了。',
      hint: '稍后重试；也可以换用响应更快的模型，或减少歌单曲目数量。',
    });
  }
  if (status === 429) {
    return new AppError({
      ...base,
      code: 'llm-rate-limit',
      title: '模型请求太快，或额度用完了',
      detail: suffix || '模型服务返回了限流 / 配额状态（429）。',
      hint: '稍等片刻再试；检查服务商控制台的速率限制、余额与当日额度。',
    });
  }
  if (status === 400 || status === 422) {
    const lower = serverMessage.toLowerCase();
    const contextIssue =
      /context|maximum.*token|too many tokens|token limit|prompt.*too long|超出.*长度|上下文/.test(lower);
    if (contextIssue) {
      return new AppError({
        ...base,
        code: 'llm-context',
        title: '模型的上下文装不下这份歌单',
        detail: suffix || '模型表示输入超过了上下文长度限制。',
        hint: '换用上下文窗口更大的模型；如果只是歌单没取回来，去 GoMusic 下载 TXT 后上传即可。',
      });
    }
    return new AppError({
      ...base,
      code: 'llm-bad-request',
      title: '模型服务没有接受这次请求',
      detail: suffix || '请求参数或模型名称可能不被当前接口支持。',
      hint: '确认模型名称正确；推理模型或新模型可能有不同的参数要求。',
    });
  }
  if (status === 503 || status >= 500) {
    return new AppError({
      ...base,
      code: 'llm-upstream',
      title: '模型服务暂时不可用',
      detail: suffix || `模型服务返回了 HTTP ${status}。`,
      hint: '这通常是服务商的临时波动；稍后重试，或换一个模型。',
    });
  }
  return new AppError({
    ...base,
    code: 'llm-http',
    title: `模型服务返回了错误（HTTP ${status}）`,
    detail: suffix || '模型服务没有完成这次请求。',
    hint: '检查接口地址、Key 和模型名称是否正确。',
  });
}

function buildBody(model: string, system: string, user: string, maxTokens: number, tokenField: 'max_tokens' | 'max_completion_tokens'): Record<string, unknown> {
  return {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    stream: true,
    [tokenField]: maxTokens,
  };
}

interface ChatChoiceDelta {
  content?: unknown;
  reasoning_content?: unknown;
  reasoning?: unknown;
}

interface ChatChunk {
  choices?: Array<{
    delta?: ChatChoiceDelta;
    message?: { content?: unknown; reasoning_content?: unknown };
    text?: unknown;
    finish_reason?: unknown;
  }>;
  usage?: unknown;
  error?: unknown;
  message?: unknown;
}

function shouldRetryWithCompletionTokens(status: number, serverMessage: string): boolean {
  if (status !== 400) return false;
  if (!/max_completion_tokens/i.test(serverMessage)) return false;
  return /max_tokens/i.test(serverMessage) && !/context length|context window|上下文/i.test(serverMessage);
}

function mapNetworkError(error: unknown): AppError {
  return new AppError({
    code: 'llm-network',
    title: '没能连上模型 API',
      detail: '浏览器无法读取模型服务的响应。常见原因是网络中断，或服务不允许浏览器跨域访问（CORS）。',
      hint: '确认网络可用；若服务商限制浏览器跨域直连（CORS），请换用支持的网络或服务。',
    stage: 'llm',
    technical: error instanceof Error ? error.message : String(error),
    helpTopic: 'llm',
  });
}

interface StreamOutcome {
  text: string;
  finishReason: string | null;
}

/**
 * Read an OpenAI-compatible SSE stream. Each `data:` payload is accumulated
 * until it parses as JSON, which accommodates both single-line events and
 * multi-line data blocks. The parser is deliberately independent from the
 * DOM so it can be exercised in unit tests.
 */
export async function readSSEStream(
  body: ReadableStream<Uint8Array>,
  onDelta?: (text: string, reasoning: string) => void,
  onActivity?: () => void,
): Promise<StreamOutcome> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataBuffer: string[] = [];
  let text = '';
  let reasoning = '';
  let finishReason: string | null = null;
  let streamError: AppError | null = null;

  const handlePayload = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    let chunk: ChatChunk;
    try {
      chunk = JSON.parse(trimmed) as ChatChunk;
    } catch {
      return;
    }
    if (chunk.error) {
      const message = extractServerErrorMessage(chunk);
      streamError = new AppError({
        code: 'llm-stream-error',
        title: '模型在生成中途报错',
        detail: message || '模型服务在流式输出中返回了错误。',
        hint: '稍后重试；若反复出现，检查模型服务状态、账户额度与内容策略。',
        stage: 'llm',
        technical: truncateTechnical(trimmed),
        helpTopic: 'llm',
      });
      return;
    }
    const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
    for (const choice of choices) {
      const delta = choice.delta ?? choice.message;
      if (delta) {
        const contentDelta = extractContent(delta.content);
        const reasoningDelta = extractContent(
          (delta as Record<string, unknown>).reasoning_content ??
            (delta as Record<string, unknown>).reasoning,
        );
        if (contentDelta) {
          text += contentDelta;
          onDelta?.(contentDelta, '');
        }
        if (reasoningDelta) {
          reasoning += reasoningDelta;
          onDelta?.('', reasoningDelta);
        }
      }
      if (typeof choice.text === 'string' && choice.text) {
        text += choice.text;
        onDelta?.(choice.text, '');
      }
      if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }
    }
  };

  const flushData = () => {
    if (dataBuffer.length === 0) return;
    const joined = dataBuffer.join('\n');
    dataBuffer = [];
    handlePayload(joined);
  };

  const consumeLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      flushData();
      return;
    }
    if (line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trimStart();
    if (payload === '[DONE]') {
      flushData();
      dataBuffer = [];
      return;
    }
    dataBuffer.push(payload);
    // Most OpenAI-compatible providers send one JSON object per data line and
    // a blank line after it. Parsing eagerly keeps things resilient when a
    // proxy drops the trailing blank line; multi-line payloads still work.
    const joined = dataBuffer.join('\n');
    try {
      JSON.parse(joined);
      dataBuffer = [];
      handlePayload(joined);
    } catch {
      // Wait for more lines (or the blank-line boundary).
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      onActivity?.();
      buffer += decoder.decode(value, { stream: true });
      let newlineAt = buffer.indexOf('\n');
      while (newlineAt !== -1) {
        consumeLine(buffer.slice(0, newlineAt));
        buffer = buffer.slice(newlineAt + 1);
        newlineAt = buffer.indexOf('\n');
      }
      if (streamError) break;
    }
    buffer += decoder.decode();
    if (buffer) consumeLine(buffer);
    flushData();
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  if (streamError) throw streamError;
  return { text, finishReason };
}

function extractNonStreamResult(payload: unknown): StreamOutcome {
  if (!payload || typeof payload !== 'object') {
    throw new AppError({
      code: 'llm-empty',
      title: '模型返回了看不懂的内容',
      detail: '响应既不是流式事件，也不是标准的 Chat Completions JSON。',
      hint: '确认所选服务商返回的是 OpenAI 兼容的 /chat/completions 响应。',
      stage: 'llm',
      technical: truncateTechnical(String(payload)),
      helpTopic: 'llm',
    });
  }
  const root = payload as Record<string, unknown>;
  if (root.error) {
    const message = extractServerErrorMessage(root);
    throw new AppError({
      code: 'llm-response-error',
      title: '模型服务返回了错误',
      detail: message || '模型服务在响应中返回了错误。',
      hint: '检查模型名称与服务商状态后重试。',
      stage: 'llm',
      technical: truncateTechnical(JSON.stringify(root)),
      helpTopic: 'llm',
    });
  }
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const choice = choices[0] as Record<string, unknown> | undefined;
  if (!choice) {
    throw new AppError({
      code: 'llm-empty',
      title: '模型没有返回报告',
      detail: '响应里没有 choices 内容。',
      hint: '确认模型 ID 可用，且该接口兼容 OpenAI Chat Completions。',
      stage: 'llm',
      technical: truncateTechnical(JSON.stringify(root)),
      helpTopic: 'llm',
    });
  }
  const message = (choice.message ?? {}) as Record<string, unknown>;
  const text = extractContent(message.content) || extractContent(choice.text);
  const finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
  return { text, finishReason };
}

function explainFinishReason(finishReason: string | null, text: string): AppError | null {
  if (finishReason === 'length') {
    return new AppError({
      code: 'llm-truncated',
      title: '报告在结尾处被截断了',
      detail: '模型达到了本次输出的最大长度，JSON 没有写完。',
      hint: '请重试一次；如果仍被截断，换用输出上限更高的模型。',
      stage: 'llm',
      technical: truncateTechnical(text.slice(-500)),
      helpTopic: 'llm',
    });
  }
  if (finishReason === 'content_filter') {
    return new AppError({
      code: 'llm-content-filter',
      title: '模型的内容策略拦下了这次生成',
      detail: '模型服务以内容策略为由中止了输出。',
      hint: '请检查歌单里是否有敏感曲目，稍作删减后重试，或换用其他模型。',
      stage: 'llm',
      retryable: false,
      helpTopic: 'llm',
    });
  }
  return null;
}

interface FetchState {
  controller: AbortController;
  timedOut: () => boolean;
  cancelled: () => boolean;
  cleanup: () => void;
  touch: () => void;
}

function createStreamFetchState(
  external: AbortSignal | undefined,
  idleTimeoutMs: number,
  totalTimeoutMs: number,
): FetchState {
  const controller = new AbortController();
  let didTimeout = false;
  let didCancel = false;
  let idleTimer: ReturnType<typeof setTimeout>;

  const onAbort = () => {
    didCancel = true;
    controller.abort();
  };
  if (external) {
    if (external.aborted) onAbort();
    else external.addEventListener('abort', onAbort, { once: true });
  }

  const totalTimer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, totalTimeoutMs);

  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, idleTimeoutMs);
  };
  armIdle();

  return {
    controller,
    timedOut: () => didTimeout,
    cancelled: () => didCancel,
    touch: armIdle,
    cleanup: () => {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Stream a report from a user-configured OpenAI-compatible Chat Completions
 * endpoint. The API key is sent only to that endpoint.
 */
export async function generateReportText(request: LLMRequest): Promise<LLMResult> {
  const endpoint = resolveChatEndpoint(request.apiBase);
  const model = request.model.trim();
  if (!model) {
    throw new AppError({
      code: 'config-model-missing',
      title: '还没有填写模型名称',
      detail: '应用需要知道调用服务商提供的哪个模型。',
      hint: '在「连接设置」里填写模型 ID。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }
  if (!request.apiKey.trim()) {
    throw new AppError({
      code: 'config-key-missing',
      title: '还没有填写 API Key',
      detail: '模型服务需要 API Key 才能接受请求。',
      hint: '在「连接设置」里填写 Key 后重试。',
      stage: 'config',
      retryable: false,
      helpTopic: 'llm',
    });
  }

  const maxTokens = Math.max(512, Math.min(16_000, request.maxTokens ?? DEFAULT_MAX_TOKENS));
  const idleTimeoutMs = request.idleTimeoutMs ?? LLM_IDLE_TIMEOUT_MS;
  const totalTimeoutMs = request.totalTimeoutMs ?? LLM_TOTAL_TIMEOUT_MS;
  const state = createStreamFetchState(request.signal, idleTimeoutMs, totalTimeoutMs);
  const startedAt = Date.now();
  let contentChars = 0;
  let reasoningChars = 0;
  let tokenField: 'max_tokens' | 'max_completion_tokens' = 'max_tokens';
  let retriedParameter = false;

  const emitProgress = () => {
    request.onProgress?.({ contentChars, reasoningChars });
  };

  try {
    while (true) {
      const body = buildBody(model, request.system, request.user, maxTokens, tokenField);
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
            ...(request.apiKey.trim() ? { Authorization: `Bearer ${request.apiKey.trim()}` } : {}),
          },
          body: JSON.stringify(body),
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: state.controller.signal,
        });
      } catch (error) {
        if (state.cancelled()) throw new RequestCancelledError();
        if (state.timedOut()) throw timeoutError(idleTimeoutMs, totalTimeoutMs, Date.now() - startedAt);
        if (error instanceof TypeError || error instanceof Error) throw mapNetworkError(error);
        throw error;
      }

      state.touch();

      if (!response.ok) {
        const raw = await response.text();
        const { message } = parseErrorPayload(raw);

        if (
          !retriedParameter &&
          shouldRetryWithCompletionTokens(response.status, message || raw)
        ) {
          // Some newer models only accept max_completion_tokens. Retry once
          // with that field; no extra request is made for ordinary errors.
          retriedParameter = true;
          tokenField = 'max_completion_tokens';
          continue;
        }
        throw mapLLMHttpError(response.status, message, raw);
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      const isSSE = contentType.includes('text/event-stream');
      let outcome: StreamOutcome | null = null;

      if (isSSE && response.body) {
        outcome = await readSSEStream(
          response.body,
          (contentDelta, reasoningDelta) => {
            contentChars += contentDelta.length;
            reasoningChars += reasoningDelta.length;
            emitProgress();
          },
          () => state.touch(),
        );
      } else {
        const raw = await response.text();
        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch {
          // Some gateways stream without a text/event-stream content type.
          if (raw.includes('data:')) {
            const stream = new Response(raw).body;
            if (stream) {
              outcome = await readSSEStream(stream, (contentDelta, reasoningDelta) => {
                contentChars += contentDelta.length;
                reasoningChars += reasoningDelta.length;
                emitProgress();
              });
            } else {
              throw new AppError({
                code: 'llm-empty',
                title: '模型没有返回报告',
                detail: '模型服务返回了空内容。',
                hint: '请稍后重试，或换一个模型。',
                stage: 'llm',
                technical: truncateTechnical(raw),
                helpTopic: 'llm',
              });
            }
          } else {
            throw new AppError({
              code: 'llm-not-json',
              title: '模型返回了看不懂的内容',
              detail: '响应既不是 SSE 事件流，也不是标准 JSON。',
      hint: '确认所选服务商返回的是 /chat/completions 接口响应，而不是网页或其他 API。',
              stage: 'llm',
              technical: truncateTechnical(raw),
              helpTopic: 'llm',
            });
          }
        }
        if (payload !== undefined) outcome = extractNonStreamResult(payload);
      }

      if (!outcome) {
        throw new AppError({
          code: 'llm-empty',
          title: '模型没有返回报告',
          detail: '模型服务返回了空响应。',
          hint: '请稍后重试，或换一个模型。',
          stage: 'llm',
          helpTopic: 'llm',
        });
      }

      if (!outcome.text.trim()) {
        const finishError = explainFinishReason(outcome.finishReason, outcome.text);
        if (finishError) throw finishError;
        throw new AppError({
          code: 'llm-empty',
          title: '模型没有返回报告',
          detail: reasoningChars > 0 ? '模型只输出了思考过程，没有给出最终正文。' : '模型返回了空内容。',
          hint: '请重试；若持续为空，确认模型支持普通对话输出，或换一个模型。',
          stage: 'llm',
          technical: `finish_reason=${outcome.finishReason ?? 'null'}; reasoning_chars=${reasoningChars}`,
          helpTopic: 'llm',
        });
      }

      const finishError = explainFinishReason(outcome.finishReason, outcome.text);
      if (finishError) throw finishError;

      return { text: outcome.text, finishReason: outcome.finishReason };
    }
  } catch (error) {
    if (isAppError(error) || error instanceof RequestCancelledError) throw error;
    if (state.cancelled()) throw new RequestCancelledError();
    if (state.timedOut()) throw timeoutError(idleTimeoutMs, totalTimeoutMs, Date.now() - startedAt);
    if (error instanceof TypeError) throw mapNetworkError(error);
    throw new AppError({
      code: 'llm-unknown',
      title: '生成时出现了意外',
      detail: '应用没能完成这次模型调用。',
      hint: '请稍后重试；如果问题持续，检查连接设置。',
      stage: 'llm',
      technical: error instanceof Error ? error.message : String(error),
      helpTopic: 'llm',
    });
  } finally {
    state.cleanup();
  }
}

export interface LLMTestResult {
  latencyMs: number;
  reply: string;
}

/**
 * A tiny real request used by the settings sheet to verify base URL, key and
 * model before a long report generation. It costs only a handful of tokens.
 */
export async function testLLMConnection(credentials: LLMCredentials): Promise<LLMTestResult> {
  const configError = validateLLMConfig(credentials);
  if (configError) throw configError;
  const endpoint = resolveChatEndpoint(credentials.apiBase);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  const startedAt = Date.now();

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(credentials.apiKey.trim() ? { Authorization: `Bearer ${credentials.apiKey.trim()}` } : {}),
      },
      body: JSON.stringify({
        model: credentials.model.trim(),
        messages: [
          { role: 'system', content: 'You are a connection test. Reply with OK only.' },
          { role: 'user', content: '只回复：OK' },
        ],
        stream: false,
        max_tokens: 16,
      }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });

    const raw = await response.text();
    if (!response.ok) {
      const { message } = parseErrorPayload(raw);
      throw mapLLMHttpError(response.status, message, raw);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new AppError({
        code: 'llm-not-json',
        title: '模型接口的响应看不懂',
        detail: '测试请求返回了非 JSON 内容。',
      hint: '确认所选服务商返回的是 OpenAI 兼容的 /chat/completions 响应。',
        stage: 'llm',
        technical: truncateTechnical(raw),
        helpTopic: 'llm',
      });
    }
    const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    if (!root || !Array.isArray(root.choices)) {
      const message = extractServerErrorMessage(payload);
      throw new AppError({
        code: 'llm-test-shape',
        title: '接口有响应，但不像 Chat Completions',
      detail: message || '返回里没有 choices 字段，可能所选服务商返回的不是对话接口响应。',
        hint: '请使用 OpenAI 兼容的 Chat Completions 地址，例如以 /v1 结尾。',
        stage: 'llm',
        technical: truncateTechnical(raw),
        helpTopic: 'llm',
      });
    }
    const choice = root.choices[0] as Record<string, unknown> | undefined;
    const message = ((choice?.message ?? {}) as Record<string, unknown>).content;
    return { latencyMs: Date.now() - startedAt, reply: extractContent(message).slice(0, 40) };
  } catch (error) {
    if (isAppError(error)) throw error;
    if (controller.signal.aborted) {
      throw new AppError({
        code: 'llm-test-timeout',
        title: '模型接口没有及时回应',
        detail: '测试请求等待超过 35 秒。',
        hint: '稍后重试；也可以换一个响应更快的模型。',
        stage: 'llm',
        helpTopic: 'llm',
      });
    }
    if (error instanceof TypeError || error instanceof Error) throw mapNetworkError(error);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function timeoutError(idleTimeoutMs: number, totalTimeoutMs: number, elapsedMs: number): AppError {
  const total = elapsedMs >= totalTimeoutMs - 1000;
  return new AppError({
    code: 'llm-timeout',
    title: '模型这次想了太久',
    detail: total
      ? `整次生成超过了 ${Math.round(totalTimeoutMs / 1000)} 秒，已停止等待。`
      : `超过 ${Math.round(idleTimeoutMs / 1000)} 秒没有收到新的生成内容，已停止等待。`,
    hint: '模型可能正在排队或网络不稳定。请稍后重试，或换用响应更快的模型。',
    stage: 'llm',
    retryable: true,
    helpTopic: 'llm',
  });
}
