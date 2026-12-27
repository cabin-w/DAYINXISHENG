import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_TEST_PLAYLIST_URL,
  METING_ENDPOINTS,
  NETEASE_PUBLIC_APIS,
  extractNeteaseRef,
  fetchBuiltinPlaylist,
  normalizeMetingTracks,
} from './builtinParser';
import { AppError, RequestCancelledError } from './errors';

const META_ENDPOINT = 'https://api.microlink.io/';
const BASE = NETEASE_PUBLIC_APIS[0];
const BASE_2 = NETEASE_PUBLIC_APIS[1];
const metingUrl = (index: 0 | 1, id: string) => METING_ENDPOINTS[index].replace('{id}', id);

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function metingArchive() {
  return [
    { name: '夏夜晚风', artist: '伍佰 & China Blue', url: 'https://api.injahow.cn/meting/?server=netease&type=url&id=101' },
    { name: '倾城', artist: '许美静', url: 'https://api.injahow.cn/meting/?server=netease&type=url&id=102' },
    { name: '夜太黑', artist: '林忆莲', url: 'https://api.injahow.cn/meting/?server=netease&type=url&id=103' },
  ];
}

interface RawSong {
  id: number;
  name: string;
  ar: Array<{ name: string }>;
}

function rawSongs(count: number, prefix = '曲目'): RawSong[] {
  return Array.from({ length: count }, (_, index) => ({
    id: 100000 + index,
    name: `${prefix} ${index + 1}`,
    ar: [{ name: `歌手 ${index + 1}` }],
  }));
}

function detailPayload(name: string, ids: number[], trackCount = ids.length) {
  return {
    code: 200,
    playlist: {
      name,
      trackCount,
      trackIds: ids.map((id) => ({ id })),
      tracks: [],
    },
  };
}

/**
 * A fake public NeteaseCloudMusicApi mirror. The first base answers detail and
 * paginated /playlist/track/all exactly like the real mirrors did in live tests.
 */
function publicApiFetch(options: {
  name?: string;
  songs: RawSong[];
  trackCount?: number;
  trackIds?: number[];
  allSongs?: RawSong[];
  bases?: string[];
  onCall?: (url: string) => void;
}): typeof fetch {
  const ids = options.trackIds ?? options.songs.map((song) => song.id);
  const allSongs = options.allSongs ?? options.songs;
  const count = options.trackCount ?? ids.length;
  const bases = options.bases ?? [BASE];
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    options.onCall?.(url);
    const matchedBase = bases.find((base) => url.startsWith(`${base}/`));
    if (!matchedBase) return jsonResponse({ code: 404, message: 'no such mock route' }, 404);
    const parsed = new URL(url);
    if (parsed.pathname === '/playlist/detail') {
      return jsonResponse(detailPayload(options.name ?? '夜色留声', ids, count));
    }
    if (parsed.pathname === '/playlist/track/all') {
      const offset = Number(parsed.searchParams.get('offset') ?? 0);
      const limit = Number(parsed.searchParams.get('limit') ?? 1000);
      return jsonResponse({ code: 200, songs: allSongs.slice(offset, offset + limit) });
    }
    return jsonResponse({ code: 404, message: 'unknown path' }, 404);
  }) as unknown as typeof fetch;
}

describe('extractNeteaseRef', () => {
  it('reads a playlist id from a share message and from hash routes', () => {
    expect(extractNeteaseRef('分享歌单: 夜色留声 https://music.163.com/playlist?id=8725919816 (@网易云音乐)')).toEqual({
      kind: 'direct',
      id: '8725919816',
      url: 'https://music.163.com/playlist?id=8725919816',
    });
    expect(extractNeteaseRef('https://music.163.com/#/playlist?id=19723756')).toMatchObject({
      kind: 'direct',
      id: '19723756',
    });
    expect(extractNeteaseRef('https://music.163.com/playlist/19723756?from=share')).toMatchObject({
      kind: 'direct',
      id: '19723756',
    });
  });

  it('accepts the mobile share link, including query parameters and punctuation', () => {
    expect(
      extractNeteaseRef('https://y.music.163.com/m/playlist?app_version=8.10.81&id=8725919816&userid=341246998。'),
    ).toEqual({
      kind: 'direct',
      id: '8725919816',
      url: 'https://music.163.com/playlist?id=8725919816',
    });
    expect(extractNeteaseRef('（https://music.163.com/playlist?id=123456）')).toMatchObject({
      kind: 'direct',
      id: '123456',
    });
  });

  it('recognises 163cn.tv short links without trying to guess the id', () => {
    expect(extractNeteaseRef('分享歌单: 2023.9.11 https://163cn.tv/zoIxm3 (@网易云音乐)')).toEqual({
      kind: 'short',
      url: 'https://163cn.tv/zoIxm3',
    });
    expect(extractNeteaseRef('http://163cn.tv/zoIxm3')).toEqual({
      kind: 'short',
      url: 'https://163cn.tv/zoIxm3',
    });
  });

  it('rejects single tracks, missing ids, bare ids and unrelated links', () => {
    for (const input of [
      'https://music.163.com/song?id=123456',
      'https://music.163.com/album?id=123456',
      'https://music.163.com/playlist',
      '40725013',
      'https://example.com/playlist?id=123',
      '',
    ]) {
      expect(extractNeteaseRef(input).kind, input).toBe('invalid');
    }
  });

  it('reports other music platforms as unsupported instead of misreading their ids', () => {
    expect(extractNeteaseRef('https://y.qq.com/n/ryqq/playlist/9280950805')).toMatchObject({
      kind: 'unsupported',
      provider: 'QQ 音乐',
    });
    expect(extractNeteaseRef('https://www.kugou.com/yy/special/single/12345.html')).toMatchObject({
      kind: 'unsupported',
      provider: '酷狗音乐',
    });
    expect(extractNeteaseRef('https://www.bilibili.com/video/BV1xx')).toMatchObject({ kind: 'invalid' });
  });
});

describe('normalizeMetingTracks', () => {
  it('normalises both Meting response dialects and keeps source order', () => {
    const tracks = normalizeMetingTracks([
      { name: '夏夜晚风', artist: '伍佰 & China Blue', url: 'https://api.injahow.cn/meting/?type=url&id=101' },
      { title: '倾城', author: '许美静 / 黄伟文', url: 'https://api.i-meto.com/meting/api?type=url&id=102&auth=x' },
      { title: '没有歌手', author: '', lrc: 'https://api.injahow.cn/meting/?type=lrc&id=103' },
    ]);
    expect(tracks).toEqual([
      { id: '101', title: '夏夜晚风', artists: ['伍佰 & China Blue'] },
      { id: '102', title: '倾城', artists: ['许美静', '黄伟文'] },
      { id: '103', title: '没有歌手', artists: [] },
    ]);
  });

  it('skips empty rows and duplicate ids, and falls back to stable synthetic ids', () => {
    const tracks = normalizeMetingTracks([
      { name: '', artist: '空标题', url: 'https://x/?id=1' },
      { name: 'A', artist: '甲', url: 'https://x/?id=11' },
      { name: 'A again', artist: '甲', url: 'https://x/?id=11' },
      { name: 'B', artist: '乙', url: '' },
      { name: 'B', artist: '乙', url: '' },
      { name: 'C', artist: '丙', url: 'https://x/?id=12' },
    ]);
    expect(tracks.map((track) => track.title)).toEqual(['A', 'B', 'C']);
    expect(tracks[0].id).toBe('11');
    expect(tracks[1].id).toMatch(/^meting-/);
  });
});

describe('fetchBuiltinPlaylist — full public API path', () => {
  it('reads detail + track/all from a public mirror, verifies completeness and needs no Microlink', async () => {
    const songs = rawSongs(5);
    const calls: string[] = [];
    const fetchImpl = publicApiFetch({ songs, name: '夜色留声', onCall: (url) => calls.push(url) });

    const result = await fetchBuiltinPlaylist({
      shareInput: '分享歌单: 夜色留声 https://music.163.com/playlist?id=123456',
      fetchImpl,
      now: () => new Date('2026-12-27T08:00:00.000Z'),
    });

    expect(result).toMatchObject({
      name: '夜色留声',
      source: 'netease',
      complete: true,
      warnings: [],
      songsCount: 5,
      totalCount: 5,
      engine: 'builtin-netease',
      fetchedAt: '2026-12-27T08:00:00.000Z',
    });
    expect(result.tracks.map((track) => track.title)).toEqual(['曲目 1', '曲目 2', '曲目 3', '曲目 4', '曲目 5']);
    expect(result.tracks[0].artists).toEqual(['歌手 1']);
    expect(calls.filter((url) => url.includes('/playlist/detail'))).toHaveLength(1);
    expect(calls.filter((url) => url.includes('/playlist/track/all'))).toHaveLength(1);
    expect(calls.some((url) => url.startsWith(META_ENDPOINT))).toBe(false);
    expect(calls.some((url) => url.includes('/api/v1/songlists'))).toBe(false);
  });

  it('paginates 1000-song pages and returns a complete 2018-song playlist in source order', async () => {
    const songs = rawSongs(2018);
    const calls: string[] = [];
    const fetchImpl = publicApiFetch({ songs, name: '大歌单', onCall: (url) => calls.push(url) });

    const result = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=2605912264',
      fetchImpl,
    });

    expect(result.complete).toBe(true);
    expect(result.tracks).toHaveLength(2018);
    expect(result.songsCount).toBe(2018);
    expect(result.totalCount).toBe(2018);
    expect(result.tracks[0].title).toBe('曲目 1');
    expect(result.tracks[1000].title).toBe('曲目 1001');
    expect(result.tracks.at(-1)?.title).toBe('曲目 2018');
    expect(new Set(result.tracks.map((track) => track.id)).size).toBe(2018);
    const pageCalls = calls.filter((url) => url.includes('/playlist/track/all'));
    expect(pageCalls).toHaveLength(3);
    expect(pageCalls.some((url) => url.includes('offset=0'))).toBe(true);
    expect(pageCalls.some((url) => url.includes('offset=1000'))).toBe(true);
    expect(pageCalls.some((url) => url.includes('offset=2000'))).toBe(true);
  });

  it('reports a partial result when the platform returns fewer tracks than it advertises', async () => {
    const songs = rawSongs(5).filter((song) => song.id !== 100002);
    const fetchImpl = publicApiFetch({
      songs: rawSongs(5),
      allSongs: songs,
      trackCount: 5,
      trackIds: [100000, 100001, 100002, 100003, 100004],
    });
    const result = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=123456',
      fetchImpl,
    });
    expect(result.complete).toBe(false);
    expect(result.tracks).toHaveLength(4);
    expect(result.totalCount).toBe(5);
    expect(result.warnings[0]).toContain('标注 5 首，实际取回 4 首');
    expect(result.warnings[0]).toContain('1 首');
  });

  it('falls through to the next public mirror when the first is down', async () => {
    const songs = rawSongs(3);
    const calls: string[] = [];
    const inner = publicApiFetch({ songs, bases: [BASE_2], onCall: (url) => calls.push(url) });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(`${BASE}/`)) return jsonResponse({ message: 'down' }, 503);
      return (inner as unknown as (value: RequestInfo | URL) => Promise<Response>)(input);
    }) as unknown as typeof fetch;

    const result = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=123456',
      fetchImpl,
    });
    expect(result.complete).toBe(true);
    expect(result.tracks).toHaveLength(3);
    expect(calls.some((url) => url.startsWith(BASE_2))).toBe(true);
    expect(calls.some((url) => url.startsWith(META_ENDPOINT))).toBe(false);
  });

  it('unwraps a 163cn short link through Microlink, then uses the full public API path', async () => {
    const songs = rawSongs(4);
    const calls: string[] = [];
    const inner = publicApiFetch({ songs, name: '2023.9.11', onCall: (url) => calls.push(url) });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(META_ENDPOINT)) {
        expect(url).toContain(encodeURIComponent('https://163cn.tv/zoIxm3'));
        return jsonResponse({
          status: 'success',
          data: {
            url: 'https://music.163.com/playlist?id=8725919816',
            title: '2023.9.11',
            description: '消失的幻想家创建的歌单《2023.9.11》。',
          },
        });
      }
      return (inner as unknown as (value: RequestInfo | URL) => Promise<Response>)(input);
    }) as unknown as typeof fetch;

    const result = await fetchBuiltinPlaylist({
      shareInput: '分享歌单: 2023.9.11 https://163cn.tv/zoIxm3 (@网易云音乐)',
      fetchImpl,
    });
    expect(result.name).toBe('2023.9.11');
    expect(result.tracks).toHaveLength(4);
    expect(result.complete).toBe(true);
    expect(calls[0]).toContain('api.microlink.io');
    expect(calls.some((url) => url.includes('id=8725919816'))).toBe(true);
  });
});

describe('fetchBuiltinPlaylist — fallback and failures', () => {
  it('falls back to Meting for small playlists when every full-API mirror fails, and marks it unverified', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(META_ENDPOINT)) {
        return jsonResponse({ status: 'success', data: { url: 'https://music.163.com/playlist?id=123456', title: '夜色留声' } });
      }
      if (url === metingUrl(0, '123456')) return jsonResponse(metingArchive());
      if (url.startsWith('https://')) return jsonResponse({ code: 500, message: 'down' }, 503);
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const result = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=123456',
      fetchImpl,
    });
    expect(result.complete).toBe(false);
    expect(result.tracks).toHaveLength(3);
    expect(result.name).toBe('夜色留声');
    expect(result.warnings[0]).toContain('回退到 Meting');
    expect(result.warnings[0]).toContain('无法核对平台总数');
    expect(calls.some((url) => url.startsWith(BASE))).toBe(true);
    expect(calls.some((url) => url === metingUrl(0, '123456'))).toBe(true);
  });

  it('refuses to present a 1000-song Meting cap as a complete big playlist', async () => {
    const archived = Array.from({ length: 1000 }, (_, index) => ({
      name: `曲目 ${index + 1}`,
      artist: '歌手',
      url: `https://api.injahow.cn/meting/?server=netease&type=url&id=${200000 + index}`,
    }));
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(META_ENDPOINT)) return jsonResponse({ status: 'error' }, 200);
      if (url === metingUrl(0, '123456')) return jsonResponse(archived);
      return jsonResponse({ code: 500, message: 'down' }, 503);
    }) as unknown as typeof fetch;

    const error = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=123456',
      fetchImpl,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('builtin-full-unavailable');
    expect((error as AppError).title).toContain('大歌单');
    expect((error as AppError).hint).toContain('GoMusic');
    expect((error as AppError).retryable).toBe(true);
  });

  it('explains a short-link expansion failure and offers real fallbacks', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ status: 'error' }, 200)) as unknown as typeof fetch;
    const error = await fetchBuiltinPlaylist({
      shareInput: 'https://163cn.tv/zoIxm3',
      fetchImpl,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('builtin-shortlink-failed');
    expect((error as AppError).retryable).toBe(true);
    expect((error as AppError).hint).toContain('music.163.com/playlist');
    expect((error as AppError).hint).toContain('GoMusic');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports both full-API and Meting failures with technical details and an actionable hint', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith(META_ENDPOINT)) return jsonResponse({ status: 'error' });
      return jsonResponse({ error: 'temporary outage', message: 'temporary outage' }, 503);
    }) as unknown as typeof fetch;
    const error = await fetchBuiltinPlaylist({
      shareInput: 'https://music.163.com/playlist?id=123456',
      fetchImpl,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('builtin-netease-failed');
    expect((error as AppError).retryable).toBe(true);
    expect((error as AppError).helpTopic).toBe('parser');
    expect((error as AppError).hint).toContain('GoMusic');
    expect((error as AppError).technical).toContain('zm.wwoyun.cn');
    expect((error as AppError).technical).toContain('api.injahow.cn');
  });

  it('blocks other platforms before doing any network work', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({})) as unknown as typeof fetch;
    const error = await fetchBuiltinPlaylist({
      shareInput: 'https://y.qq.com/n/ryqq/playlist/9280950805',
      fetchImpl,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('builtin-unsupported-provider');
    expect((error as AppError).retryable).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('honours an external cancellation signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => jsonResponse({})) as unknown as typeof fetch;
    await expect(
      fetchBuiltinPlaylist({
        shareInput: BUILTIN_TEST_PLAYLIST_URL,
        fetchImpl,
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(RequestCancelledError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
