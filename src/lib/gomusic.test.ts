import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchPlaylist,
  normalizeGoMusicPayload,
  resolveParserEndpoint,
  validateShareInput,
  MAX_SHARE_BYTES,
} from './gomusic';
import { AppError, RequestCancelledError } from './errors';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function successPayload(overrides: Record<string, unknown> = {}, dataOverrides: Record<string, unknown> = {}) {
  return {
    code: 1,
    msg: 'success',
    data: {
      name: '测试歌单',
      source: 'netease',
      tracks: [
        { id: '101', title: '第一首', artists: ['甲', '乙'] },
        { id: '102', title: '第二首', artists: ['丙'] },
      ],
      songs: ['第一首 - 甲 / 乙', '第二首 - 丙'],
      songs_count: 2,
      total_count: 2,
      complete: true,
      warnings: [],
      ...dataOverrides,
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveParserEndpoint', () => {
  it('appends the v1 endpoint to a bare service root', () => {
    expect(resolveParserEndpoint('https://gomusic.example.com')).toBe(
      'https://gomusic.example.com/api/v1/songlists',
    );
    expect(resolveParserEndpoint('https://gomusic.example.com/')).toBe(
      'https://gomusic.example.com/api/v1/songlists',
    );
    expect(resolveParserEndpoint('https://gomusic.example.com/base/')).toBe(
      'https://gomusic.example.com/base/api/v1/songlists',
    );
    expect(resolveParserEndpoint('gomusic.example.com')).toBe(
      'https://gomusic.example.com/api/v1/songlists',
    );
  });

  it('keeps full endpoints and legacy songlist routes untouched', () => {
    expect(resolveParserEndpoint('https://gomusic.example.com/api/v1/songlists')).toBe(
      'https://gomusic.example.com/api/v1/songlists',
    );
    expect(resolveParserEndpoint('https://gomusic.example.com/api/v1/songlists/')).toBe(
      'https://gomusic.example.com/api/v1/songlists',
    );
    expect(resolveParserEndpoint('https://gomusic.example.com/songlist')).toBe(
      'https://gomusic.example.com/songlist',
    );
  });

  it('leaves query-bearing relay URLs intact', () => {
    const relay = 'https://relay.example/?target=https%3A%2F%2Fmusic.unmeta.cn%2Fapi%2Fv1%2Fsonglists';
    expect(resolveParserEndpoint(relay)).toBe(relay);
  });

  it('rejects empty and non-http(s) addresses with config errors', () => {
    expect(() => resolveParserEndpoint('  ')).toThrowError(
      expect.objectContaining({ code: 'config-parser-missing', stage: 'config' }),
    );
    expect(() => resolveParserEndpoint('ftp://example.com')).toThrowError(
      expect.objectContaining({ code: 'config-parser-invalid', stage: 'config' }),
    );
  });
});

describe('validateShareInput', () => {
  it('requires input and respects the 4096-byte GoMusic share limit', () => {
    expect(validateShareInput('  ')).toBeTruthy();
    expect(validateShareInput('https://music.163.com/playlist?id=19723756')).toBeNull();
    expect(validateShareInput('a'.repeat(MAX_SHARE_BYTES + 1))).toContain('4096');
    // 1366 Chinese characters = 4098 UTF-8 bytes.
    expect(validateShareInput('歌'.repeat(1366))).toContain('4098');
  });
});

describe('normalizeGoMusicPayload', () => {
  const fetchedAt = '2026-12-27T10:00:00.000Z';

  it('normalizes a complete current-format response', () => {
    const playlist = normalizeGoMusicPayload(
      successPayload(),
      'https://music.163.com/playlist?id=1',
      fetchedAt,
    );
    expect(playlist).toMatchObject({
      name: '测试歌单',
      source: 'netease',
      songsCount: 2,
      totalCount: 2,
      complete: true,
      warnings: [],
      requestedUrl: 'https://music.163.com/playlist?id=1',
      fetchedAt,
    });
    expect(playlist.tracks).toEqual([
      { id: '101', title: '第一首', artists: ['甲', '乙'] },
      { id: '102', title: '第二首', artists: ['丙'] },
    ]);
  });

  it('never calls an incomplete or contradictory result complete', () => {
    const partial = normalizeGoMusicPayload(
      successPayload({}, { songs_count: 2, total_count: 9, complete: false, warnings: [] }),
      'u',
      fetchedAt,
    );
    expect(partial.complete).toBe(false);
    expect(partial.totalCount).toBe(9);
    expect(partial.warnings.length).toBeGreaterThan(0);

    const contradictory = normalizeGoMusicPayload(
      successPayload({}, { songs_count: 2, total_count: 7, complete: true }),
      'u',
      fetchedAt,
    );
    expect(contradictory.complete).toBe(false);
    expect(contradictory.warnings.join('')).toContain('完整性无法确认');

    const missingFlag = normalizeGoMusicPayload(
      successPayload({}, { complete: undefined }),
      'u',
      fetchedAt,
    );
    expect(missingFlag.complete).toBe(false);
    expect(missingFlag.warnings.join('')).toContain('未提供完整性标记');

    const smallerTotal = normalizeGoMusicPayload(
      successPayload({}, { total_count: 1, complete: true }),
      'u',
      fetchedAt,
    );
    expect(smallerTotal.totalCount).toBe(2);
    expect(smallerTotal.complete).toBe(false);
    expect(smallerTotal.warnings.join('')).toContain('小于实际返回曲目数');
  });

  it('uses songs lines only as a legacy fallback when tracks are absent', () => {
    const payload = successPayload({}, { tracks: undefined, songs: ['第一首 - 甲 / 乙', '只有标题', 'A - B - C'] });
    const playlist = normalizeGoMusicPayload(payload, 'u', fetchedAt);
    expect(playlist.tracks).toEqual([
      { id: 'legacy-1', title: '第一首', artists: ['甲', '乙'] },
      { id: 'legacy-2', title: '只有标题', artists: [] },
      { id: 'legacy-3', title: 'A - B', artists: ['C'] },
    ]);
    expect(playlist.songsCount).toBe(3);
    expect(playlist.complete).toBe(false);
  });

  it('throws friendly errors for an empty playlist or a failed envelope', () => {
    expect(() =>
      normalizeGoMusicPayload(successPayload({}, { tracks: [], songs: [] }), 'u', fetchedAt),
    ).toThrowError(expect.objectContaining({ code: 'gomusic-empty', stage: 'parse' }));

    expect(() =>
      normalizeGoMusicPayload({ code: -1, msg: '歌单是私密的', data: null }, 'u', fetchedAt),
    ).toThrowError(
      expect.objectContaining({ code: 'gomusic-envelope', detail: '歌单是私密的' }),
    );

    expect(() => normalizeGoMusicPayload('not json', 'u', fetchedAt)).toThrowError(
      expect.objectContaining({ code: 'gomusic-not-json' }),
    );
  });
});

describe('fetchPlaylist', () => {
  it('POSTs only the share input and format flags to the resolved endpoint', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return jsonResponse(successPayload());
    });
    vi.stubGlobal('fetch', fetchMock);

    const playlist = await fetchPlaylist({
      parserUrl: 'https://gomusic.example.com',
      shareInput: '  https://music.163.com/playlist?id=1  ',
      now: () => new Date('2026-12-27T10:00:00.000Z'),
    });

    expect(capturedUrl).toBe('https://gomusic.example.com/api/v1/songlists');
    expect(capturedInit?.method).toBe('POST');
    expect(capturedInit?.credentials).toBe('omit');
    expect(capturedInit?.referrerPolicy).toBe('no-referrer');
    expect(JSON.parse(String(capturedInit?.body))).toEqual({
      url: 'https://music.163.com/playlist?id=1',
      detailed: true,
      format: 'song-singer',
      order: 'normal',
    });
    expect(playlist.complete).toBe(true);
  });

  it.each([
    [400, 'gomusic-invalid-link'],
    [403, 'gomusic-private'],
    [413, 'gomusic-too-large-request'],
    [415, 'gomusic-unsupported'],
    [429, 'gomusic-rate-limited'],
    [502, 'gomusic-upstream'],
    [504, 'gomusic-timeout'],
  ])('maps HTTP %i to %s', async (status, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ code: -1, msg: 'upstream said no', data: null }, status)),
    );
    await expect(
      fetchPlaylist({ parserUrl: 'https://gomusic.example.com', shareInput: 'https://music.163.com/playlist?id=1' }),
    ).rejects.toMatchObject({ code, stage: 'parse', helpTopic: 'parser' });
  });

  it('explains CORS/network failure with a parser help topic', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const error = await fetchPlaylist({
      parserUrl: 'https://gomusic.example.com',
      shareInput: 'https://music.163.com/playlist?id=1',
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe('parse-network');
    expect(error.helpTopic).toBe('parser');
    expect(error.detail).toContain('跨域');
  });

  it('aborts a stalled parser request with a timeout error', async () => {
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
      fetchPlaylist({
        parserUrl: 'https://gomusic.example.com',
        shareInput: 'https://music.163.com/playlist?id=1',
        timeoutMs: 25,
      }),
    ).rejects.toMatchObject({ code: 'parse-timeout', stage: 'parse' });
  });

  it('turns an external abort into RequestCancelledError', async () => {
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
    const pending = fetchPlaylist({
      parserUrl: 'https://gomusic.example.com',
      shareInput: 'https://music.163.com/playlist?id=1',
      signal: controller.signal,
      timeoutMs: 5000,
    });
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(RequestCancelledError);
  });

  it('rejects oversized share input before making any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      fetchPlaylist({
        parserUrl: 'https://gomusic.example.com',
        shareInput: 'a'.repeat(MAX_SHARE_BYTES + 1),
      }),
    ).rejects.toMatchObject({ code: 'share-input-invalid', retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
