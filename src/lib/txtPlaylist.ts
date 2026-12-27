import type { ParsedPlaylist, PlaylistTrack } from '../types/playlist';
import { AppError } from './errors';
import { normalizeWhitespace } from './format';

export const MAX_TXT_BYTES = 8 * 1024 * 1024;
export const MAX_TXT_TRACKS = 30_000;

/**
 * Parse a GoMusic TXT export. GoMusic's default export is one line per track:
 *     Song title - Artist A / Artist B
 * (the "song-singer" format, UTF-8 with BOM). We also accept title-only lines.
 * `singer-song` and reverse exports look identical to a line parser, so the UI
 * tells people to keep GoMusic's default format in one short sentence.
 */
export function parseGoMusicTxt(
  text: string,
  filename = '上传的歌单',
  now: () => Date = () => new Date(),
): ParsedPlaylist {
  const clean = text.replace(/^\ufeff/, '');
  const lines = clean.split(/\r?\n/);
  const tracks: PlaylistTrack[] = [];
  for (const rawLine of lines) {
    let line = rawLine.replace(/[\u200b\u00a0]/g, ' ').trim();
    if (!line) continue;
    line = line.replace(/^\ufeff/, '');
    let title = line;
    let artists: string[] = [];
    const separator = line.match(/^(.*\S)\s+[-–—]\s+(.+)$/u);
    if (separator) {
      title = separator[1].trim();
      artists = separator[2]
        .split(/\s+\/\s+/)
        .map((item) => normalizeWhitespace(item))
        .filter(Boolean)
        .slice(0, 12);
    }
    title = normalizeWhitespace(title);
    if (!title) continue;
    if (tracks.length >= MAX_TXT_TRACKS) {
      throw new AppError({
        code: 'txt-too-many-tracks',
        title: 'TXT 里的曲目太多了',
        detail: `最多支持 ${MAX_TXT_TRACKS.toLocaleString('zh-CN')} 首；当前文件超过这个上限。`,
        hint: '请确认上传的是歌单 TXT，而不是多张歌单拼在一起的文件。',
        stage: 'parse',
        retryable: false,
      });
    }
    tracks.push({ id: `txt-${tracks.length + 1}`, title: title.slice(0, 180), artists });
  }

  if (tracks.length === 0) {
    throw new AppError({
      code: 'txt-empty',
      title: '这个 TXT 里没有读到歌单',
      detail: '文件里没有可识别的曲目行。GoMusic 默认导出的 TXT 每行是「歌名 - 歌手」。',
      hint: '回到 GoMusic，用默认的「歌名 - 歌手」格式下载 TXT 后再上传；不要上传空文件或 HTML 页面。',
      stage: 'parse',
      retryable: false,
    });
  }

  const baseName = filename
    .replace(/\.txt$/i, '')
    .replace(/[_-]\d+(?:（\d+-\d+）)?$/, '')
    .trim();
  return {
    name: (baseName || '上传的歌单').slice(0, 120),
    source: 'txt',
    tracks,
    songsCount: tracks.length,
    totalCount: tracks.length,
    // Everything in the uploaded file is parsed; platform-level completeness
    // is intentionally not claimed and is described in the report notice.
    complete: true,
    warnings: [],
    requestedUrl: filename,
    fetchedAt: now().toISOString(),
    engine: 'upload-txt',
  };
}

/** Read a .txt file with UTF-8 / UTF-16 BOM support and a GB18030 fallback. */
export async function readGoMusicTxtFile(file: File): Promise<ParsedPlaylist> {
  if (file.size > MAX_TXT_BYTES) {
    throw new AppError({
      code: 'txt-too-large',
      title: 'TXT 文件有点大',
      detail: `文件有 ${(file.size / 1024 / 1024).toFixed(1)} MB，超过了 8 MB 上限。`,
      hint: '歌单 TXT 通常只有几十到几百 KB；请确认没有把音频或其他大文件改成 .txt 后上传。',
      stage: 'parse',
      retryable: false,
    });
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let text = '';
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      text = new TextDecoder('utf-16le').decode(bytes);
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      text = new TextDecoder('utf-16be').decode(bytes);
    } else {
      text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if ((text.match(/\ufffd/g)?.length ?? 0) > Math.max(3, text.length * 0.005)) {
        try {
          text = new TextDecoder('gb18030').decode(bytes);
        } catch {
          // keep the UTF-8 attempt
        }
      }
    }
  } catch {
    text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return parseGoMusicTxt(text, file.name);
}
