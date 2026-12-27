import type { ParsedPlaylist, PlaylistTrack } from '../types/playlist';
import {
  AppError,
  RequestCancelledError,
  asAppError,
  isAppError,
  truncateTechnical,
} from './errors';
import { normalizeWhitespace } from './format';

export const DEFAULT_PARSER_URL = 'https://music.unmeta.cn';
export const MAX_SHARE_BYTES = 4096;
export const PARSER_DEFAULT_TIMEOUT_MS = 100_000;
export const PARSER_TEST_TIMEOUT_MS = 50_000;
/** A small, long-lived public playlist used only by the "test connection" action. */
export const PARSER_TEST_PLAYLIST_URL = 'https://music.163.com/playlist?id=19723756';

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

function getPageOrigin(): string {
  return typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : '你的 GitHub Pages 来源（如 https://<用户名>.github.io）';
}

/**
 * Accept either a GoMusic service root or a full endpoint. Query-bearing URLs
 * are treated as a ready-made endpoint (for user-supplied CORS relays).
 */
export function resolveParserEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError({
      code: 'config-parser-missing',
      title: '还没有填写解析地址',
      detail: '你需要先提供一份允许浏览器跨域调用的 GoMusic 地址。',
      hint: '在「连接设置」里填写 GoMusic 服务地址，或完整的 /api/v1/songlists 端点。',
      stage: 'config',
      retryable: false,
      helpTopic: 'parser',
    });
  }

  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new AppError({
      code: 'config-parser-invalid',
      title: '解析地址的格式不太对',
      detail: '这不是一个可以访问的网址。',
      hint: '请填写形如 https://gomusic.example.com 的服务地址，或以 https:// 开头的完整端点。',
      stage: 'config',
      retryable: false,
      helpTopic: 'parser',
    });
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError({
      code: 'config-parser-invalid',
      title: '解析地址需要使用 HTTP(S)',
      detail: '当前地址不是网页可请求的 HTTP(S) 服务。',
      hint: '请填写 https:// 开头的 GoMusic 服务地址。',
      stage: 'config',
      retryable: false,
      helpTopic: 'parser',
    });
  }

  url.hash = '';
  const cleanPath = url.pathname.replace(/\/+$/, '');
  if (/\/api\/v1\/songlists$/i.test(cleanPath) || /\/songlist$/i.test(cleanPath)) {
    url.pathname = cleanPath;
    return url.toString();
  }

  // A query string usually means the user already built a proxy/relay URL.
  // Do not silently rewrite it.
  if (url.search) return url.toString();

  url.pathname = cleanPath ? `${cleanPath}/api/v1/songlists` : '/api/v1/songlists';
  return url.toString();
}

export function validateShareInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '请先粘贴歌单分享链接，或整段分享文案。';
  const bytes = new TextEncoder().encode(trimmed).length;
  if (bytes > MAX_SHARE_BYTES) {
    return `分享内容有 ${bytes} 字节，太长了（上限 4096 字节）。请只保留歌单链接。`;
  }
  return null;
}

function parseArtists(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => asString(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/\s*[/、,，&]\s*/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function parseSongLines(songs: unknown[]): PlaylistTrack[] {
  const tracks: PlaylistTrack[] = [];
  for (let index = 0; index < songs.length; index += 1) {
    const line = asString(songs[index]).trim();
    if (!line) continue;
    // `tracks` (with separate fields) is the primary API. This is only a
    // compatibility fallback for older deployments returning `songs` lines.
    const delimiter = [' - ', ' – ', ' — ', '\t'].find((token) => line.lastIndexOf(token) > 0);
    let title = line;
    let artists: string[] = [];
    if (delimiter) {
      const at = line.lastIndexOf(delimiter);
      title = line.slice(0, at).trim();
      artists = parseArtists(line.slice(at + delimiter.length).trim());
    }
    if (!title) continue;
    tracks.push({ id: `legacy-${index + 1}`, title, artists });
  }
  return tracks;
}

function normalizeTracks(data: UnknownRecord): PlaylistTrack[] {
  if (Array.isArray(data.tracks)) {
    const tracks: PlaylistTrack[] = [];
    for (let index = 0; index < data.tracks.length; index += 1) {
      const item = asRecord(data.tracks[index]);
      if (!item) continue;
      const title = normalizeWhitespace(asString(item.title ?? item.name));
      if (!title) continue;
      const artists = parseArtists(item.artists ?? item.artist);
      const id = asString(item.id ?? item.songmid ?? item.mid) || `track-${index + 1}`;
      tracks.push({ id, title: title.slice(0, 180), artists: artists.slice(0, 12) });
    }
    if (tracks.length > 0) return tracks;
  }

  if (Array.isArray(data.songs)) {
    return parseSongLines(data.songs);
  }
  return [];
}

function extractEnvelopeMessage(payload: unknown): string {
  const root = asRecord(payload);
  if (!root) return '';
  const direct = asString(root.msg ?? root.message ?? root.error);
  if (direct) return direct;
  const error = asRecord(root.error);
  return error ? asString(error.message ?? error.msg) : '';
}

function hasSuccessShape(payload: unknown): boolean {
  const root = asRecord(payload);
  if (!root) return false;
  if ('data' in root) {
    const code = root.code;
    if (code === undefined || code === null) return true;
    if (typeof code === 'number') return code === 1 || code === 200;
    if (typeof code === 'string') return code === '1' || code === '200' || code.toLowerCase() === 'success';
    return false;
  }
  return false;
}

function gomusicHttpError(status: number, serverMessage: string, raw: string): AppError {
  const suffix = serverMessage && !/^success$/i.test(serverMessage) ? `服务端说明：${serverMessage}` : '';
  const base = {
    stage: 'parse' as const,
    technical: truncateTechnical(raw),
    helpTopic: 'parser' as const,
  };

  if (status === 400) {
    return new AppError({
      ...base,
      code: 'gomusic-invalid-link',
      title: '这个链接没能被解析',
      detail: suffix || 'GoMusic 没有接受这个链接，可能是分享文案不完整，或链接来自不支持的平台。',
      hint: '请粘贴完整的公开歌单分享链接 / 分享文案；支持网易云、QQ 音乐、汽水、酷狗、酷我、咪咕、千千和波点，也可直接填酷狗码。',
    });
  }
  if (status === 403) {
    return new AppError({
      ...base,
      code: 'gomusic-private',
      title: '这份歌单暂时无法公开访问',
      detail: suffix || 'GoMusic 拒绝读取这份歌单，它可能是私密歌单，或平台要求登录。',
      hint: '请确认歌单已设为公开；仍不行的话，换一份公开歌单试试。',
      retryable: false,
    });
  }
  if (status === 413) {
    return new AppError({
      ...base,
      code: 'gomusic-too-large-request',
      title: '分享内容有点长',
      detail: suffix || '请求超过了 GoMusic 的 4096 字节分享输入上限。',
      hint: '只保留歌单链接（不要带整段长文案）再试一次。',
      retryable: false,
    });
  }
  if (status === 415) {
    return new AppError({
      ...base,
      code: 'gomusic-unsupported',
      title: '解析服务没有接受这次请求',
      detail: suffix || '接口返回了 415，可能解析地址指向的并不是 GoMusic 的新版接口。',
      hint: '确认解析地址是 GoMusic 服务；通常填服务根地址即可，应用会自动拼接 /api/v1/songlists。',
      retryable: false,
    });
  }
  if (status === 429) {
    return new AppError({
      ...base,
      code: 'gomusic-rate-limited',
      title: '解析请求有点频繁',
      detail: suffix || '解析服务暂时限制了请求频率。',
      hint: '等一会儿再试；如果是自建实例，请检查反向代理的限流配置。',
    });
  }
  if (status === 502) {
    return new AppError({
      ...base,
      code: 'gomusic-upstream',
      title: '音乐平台暂时没有回应',
      detail: suffix || 'GoMusic 能连上，但它请求音乐平台时失败了。',
      hint: '这通常是上游平台临时波动；稍后重试，或换一份公开歌单。',
    });
  }
  if (status === 504) {
    return new AppError({
      ...base,
      code: 'gomusic-timeout',
      title: '解析服务等得有点久',
      detail: suffix || 'GoMusic 请求音乐平台超时了。',
      hint: '稍后重试；特别大的歌单可能更容易超时。',
    });
  }
  return new AppError({
    ...base,
    code: 'gomusic-http',
    title: `解析服务返回了错误（HTTP ${status}）`,
    detail: suffix || '解析服务没有完成这次请求。',
    hint: '检查解析地址是否正确；若使用自建 GoMusic，可以查看服务端日志确认上游状态。',
  });
}

export function normalizeGoMusicPayload(
  payload: unknown,
  requestedUrl: string,
  fetchedAt: string,
): ParsedPlaylist {
  const root = asRecord(payload);
  if (!root) {
    throw new AppError({
      code: 'gomusic-not-json',
      title: '解析服务返回的内容看不懂',
      detail: '响应不是 GoMusic 的 JSON 格式。',
      hint: '确认解析地址指向 GoMusic 服务，而不是一个 HTML 页面或其他接口。',
      stage: 'parse',
      technical: truncateTechnical(String(payload)),
      helpTopic: 'parser',
    });
  }

  if (!hasSuccessShape(payload)) {
    const message = extractEnvelopeMessage(payload);
    throw new AppError({
      code: 'gomusic-envelope',
      title: '解析服务没能读取这份歌单',
      detail: message || 'GoMusic 返回了失败状态。',
      hint: '请确认链接是公开歌单；若是刚变更权限，稍等片刻再试。',
      stage: 'parse',
      technical: truncateTechnical(JSON.stringify(root)),
      helpTopic: 'parser',
    });
  }

  const data = asRecord(root.data);
  if (!data) {
    throw new AppError({
      code: 'gomusic-bad-data',
      title: '解析结果缺少歌单信息',
      detail: 'GoMusic 的响应里没有可用的歌单数据。',
      hint: '请确认解析地址是 GoMusic 服务；若问题持续，检查 GoMusic 版本是否过旧。',
      stage: 'parse',
      technical: truncateTechnical(JSON.stringify(root)),
      helpTopic: 'parser',
    });
  }

  const tracks = normalizeTracks(data);
  const name = normalizeWhitespace(asString(data.name ?? data.title ?? data.playlist_name));
  if (tracks.length === 0) {
    throw new AppError({
      code: 'gomusic-empty',
      title: '这份歌单里没有可读取的曲目',
      detail: '解析服务返回了空歌单，或平台没有返回任何歌曲信息。',
      hint: '确认歌单是公开的且不是空的，然后重试。',
      stage: 'parse',
      retryable: true,
    });
  }

  const warnings: string[] = Array.isArray(data.warnings)
    ? data.warnings.map((item) => normalizeWhitespace(asString(item))).filter(Boolean)
    : [];

  const reportedSongsCount = Number(data.songs_count ?? data.songsCount);
  const reportedTotal = Number(data.total_count ?? data.totalCount ?? data.total);
  const songsCount = tracks.length;
  let totalCount = Number.isFinite(reportedTotal) && reportedTotal > 0 ? Math.max(Math.floor(reportedTotal), songsCount) : songsCount;
  let inconsistentTotal = false;
  if (Number.isFinite(reportedTotal) && reportedTotal > 0 && reportedTotal < songsCount) {
    warnings.push('解析服务上报的总数小于实际返回曲目数，完整性无法确认。');
    totalCount = songsCount;
    inconsistentTotal = true;
  }
  if (Number.isFinite(reportedSongsCount) && reportedSongsCount > 0 && reportedSongsCount !== songsCount) {
    warnings.push('解析服务返回的数量与曲目明细不一致，已按实际曲目数计。');
  }

  const completeRaw = typeof data.complete === 'boolean' ? data.complete : null;
  if (completeRaw === null) {
    warnings.push('解析服务未提供完整性标记，无法确认歌单是否完整。');
  } else if (completeRaw === false && warnings.length === 0) {
    warnings.push('GoMusic 标记这份歌单的结果不完整，可能缺少部分曲目。');
  } else if (completeRaw === true && totalCount > songsCount) {
    warnings.push('GoMusic 标记结果完整，但总数大于实际曲目数，完整性无法确认。');
  }
  const complete = completeRaw === true && totalCount === songsCount && !inconsistentTotal;
  if (!complete && warnings.length === 0) {
    warnings.push('GoMusic 未能确认这份歌单已完整解析。');
  }

  const uniqueWarnings = [...new Set(warnings)];

  return {
    name: name.slice(0, 120) || '未命名歌单',
    source: normalizeWhitespace(asString(data.source ?? data.platform)) || 'unknown',
    tracks,
    songsCount,
    totalCount,
    complete,
    warnings: uniqueWarnings,
    requestedUrl: requestedUrl.trim(),
    fetchedAt,
    engine: 'gomusic',
  };
}

interface Deadline {
  signal: AbortSignal;
  timedOut: () => boolean;
  cancelled: () => boolean;
  cleanup: () => void;
}

function createDeadline(external: AbortSignal | undefined, timeoutMs: number): Deadline {
  const controller = new AbortController();
  let didTimeout = false;
  let didCancel = false;

  const onAbort = () => {
    didCancel = true;
    controller.abort();
  };

  if (external) {
    if (external.aborted) onAbort();
    else external.addEventListener('abort', onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cancelled: () => didCancel,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

export interface FetchPlaylistOptions {
  parserUrl: string;
  shareInput: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  now?: () => Date;
}

/**
 * Resolve a public playlist through a user-supplied GoMusic endpoint.
 * Sends only the share input and format flags required by the GoMusic API.
 */
export async function fetchPlaylist(options: FetchPlaylistOptions): Promise<ParsedPlaylist> {
  const { parserUrl, shareInput } = options;
  const endpoint = resolveParserEndpoint(parserUrl);
  const inputError = validateShareInput(shareInput);
  if (inputError) {
    throw new AppError({
      code: 'share-input-invalid',
      title: inputError.includes('4096') ? '分享内容有点长' : '还没有歌单链接',
      detail: inputError,
      hint: inputError.includes('4096') ? '只保留歌单链接再试一次。' : '粘贴公开歌单的分享链接，或音乐 App 里复制的整段分享文案。',
      stage: 'parse',
      retryable: false,
    });
  }

  const timeoutMs = options.timeoutMs ?? PARSER_DEFAULT_TIMEOUT_MS;
  const deadline = createDeadline(options.signal, timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        url: shareInput.trim(),
        detailed: true,
        format: 'song-singer',
        order: 'normal',
      }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: deadline.signal,
    });

    const raw = await response.text();
    let payload: unknown = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const serverMessage = extractEnvelopeMessage(payload);
      throw gomusicHttpError(response.status, serverMessage, raw);
    }

    if (payload === null) {
      throw new AppError({
        code: 'gomusic-not-json',
        title: '解析服务返回的内容看不懂',
        detail: '响应不是有效的 JSON，可能解析地址指向了网页、代理错误页，或被拦截了。',
        hint: '确认解析地址由 GoMusic 服务响应，且允许当前网页跨域读取。',
        stage: 'parse',
        technical: truncateTechnical(raw),
        helpTopic: 'parser',
      });
    }

    const fetchedAt = (options.now ?? (() => new Date()))().toISOString();
    return normalizeGoMusicPayload(payload, shareInput.trim(), fetchedAt);
  } catch (error) {
    if (isAppError(error)) throw error;
    if (deadline.cancelled()) throw new RequestCancelledError();
    if (deadline.timedOut()) {
      throw new AppError({
        code: 'parse-timeout',
        title: '解析服务等得有点久',
        detail: `等待超过 ${Math.round(timeoutMs / 1000)} 秒，GoMusic 仍未返回歌单。`,
        hint: '歌单可能很大，或音乐平台响应缓慢。稍后重试，或先换一份较小的公开歌单。',
        stage: 'parse',
        helpTopic: 'parser',
      });
    }
    if (error instanceof TypeError || error instanceof Error) {
      throw new AppError({
        code: 'parse-network',
        title: '没能连上解析服务',
        detail: '浏览器无法读取 GoMusic 的响应。常见原因是解析地址不可达，或该服务尚未允许当前网页跨域访问（CORS）。',
        hint: `检查解析地址是否正确；若使用自建 GoMusic，请把 ${getPageOrigin()} 加入 GOMUSIC_ALLOWED_ORIGINS 后重启服务。`,
        stage: 'parse',
        technical: error.message,
        helpTopic: 'parser',
      });
    }
    throw asAppError(error, {
      code: 'parse-unknown',
      title: '解析时出现了意外',
      detail: '应用没能完成歌单解析。',
      hint: '请稍后重试；如果问题仍在，可以检查解析服务配置。',
      stage: 'parse',
      helpTopic: 'parser',
    });
  } finally {
    deadline.cleanup();
  }
}

/** Test a GoMusic endpoint through the same JSON request path used by real parsing. */
export async function testParserConnection(
  parserUrl: string,
  signal?: AbortSignal,
): Promise<{ name: string; count: number }> {
  const playlist = await fetchPlaylist({
    parserUrl,
    shareInput: PARSER_TEST_PLAYLIST_URL,
    signal,
    timeoutMs: PARSER_TEST_TIMEOUT_MS,
  });
  return { name: playlist.name, count: playlist.tracks.length };
}
