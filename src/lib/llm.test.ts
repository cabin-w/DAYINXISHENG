import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MAX_TOKENS,
  generateReportText,
  isLLMConfigured,
  readSSEStream,
  resolveChatEndpoint,
  testLLMConnection,
  validateLLMConfig,
} from './llm';
import { AppError, RequestCancelledError } from './errors';

const encoder = new TextEncoder();

function byteStream(...parts: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

function sseText(events: unknown[], done = true): string {
  return (
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') +
    (done ? 'data: [DONE]\n\n' : '')
  );
}

function sseResponse(events: unknown[], done = true): Response {
  return new Response(byteStream(encoder.encode(sseText(events, done))), {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
}

function contentEvent(content: string, finishReason: string | null = null) {
  return { choices: [{ delta: { content }, finish_reason: finishReason }] };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('endpoint and config helpers', () => {
  it('normalizes provider bases and full chat URLs', () => {
    expect(resolveChatEndpoint('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(resolveChatEndpoint('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(resolveChatEndpoint('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(resolveChatEndpoint('https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    );
    expect(resolveChatEndpoint('https://open.bigmodel.cn/api/paas/v4')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    );
    expect(resolveChatEndpoint('https://example.com/v1/chat/completions')).toBe(
      'https://example.com/v1/chat/completions',
    );
    expect(resolveChatEndpoint('127.0.0.1:11434/v1')).toBe(
      'http://127.0.0.1:11434/v1/chat/completions',
    );
  });

  it('requires an API key for every endpoint (only DeepSeek / OpenAI are supported)', () => {
    expect(
      isLLMConfigured({ apiBase: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'local-model' }),
    ).toBe(false);
    expect(
      isLLMConfigured({ apiBase: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' }),
    ).toBe(false);
    expect(
      validateLLMConfig({ apiBase: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' })
        ?.code,
    ).toBe('config-key-missing');
    expect(
      validateLLMConfig({ apiBase: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: '' })?.code,
    ).toBe('config-model-missing');
    expect(
      validateLLMConfig({ apiBase: '', apiKey: 'sk-x', model: 'm' })?.code,
    ).toBe('config-llm-missing');
  });
});

describe('readSSEStream', () => {
  it('decodes SSE split at arbitrary byte boundaries, including multibyte characters', async () => {
    const source = sseText([
      { choices: [{ delta: { content: '夜色' } }] },
      { choices: [{ delta: { content: '留声' } }] },
      { choices: [{ delta: { reasoning_content: '思考中' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]);
    const bytes = encoder.encode(source);
    const cuts = [7, 22, 47, 83, 121, 160, 204, 251, bytes.length - 9];
    const parts: Uint8Array[] = [];
    let previous = 0;
    for (const cut of cuts) {
      if (cut > previous && cut < bytes.length) {
        parts.push(bytes.slice(previous, cut));
        previous = cut;
      }
    }
    parts.push(bytes.slice(previous));
    const deltas: Array<{ content: string; reasoning: string }> = [];
    const result = await readSSEStream(byteStream(...parts), (content, reasoning) => {
      deltas.push({ content, reasoning });
    });
    expect(result.text).toBe('夜色留声');
    expect(result.finishReason).toBe('stop');
    expect(deltas.map((delta) => delta.content).join('')).toBe('夜色留声');
    expect(deltas.map((delta) => delta.reasoning).join('')).toBe('思考中');
  });

  it('handles multi-line data blocks, CRLF, comments and DONE framing', async () => {
    const source =
      ': keep-alive\r\n\r\n' +
      'data: {"choices":[{"delta":\r\n' +
      'data: {"content":"多行"}}]}\r\n\r\n' +
      'data: {"choices":[{"delta":{"content":"正常"},"finish_reason":"stop"}]}\r\n\r\n' +
      'data: [DONE]\r\n\r\n';
    const result = await readSSEStream(byteStream(encoder.encode(source)));
    expect(result.text).toBe('多行正常');
    expect(result.finishReason).toBe('stop');
  });

  it('accepts legacy choices[].text deltas and finishes without DONE', async () => {
    const source = 'data: {"choices":[{"text":"旧式"}]}\n\n';
    const result = await readSSEStream(byteStream(encoder.encode(source)));
    expect(result.text).toBe('旧式');
  });

  it('throws a friendly stream error when a provider emits an error event', async () => {
    const stream = byteStream(
      encoder.encode('data: {"error":{"message":"quota exhausted"}}\n\n'),
    );
    await expect(readSSEStream(stream)).rejects.toMatchObject({
      code: 'llm-stream-error',
      detail: 'quota exhausted',
    });
  });
});

describe('generateReportText', () => {
  it('streams a report request to the configured OpenAI-compatible endpoint', async () => {
    const calls: Array<{ url: string; init: RequestInit; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          init: init ?? {},
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return sseResponse([
          contentEvent('{"meta":'),
          contentEvent('{"title":"测试"}'),
          contentEvent('', 'stop'),
        ]);
      }),
    );
    const progress: Array<{ contentChars: number; reasoningChars: number }> = [];
    const result = await generateReportText({
      apiBase: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-secret',
      model: 'deepseek-chat',
      system: 'system rules',
      user: 'track list',
      onProgress: (value) => progress.push(value),
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(
      'Bearer sk-test-secret',
    );
    expect(calls[0].init.credentials).toBe('omit');
    expect(calls[0].init.referrerPolicy).toBe('no-referrer');
    expect(calls[0].body).toMatchObject({
      model: 'deepseek-chat',
      stream: true,
      max_tokens: DEFAULT_MAX_TOKENS,
      messages: [
        { role: 'system', content: 'system rules' },
        { role: 'user', content: 'track list' },
      ],
    });
    expect(calls[0].body.temperature).toBeUndefined();
    expect(result.text).toBe('{"meta":{"title":"测试"}');
    expect(result.finishReason).toBe('stop');
    expect(progress.at(-1)?.contentChars).toBe(result.text.length);
  });

  it('accepts a non-streaming JSON response from a compatible gateway', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
        }),
      ),
    );
    const result = await generateReportText({
      apiBase: 'https://gateway.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
      system: 's',
      user: 'u',
    });
    expect(result).toEqual({ text: '{"ok":true}', finishReason: 'stop' });
  });

  it('parses SSE content even when a gateway forgets the event-stream content type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(sseText([contentEvent('{"ok":'), contentEvent('true}', 'stop')]), {
            headers: { 'content-type': 'text/plain' },
          }),
      ),
    );
    const result = await generateReportText({
      apiBase: 'https://gateway.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
      system: 's',
      user: 'u',
    });
    expect(result.text).toBe('{"ok":true}');
  });

  it('retries once with max_completion_tokens for newer models that reject max_tokens', async () => {
    const bodies: Record<string, unknown>[] = [];
    let count = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        count += 1;
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (count === 1) {
          return jsonResponse(
            {
              error: {
                message:
                  "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
              },
            },
            400,
          );
        }
        return sseResponse([contentEvent('{"ok":true}', 'stop')]);
      }),
    );
    const result = await generateReportText({
      apiBase: 'https://api.openai.com/v1',
      apiKey: 'sk-x',
      model: 'new-model',
      system: 's',
      user: 'u',
    });
    expect(count).toBe(2);
    expect(bodies[0]).toHaveProperty('max_tokens', DEFAULT_MAX_TOKENS);
    expect(bodies[1]).not.toHaveProperty('max_tokens');
    expect(bodies[1]).toHaveProperty('max_completion_tokens', DEFAULT_MAX_TOKENS);
    expect(result.text).toBe('{"ok":true}');
  });

  it.each([
    [401, 'llm-auth'],
    [403, 'llm-forbidden'],
    [404, 'llm-not-found'],
    [429, 'llm-rate-limit'],
    [503, 'llm-upstream'],
  ])('maps HTTP %i to %s with provider details', async (status, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: { message: 'provider said no' } }, status)),
    );
    const error = await generateReportText({
      apiBase: 'https://api.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
      system: 's',
      user: 'u',
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(code);
    expect(error.detail).toContain('provider said no');
    expect(error.helpTopic).toBe('llm');
  });

  it('maps context-length 400 errors to a dedicated error code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { error: { message: 'This model has a maximum context length of 8192 tokens.' } },
          400,
        ),
      ),
    );
    await expect(
      generateReportText({
        apiBase: 'https://api.example.com/v1',
        apiKey: 'sk-x',
        model: 'm',
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm-context' });
  });

  it('maps a fetch TypeError to a network/CORS hint', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const error = await generateReportText({
      apiBase: 'https://api.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
      system: 's',
      user: 'u',
    }).catch((caught) => caught);
    expect(error.code).toBe('llm-network');
    expect(error.hint).toContain('跨域');
  });

  it('rejects a truncated report with an explicit error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse([contentEvent('{"partial":', 'length')])),
    );
    await expect(
      generateReportText({
        apiBase: 'https://api.example.com/v1',
        apiKey: 'sk-x',
        model: 'm',
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm-truncated' });
  });

  it('rejects an empty completion', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([contentEvent('', 'stop')])));
    await expect(
      generateReportText({
        apiBase: 'https://api.example.com/v1',
        apiKey: 'sk-x',
        model: 'm',
        system: 's',
        user: 'u',
      }),
    ).rejects.toMatchObject({ code: 'llm-empty' });
  });

  it('stops waiting after the idle timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }),
      ),
    );
    await expect(
      generateReportText({
        apiBase: 'https://api.example.com/v1',
        apiKey: 'sk-x',
        model: 'm',
        system: 's',
        user: 'u',
        idleTimeoutMs: 25,
        totalTimeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: 'llm-timeout' });
  });

  it('turns external cancellation into RequestCancelledError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }),
      ),
    );
    const controller = new AbortController();
    const pending = generateReportText({
      apiBase: 'https://api.example.com/v1',
      apiKey: 'sk-x',
      model: 'm',
      system: 's',
      user: 'u',
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(RequestCancelledError);
  });
});

describe('testLLMConnection', () => {
  it('sends a minimal non-streaming request and reports the reply', async () => {
    let captured: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        captured = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] });
      }),
    );
    const result = await testLLMConnection({
      apiBase: 'https://api.deepseek.com/v1',
      apiKey: 'sk-x',
      model: 'deepseek-chat',
    });
    expect(captured).toMatchObject({ model: 'deepseek-chat', stream: false, max_tokens: 16 });
    expect(result.reply).toBe('OK');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('surfaces mapped provider errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: { message: 'invalid key' } }, 401)),
    );
    await expect(
      testLLMConnection({ apiBase: 'https://api.example.com/v1', apiKey: 'bad', model: 'm' }),
    ).rejects.toMatchObject({ code: 'llm-auth', detail: '服务端说明：invalid key' });
  });
});
