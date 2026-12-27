import { describe, expect, it } from 'vitest';
import { AppError } from './errors';
import { MAX_TXT_TRACKS, parseGoMusicTxt } from './txtPlaylist';

describe('parseGoMusicTxt', () => {
  it('parses GoMusic default song-singer lines, BOM, CRLF and multiple artists', () => {
    const text =
      '\ufeff夏夜晚风 - 伍佰 & China Blue\r\n倾城 - 许美静\r\n你朝我的方向走来 - 马思唯 / 邓典\r\n\r\n';
    const result = parseGoMusicTxt(text, '夜色留声.txt', () => new Date('2026-12-27T09:00:00.000Z'));
    expect(result.name).toBe('夜色留声');
    expect(result.source).toBe('txt');
    expect(result.engine).toBe('upload-txt');
    expect(result.complete).toBe(true);
    expect(result.songsCount).toBe(3);
    expect(result.totalCount).toBe(3);
    expect(result.requestedUrl).toBe('夜色留声.txt');
    expect(result.fetchedAt).toBe('2026-12-27T09:00:00.000Z');
    expect(result.tracks).toEqual([
      { id: 'txt-1', title: '夏夜晚风', artists: ['伍佰 & China Blue'] },
      { id: 'txt-2', title: '倾城', artists: ['许美静'] },
      { id: 'txt-3', title: '你朝我的方向走来', artists: ['马思唯', '邓典'] },
    ]);
  });

  it('keeps title-only lines and titles containing hyphens', () => {
    const result = parseGoMusicTxt(
      '纯音乐一\nLove Story - Taylor Swift\nA - B - 某个歌手\n没有歌手的歌',
      '我的歌单.TXT',
    );
    expect(result.name).toBe('我的歌单');
    expect(result.tracks.map((track) => track.title)).toEqual([
      '纯音乐一',
      'Love Story',
      'A - B',
      '没有歌手的歌',
    ]);
    expect(result.tracks[1].artists).toEqual(['Taylor Swift']);
    expect(result.tracks[2].artists).toEqual(['某个歌手']);
    expect(result.tracks[3].artists).toEqual([]);
  });

  it('strips GoMusic batch suffixes from a filename', () => {
    expect(parseGoMusicTxt('歌 - 手', '大歌单-2.txt').name).toBe('大歌单');
    expect(parseGoMusicTxt('歌 - 手', '大歌单-1（1-1000）.txt').name).toBe('大歌单');
    expect(parseGoMusicTxt('歌 - 手', '   .txt').name).toBe('上传的歌单');
  });

  it('accepts a 11,000-line export without truncating', () => {
    const text = Array.from({ length: 11_000 }, (_, index) => `曲目 ${index + 1} - 歌手 ${index + 1}`).join('\n');
    const result = parseGoMusicTxt(text, '超大歌单.txt');
    expect(result.tracks).toHaveLength(11_000);
    expect(result.tracks[0].title).toBe('曲目 1');
    expect(result.tracks.at(-1)?.title).toBe('曲目 11000');
  });

  it('throws a readable AppError for empty or oversized inputs', () => {
    for (const text of ['', '\n\n   \n', '\ufeff']) {
      expect(() => parseGoMusicTxt(text)).toThrowError(AppError);
    }
    const huge = Array.from({ length: MAX_TXT_TRACKS + 1 }, (_, index) => `曲 ${index} - 手`).join('\n');
    expect(() => parseGoMusicTxt(huge)).toThrowError(/曲目太多|最多支持/);
  });
});
