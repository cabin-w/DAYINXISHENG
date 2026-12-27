import type { ParsedPlaylist, PlaylistTrack } from '../types/playlist';
import { AppError, RequestCancelledError, truncateTechnical } from './errors';
import { hostOf, normalizeWhitespace } from './format';

/**
 * In-browser NetEase playlist parsing.
 *
 * NetEase's playlist endpoints send no CORS headers, so a static GitHub Pages
 * app cannot read them directly. This adapter follows the same public strategy
 * as CloudMusicFree and PlaylistBoard:
 *   1. CORS-enabled public NeteaseCloudMusicApi mirrors return the playlist
 *      detail (name + the authoritative trackIds + trackCount), then
 *      /playlist/track/all is paginated in 1000-song pages until every
 *      trackId is present. A 10,000-song playlist is ~11 page requests.
 *   2. If those mirrors are down, Meting (capped at 1000 songs) is a salvage
 *      fallback for small playlists only. Reaching 1000 from Meting is treated
 *      as "possibly truncated" and refused rather than silently reported.
 *   3. Microlink is used only to expand 163cn.tv short links (and, when the
 *      full path failed, to read a title). Direct links never need Microlink.
 *
 * Completeness is verified against NetEase's trackCount/trackIds, so a big
 * playlist can honestly say "N / N 首，已确认完整".
 */

export type BuiltinEngine = 'builtin-netease';

export const BUILTIN_PARSER_LABEL = '内置网易云解析';
export const BUILTIN_TEST_PLAYLIST_URL = 'https://music.163.com/playlist?id=19723756';
export const MICROLINK_ENDPOINT = 'https://api.microlink.io/';
export const METING_ENDPOINTS = [
  'https://api.injahow.cn/meting/?server=netease&type=playlist&id={id}',
  'https://api.i-meto.com/meting/api?server=netease&type=playlist&id={id}',
] as const;

/**
 * Public NeteaseCloudMusicApi-compatible mirrors (credited to CloudMusicFree's
 * public fallback list). Two were verified to serve full paginated playlists
 * from a browser (including 11000 tracks); the rest are best-effort fallbacks
 * for other networks. None is an official NetEase endpoint.
 */
export const NETEASE_PUBLIC_APIS = [
  'https://zm.wwoyun.cn',
  'https://neteaseapi.0721play.icu',
  'https://music-api.heheda.top',
  'https://ncm.zhenxin.me',
  'https://ncme.zhenxin.me',
  'https://zm.i9mr.com',
  'https://music.mcseekeri.com',
  'https://netease-api.cyan9527.com',
  'https://music.ghser.com',
  'https://ncm.landdy.cn',
  'https://netease-cloud-music-api-five-roan-88.vercel.app',
] as const;

const META_TIMEOUT_MS = 9_000;
const METING_TIMEOUT_MS = 18_000;
const PUBLIC_API_TIMEOUT_MS = 20_000;
const TRACK_PAGE_SIZE = 1000;
const TRACK_PAGE_CONCURRENCY = 3;

const NETEASE_HOSTS = new Set(['music.163.com', 'y.music.163.com', 'm.music.163.com']);
const SHORT_HOSTS = new Set(['163cn.tv', '163cn.com', 'www.163cn.tv', 'www.163cn.com']);

const OTHER_PROVIDERS: Record<string, string> = {
  'y.qq.com': 'QQ 音乐',
  'i.y.qq.com': 'QQ 音乐',
  'c.y.qq.com': 'QQ 音乐',
  'c6.y.qq.com': 'QQ 音乐',
  'u.y.qq.com': 'QQ 音乐',
  'qishui.douyin.com': '汽水音乐',
  'music.douyin.com': '汽水音乐',
  'kugou.com': '酷狗音乐',
  'www.kugou.com': '酷狗音乐',
  'm.kugou.com': '酷狗音乐',
  'kuwo.cn': '酷我音乐',
  'www.kuwo.cn': '酷我音乐',
  'm.kuwo.cn': '酷我音乐',
  'music.migu.cn': '咪咕音乐',
  'music.91q.com': '千千音乐',
  'h5app.kuwo.cn': '波点音乐',
};

export type NeteaseRef =
  | { kind: 'direct'; id: string; url: string }
  | { kind: 'short'; url: string }
  | { kind: 'unsupported'; provider: string; url?: string; reason?: string }
  | { kind: 'invalid'; reason: string };

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function canonicalHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

/** Pull the first usable URL out of a share link or a whole share message. */
function extractCandidateUrl(raw: string): URL | null {
  const matches = raw.match(/https?:\/\/[^\s<>"'`\u3000\u200b（【《「『“‘，。；！、：？）】》」』”’〉]+/gi) ?? [];
  for (const found of matches) {
    const candidate = found.replace(/[)\],.;!?，。；！？、：）】》」』”’〉]+$/u, '');
    try {
      const url = new URL(candidate);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      return url;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function pathAndQuery(url: URL): { path: string; params: URLSearchParams } {
  let path = url.pathname;
  let params = new URLSearchParams(url.search);
  const rawHash = url.hash.replace(/^#/, '');
  if (rawHash) {
    const hash = rawHash.startsWith('/') ? rawHash : `/${rawHash}`;
    const at = hash.indexOf('?');
    path = at >= 0 ? hash.slice(0, at) : hash;
    if (at >= 0) params = new URLSearchParams(hash.slice(at + 1));
  }
  return { path, params };
}

/**
 * Classify a NetEase link or share message without any network access.
 * Only playlist-shaped NetEase links are accepted; track, album and artist
 * links are rejected with a targeted explanation.
 */
export function extractNeteaseRef(rawInput: string): NeteaseRef {
  const raw = rawInput.trim();
  if (!raw) return { kind: 'invalid', reason: '还没有粘贴歌单链接。' };
  const url = extractCandidateUrl(raw);
  if (!url) {
    return {
      kind: 'invalid',
      reason: '没有找到链接。请粘贴网易云音乐歌单的分享链接或整段分享文案。',
    };
  }
  const host = canonicalHost(url.hostname);
  if (SHORT_HOSTS.has(host) || SHORT_HOSTS.has(url.hostname.toLowerCase())) {
    if (!url.pathname || url.pathname === '/') {
      return { kind: 'invalid', reason: '这条网易云短链接缺少歌单地址，请重新复制分享链接。' };
    }
    url.protocol = 'https:';
    url.hash = '';
    return { kind: 'short', url: url.toString() };
  }

  if (NETEASE_HOSTS.has(host)) {
    const { path, params } = pathAndQuery(url);
    const pathMatch = path.match(/\/playlist\/(\d+)\/?$/i);
    const pathId = pathMatch?.[1] ?? '';
    const playlistish = /\/playlist(?:\/|$)/i.test(path) || /\/toplist(?:\/|$)/i.test(path);
    const queryId = params.get('id') ?? '';
    const id = /^[1-9]\d{0,19}$/.test(pathId)
      ? pathId
      : playlistish && /^[1-9]\d{0,19}$/.test(queryId)
        ? queryId
        : '';

    if (!id) {
      const isSingleOrAlbum = /\/(song|album|artist|playlist\/\d+\/album)/i.test(path);
      return {
        kind: 'invalid',
        reason: isSingleOrAlbum
          ? '这是单曲或专辑链接。请粘贴公开歌单链接（域名后带 playlist?id=…）。'
          : '没有识别到歌单 id。请粘贴形如 https://music.163.com/playlist?id=… 的公开歌单链接。',
      };
    }
    return {
      kind: 'direct',
      id,
      url: `https://music.163.com/playlist?id=${id}`,
    };
  }

  const otherProvider = Object.entries(OTHER_PROVIDERS).find(([knownHost]) => {
    return host === canonicalHost(knownHost);
  })?.[1];
  if (otherProvider) {
    return { kind: 'unsupported', provider: otherProvider, url: url.toString() };
  }

  return {
    kind: 'invalid',
    reason: '这看起来不是网易云音乐歌单链接。内置解析目前只支持网易云音乐。',
  };
}

function splitArtists(value: string): string[] {
  return value
    .split(/\s*(?:\/|、|,|，)\s*/)
    .map((item) => normalizeWhitespace(item))
    .filter(Boolean)
    .slice(0, 12);
}

function idFromMetingItem(item: UnknownRecord, index: number): string {
  for (const field of ['url', 'lrc', 'pic']) {
    const candidate = asString(item[field]);
    if (!candidate) continue;
    try {
      const id = new URL(candidate).searchParams.get('id');
      if (id && /^[1-9]\d{0,19}$/.test(id)) return id;
    } catch {
      // ignore a malformed media URL; the track can still be used by title
    }
  }
  return `meting-${index + 1}`;
}

/** Normalise the two Meting response dialects (name/artist and title/author). */
export function normalizeMetingTracks(items: unknown[]): PlaylistTrack[] {
  const tracks: PlaylistTrack[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const item = asRecord(items[index]);
    if (!item) continue;
    const title = normalizeWhitespace(asString(item.name ?? item.title));
    if (!title) continue;
    const artists = splitArtists(asString(item.artist ?? item.author));
    const id = idFromMetingItem(item, index);
    const key = id.startsWith('meting-') ? `${title.toLowerCase()}|${artists.join('/').toLowerCase()}` : id;
    if (seen.has(key)) continue;
    seen.add(key);
    tracks.push({ id, title: title.slice(0, 180), artists });
  }
  return tracks;
}

interface PageMetadata {
  url: string;
  title: string;
  author: string;
  description: string;
}

interface RequestContext {
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  /** Index of the last public API mirror that answered successfully. */
  apiIndex?: number;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ctx: RequestContext,
  timeoutMs: number,
): Promise<Response> {
  if (ctx.signal?.aborted) throw new RequestCancelledError();
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  ctx.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await ctx.fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (ctx.signal?.aborted) throw new RequestCancelledError();
    if (timedOut) throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    throw error;
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchPageMetadata(url: string, ctx: RequestContext): Promise<PageMetadata | null> {
  const endpoint = `${MICROLINK_ENDPOINT}?url=${encodeURIComponent(url)}`;
  try {
    const response = await fetchWithTimeout(
      endpoint,
      {
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      },
      ctx,
      META_TIMEOUT_MS,
    );
    if (!response.ok) return null;
    const payload = asRecord(await response.json());
    if (!payload || payload.status !== 'success') return null;
    const data = asRecord(payload.data);
    if (!data) return null;
    return {
      url: asString(data.url),
      title: asString(data.title),
      author: asString(data.author),
      description: asString(data.description),
    };
  } catch (error) {
    if (error instanceof RequestCancelledError) throw error;
    return null;
  }
}

function cleanPlaylistTitle(meta: PageMetadata | null): string {
  if (!meta) return '';
  let title = normalizeWhitespace(meta.title);
  title = title.replace(/\s*[-–—|]\s*网易云音乐.*$/u, '').trim();
  if (!title) {
    const fromDescription = normalizeWhitespace(meta.description).match(/《([^》]{1,90})》/u)?.[1] ?? '';
    title = fromDescription.trim();
  }
  return title.slice(0, 120);
}

function shortLinkError(detail: string): AppError {
  return new AppError({
    code: 'builtin-shortlink-failed',
    title: '没能展开这条网易云短链接',
    detail:
      detail ||
      '内置解析需要先通过公开页面服务把 163cn.tv 短链接展开成带歌单 id 的完整链接，但这一步没有成功。',
    hint: '在浏览器里打开这条短链接，复制地址栏里的 music.163.com/playlist?id=… 完整链接再粘贴；或把这条短链接交给 GoMusic，下载歌单 TXT 后回来上传。',
    stage: 'parse',
    retryable: true,
    helpTopic: 'parser',
  });
}

async function fetchMetingTracks(
  id: string,
  ctx: RequestContext,
): Promise<{ tracks: PlaylistTrack[]; mirror: string }> {
  const failures: string[] = [];
  for (const template of METING_ENDPOINTS) {
    const endpoint = template.replace('{id}', encodeURIComponent(id));
    const mirror = hostOf(endpoint);
    try {
      const response = await fetchWithTimeout(
        endpoint,
        {
          headers: { Accept: 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        },
        ctx,
        METING_TIMEOUT_MS,
      );
      if (!response.ok) {
        failures.push(`${mirror} HTTP ${response.status}`);
        continue;
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        failures.push(`${mirror} 返回了非 JSON 内容`);
        continue;
      }
      const root = asRecord(payload);
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(root?.data)
          ? (root.data as unknown[])
          : null;
      if (!items) {
        const message = asString(root?.error ?? root?.message) || '返回格式异常';
        failures.push(`${mirror} ${message}`);
        continue;
      }
      const tracks = normalizeMetingTracks(items);
      if (tracks.length === 0) {
        failures.push(`${mirror} 返回空歌单`);
        continue;
      }
      return { tracks, mirror };
    } catch (error) {
      if (error instanceof RequestCancelledError) throw error;
      failures.push(`${mirror} ${error instanceof Error ? error.message : '请求失败'}`);
    }
  }

  const privateHint = failures.some((entry) => /unknown playlist|不存在|私密|private/i.test(entry));
  throw new AppError({
    code: 'builtin-netease-failed',
    title: privateHint ? '这份网易云歌单暂时无法公开读取' : '网易云歌单暂时没能取回来',
    detail: privateHint
      ? '内置解析没有读到这份歌单，它可能不是公开歌单，或短链接已经失效。'
      : '内置解析通过公开镜像读取歌单，可能被限流、响应缓慢或暂时不可用。',
    hint: '确认歌单已设为公开后重试；也可以稍等片刻再试，或去 GoMusic 下载歌单 TXT 后回来上传。',
    stage: 'parse',
    technical: truncateTechnical(failures.join('；')),
    retryable: true,
    helpTopic: 'parser',
  });
}

class PublicApiError extends Error {
  readonly failures: string[];

  constructor(failures: string[]) {
    super(failures.join('；') || '公开网易云接口均不可用');
    this.name = 'PublicApiError';
    this.failures = failures;
  }
}

async function requestPublicJson<T>(
  path: string,
  ctx: RequestContext,
  validate: (payload: unknown) => boolean,
  timeoutMs: number,
): Promise<T> {
  const failures: string[] = [];
  const start = (ctx.apiIndex ?? 0) % NETEASE_PUBLIC_APIS.length;
  for (let attempt = 0; attempt < NETEASE_PUBLIC_APIS.length; attempt += 1) {
    const index = (start + attempt) % NETEASE_PUBLIC_APIS.length;
    const base = NETEASE_PUBLIC_APIS[index];
    try {
      const response = await fetchWithTimeout(
        `${base}${path}`,
        {
          headers: { Accept: 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        },
        ctx,
        timeoutMs,
      );
      if (!response.ok) {
        failures.push(`${hostOf(base)} HTTP ${response.status}`);
        continue;
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        failures.push(`${hostOf(base)} 返回非 JSON`);
        continue;
      }
      if (validate(payload)) {
        ctx.apiIndex = index;
        return payload as T;
      }
      const root = asRecord(payload);
      const reason = asString(root?.message ?? root?.msg) || `code ${asString(root?.code) || 'unknown'}`;
      failures.push(`${hostOf(base)} ${reason}`);
    } catch (error) {
      if (error instanceof RequestCancelledError) throw error;
      failures.push(`${hostOf(base)} ${error instanceof Error ? error.message : '请求失败'}`);
    }
  }
  throw new PublicApiError(failures);
}

interface NeteaseDetail {
  name: string;
  trackCount: number;
  trackIds: string[];
}

function extractNeteaseDetail(payload: unknown, requirePlaylist = true): NeteaseDetail | null {
  const root = asRecord(payload);
  if (!root) return null;
  const playlist = asRecord(root.playlist) ?? asRecord(asRecord(root.data)?.playlist);
  if (!playlist) return null;
  const name = normalizeWhitespace(asString(playlist.name));
  const rawIds = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
  const seen = new Set<string>();
  const trackIds: string[] = [];
  for (const item of rawIds) {
    const id = asString(asRecord(item)?.id ?? item);
    if (/^\d+$/.test(id) && !seen.has(id)) {
      seen.add(id);
      trackIds.push(id);
    }
  }
  const rawCount = Number(playlist.trackCount);
  const trackCount = Math.max(Number.isFinite(rawCount) ? Math.floor(rawCount) : 0, trackIds.length);
  if (requirePlaylist && !name && trackIds.length === 0 && trackCount === 0) return null;
  return { name, trackCount, trackIds };
}

function extractNeteaseSongs(payload: unknown): unknown[] | null {
  const root = asRecord(payload);
  if (!root) return null;
  const nested = asRecord(root.data);
  if (Array.isArray(root.songs)) return root.songs;
  if (Array.isArray(nested?.songs)) return nested.songs as unknown[];
  return null;
}

function normalizePublicTracks(rawSongs: unknown[], trackIds: string[]): PlaylistTrack[] {
  const byId = new Map<string, PlaylistTrack>();
  const seenOrder: PlaylistTrack[] = [];
  for (let index = 0; index < rawSongs.length; index += 1) {
    const song = asRecord(rawSongs[index]);
    if (!song) continue;
    const title = normalizeWhitespace(asString(song.name ?? song.title));
    if (!title) continue;
    const rawArtists = Array.isArray(song.ar)
      ? song.ar
      : Array.isArray(song.artists)
        ? song.artists
        : [];
    const artists = rawArtists
      .map((item) => normalizeWhitespace(asString(asRecord(item)?.name ?? item)))
      .filter(Boolean)
      .slice(0, 12);
    const id = asString(song.id) || `netease-${index + 1}`;
    if (byId.has(id)) continue;
    const albumRecord = asRecord(song.al);
    const rawPublish = Number(song.publishTime ?? albumRecord?.publishTime);
    const publishMs = Number.isFinite(rawPublish) && rawPublish > 0
      ? rawPublish < 1_000_000_000_000
        ? rawPublish * 1000
        : rawPublish
      : 0;
    const year = publishMs ? new Date(publishMs).getUTCFullYear() : 0;
    const album = normalizeWhitespace(asString(albumRecord?.name ?? song.album));
    const dt = Number(song.dt ?? song.duration);
    const track: PlaylistTrack = {
      id,
      title: title.slice(0, 180),
      artists,
      ...(year >= 1900 && year <= new Date().getUTCFullYear() + 1 ? { year } : {}),
      ...(album ? { album: album.slice(0, 180) } : {}),
      ...(Number.isFinite(dt) && dt > 0 ? { durationMs: dt } : {}),
    };
    byId.set(id, track);
    seenOrder.push(track);
  }
  if (trackIds.length === 0) return seenOrder;
  const ordered: PlaylistTrack[] = [];
  for (const id of trackIds) {
    const track = byId.get(id);
    if (track) ordered.push(track);
  }
  const known = new Set(trackIds);
  for (const track of seenOrder) {
    if (!known.has(track.id)) ordered.push(track);
  }
  return ordered;
}

async function fetchNeteaseFull(
  id: string,
  ctx: RequestContext,
  shareInput: string,
  fetchedAt: string,
): Promise<ParsedPlaylist> {
  const detailPayload = await requestPublicJson<unknown>(
    `/playlist/detail?id=${encodeURIComponent(id)}`,
    ctx,
    (payload) => extractNeteaseDetail(payload, true) !== null,
    PUBLIC_API_TIMEOUT_MS,
  );
  const detail = extractNeteaseDetail(detailPayload);
  if (!detail) throw new PublicApiError(['歌单详情缺少 playlist 数据']);
  const expected = Math.max(detail.trackCount, detail.trackIds.length);

  // First try the authoritative page count. /playlist/track/all caps each
  // request at 1000 songs on the public mirrors, so 10k songs need 11 pages.
  let rawSongs: unknown[] = [];
  if (expected > 0) {
    const offsets: number[] = [];
    for (let offset = 0; offset < expected; offset += TRACK_PAGE_SIZE) offsets.push(offset);
    const pages: unknown[][] = [];
    for (let cursor = 0; cursor < offsets.length; cursor += TRACK_PAGE_CONCURRENCY) {
      const chunk = offsets.slice(cursor, cursor + TRACK_PAGE_CONCURRENCY);
      const results = await Promise.all(
        chunk.map(async (offset) => {
          const limit = Math.min(TRACK_PAGE_SIZE, expected - offset);
          const pagePath = `/playlist/track/all?id=${encodeURIComponent(id)}&limit=${limit}&offset=${offset}`;
          const requestPage = () =>
            requestPublicJson<unknown>(
              pagePath,
              ctx,
              (payload) => extractNeteaseSongs(payload) !== null,
              PUBLIC_API_TIMEOUT_MS,
            );
          let payload: unknown;
          try {
            payload = await requestPage();
          } catch (error) {
            if (error instanceof RequestCancelledError) throw error;
            // One retry per page; transient mirror failures are common.
            payload = await requestPage();
          }
          return extractNeteaseSongs(payload) ?? [];
        }),
      );
      pages.push(...results);
    }
    rawSongs = pages.flat();
  } else {
    // Rare shape: detail had no count/trackIds. Walk pages until a short page.
    let offset = 0;
    for (let page = 0; page < 200; page += 1) {
      const payload = await requestPublicJson<unknown>(
        `/playlist/track/all?id=${encodeURIComponent(id)}&limit=${TRACK_PAGE_SIZE}&offset=${offset}`,
        ctx,
        (candidate) => extractNeteaseSongs(candidate) !== null,
        PUBLIC_API_TIMEOUT_MS,
      );
      const songs = extractNeteaseSongs(payload) ?? [];
      if (songs.length === 0) break;
      rawSongs.push(...songs);
      offset += songs.length;
      if (songs.length < TRACK_PAGE_SIZE) break;
    }
  }

  const tracks = normalizePublicTracks(rawSongs, detail.trackIds);
  if (tracks.length === 0) throw new PublicApiError(['公开接口没有返回可读取的曲目']);

  const total = expected > 0 ? expected : tracks.length;
  const foundIds = new Set(tracks.map((track) => track.id));
  const missingIds = detail.trackIds.filter((trackId) => !foundIds.has(trackId));
  const warnings: string[] = [];
  if (missingIds.length > 0) {
    warnings.push(
      `网易云歌单标注 ${total} 首，实际取回 ${tracks.length} 首；有 ${missingIds.length} 首可能已下架、受版权限制或未返回。`,
    );
  } else if (tracks.length !== total) {
    warnings.push(`网易云歌单标注 ${total} 首，实际取回 ${tracks.length} 首，完整性无法确认。`);
  }
  const complete = total > 0 && tracks.length === total && missingIds.length === 0;

  return {
    name: detail.name || `网易云歌单 ${id}`,
    source: 'netease',
    tracks,
    songsCount: tracks.length,
    totalCount: total,
    complete,
    warnings,
    requestedUrl: shareInput.trim(),
    fetchedAt,
    engine: 'builtin-netease',
  };
}

export interface BuiltinParseOptions {
  shareInput: string;
  signal?: AbortSignal;
  now?: () => Date;
  /** Test seam: inject a fake fetch; production uses the browser fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Parse a public NetEase playlist in the browser. Throws AppError with
 * actionable copy for unsupported links, short-link failures and mirror
 * outages; cancellation surfaces as RequestCancelledError.
 */
export async function fetchBuiltinPlaylist(options: BuiltinParseOptions): Promise<ParsedPlaylist> {
  if (options.signal?.aborted) throw new RequestCancelledError();
  const ref = extractNeteaseRef(options.shareInput);
  if (ref.kind === 'invalid') {
    throw new AppError({
      code: 'builtin-invalid-link',
      title: '没有识别到网易云歌单链接',
      detail: ref.reason,
      hint: '粘贴公开歌单的分享链接或整段分享文案即可；内置解析目前只读取网易云音乐歌单。',
      stage: 'parse',
      retryable: false,
      helpTopic: 'parser',
    });
  }
  if (ref.kind === 'unsupported') {
    throw new AppError({
      code: 'builtin-unsupported-provider',
      title: '内置解析目前只支持网易云音乐',
      detail: `你粘贴的是${ref.provider}链接。内置解析只读取网易云歌单，不伪装成后端去抓其他平台。`,
      hint: '在浏览器打开目标歌单后复制网易云歌单链接；或去 GoMusic 粘贴这条链接，下载歌单 TXT 后回来上传（支持 QQ 音乐等平台）。',
      stage: 'parse',
      retryable: false,
      helpTopic: 'parser',
    });
  }

  const ctx: RequestContext = {
    // Never call window.fetch as a method on another object: browsers throw
    // "Illegal invocation" because the native fetch requires the window this.
    fetchImpl: options.fetchImpl ?? ((input, init) => fetch(input, init)),
    signal: options.signal,
  };
  const fetchedAt = (options.now ?? (() => new Date()))().toISOString();

  let id: string;
  let metadata: PageMetadata | null = null;

  if (ref.kind === 'short') {
    metadata = await fetchPageMetadata(ref.url, ctx);
    if (!metadata) throw shortLinkError('');
    const resolved = extractNeteaseRef(metadata.url);
    if (resolved.kind !== 'direct') {
      throw shortLinkError(
        '短链接展开后的地址里没有找到网易云歌单 id，可能链接已失效，或分享的是单曲 / 专辑。',
      );
    }
    id = resolved.id;
  } else {
    id = ref.id;
  }

  // Primary path: authoritative detail + paginated /playlist/track/all.
  // This is what makes 1,000–10,000 song playlists complete in a browser.
  let publicFailure = '';
  try {
    return await fetchNeteaseFull(id, ctx, options.shareInput, fetchedAt);
  } catch (error) {
    if (error instanceof RequestCancelledError) throw error;
    publicFailure =
      error instanceof PublicApiError
        ? error.failures.join('；')
        : error instanceof Error
          ? error.message
          : String(error);
  }

  // Salvage path: Meting mirrors (hard-capped at 1000) for small playlists.
  // A failed/slow title lookup (Microlink) must not block this fallback.
  const metadataPromise =
    ref.kind === 'short' && metadata
      ? Promise.resolve(metadata)
      : fetchPageMetadata(ref.url, ctx).catch(() => null);

  let meting: { tracks: PlaylistTrack[]; mirror: string };
  try {
    meting = await fetchMetingTracks(id, ctx);
  } catch (error) {
    if (error instanceof RequestCancelledError) throw error;
    if (error instanceof AppError) {
      throw new AppError({
        code: error.code,
        title: error.title,
        detail: error.detail,
        hint: error.hint,
        stage: 'parse',
        technical: truncateTechnical(`完整接口：${publicFailure || '无'}；镜像：${error.technical ?? '无'}`),
        retryable: error.retryable,
        helpTopic: 'parser',
      });
    }
    throw error;
  }

  // Meting stops at exactly 1000. Never pass that off as a complete export:
  // ask the caller to retry the full path (or configure GoMusic).
  if (meting.tracks.length >= TRACK_PAGE_SIZE) {
    throw new AppError({
      code: 'builtin-full-unavailable',
      title: '大歌单的完整接口暂时不可用',
      detail:
        '公开网易云接口没能返回完整歌单，备用镜像最多只能取回 1000 首。为避免只取回前 1000 首就生成报告，本次已停止。',
      hint: '稍后重试，或换一个网络再试；也可以去 GoMusic 下载歌单 TXT 后回来上传。',
      stage: 'parse',
      technical: truncateTechnical(`完整接口：${publicFailure || '无'}`),
      retryable: true,
      helpTopic: 'parser',
    });
  }

  if (ref.kind === 'direct') metadata = await metadataPromise;
  const name = cleanPlaylistTitle(metadata) || `网易云歌单 ${id}`;

  return {
    name,
    source: 'netease',
    tracks: meting.tracks,
    songsCount: meting.tracks.length,
    totalCount: meting.tracks.length,
    // Meting does not expose the platform's track total, so this fallback is
    // explicitly unverified instead of claiming completeness.
    complete: false,
    warnings: [
      `公共网易云接口暂时不可用，已回退到 Meting 公开镜像：只取回 ${meting.tracks.length} 首，无法核对平台总数。`,
    ],
    requestedUrl: options.shareInput.trim(),
    fetchedAt,
    engine: 'builtin-netease',
  };
}

/** Test the built-in NetEase path with the same flow as a real playlist. */
export async function testBuiltinParserConnection(
  signal?: AbortSignal,
): Promise<{ name: string; count: number }> {
  const playlist = await fetchBuiltinPlaylist({
    shareInput: BUILTIN_TEST_PLAYLIST_URL,
    signal,
  });
  return { name: playlist.name, count: playlist.tracks.length };
}
