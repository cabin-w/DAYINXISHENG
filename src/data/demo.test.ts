import { describe, expect, it } from 'vitest';
import { DEMO_ANALYSIS_INPUT, DEMO_LENS, DEMO_PLAYLIST } from './demo';
import { buildPrompt } from '../lib/prompt';

describe('demo playlist fixture', () => {
  it('is a complete 26-track playlist and is never sampled', () => {
    expect(DEMO_PLAYLIST.tracks).toHaveLength(26);
    expect(DEMO_PLAYLIST.name).toBe('夜色留声');
    expect(DEMO_PLAYLIST.complete).toBe(true);
    expect(DEMO_PLAYLIST.warnings).toEqual([]);
    expect(new Set(DEMO_PLAYLIST.tracks.map((track) => track.id)).size).toBe(26);
    expect(DEMO_ANALYSIS_INPUT.sampled).toBe(false);
    expect(DEMO_ANALYSIS_INPUT.tracks).toHaveLength(26);
  });

  it('feeds all 26 tracks plus the computation brief into the prompt', () => {
    const { system, user } = buildPrompt(DEMO_ANALYSIS_INPUT, DEMO_LENS);
    for (const [index, track] of DEMO_PLAYLIST.tracks.entries()) {
      const number = String(index + 1).padStart(2, '0');
      expect(user).toContain(`[${number}] ${track.title} — ${track.artists.join(' / ')}`);
    }
    expect(user).toContain('《夜色留声》');
    expect(user).toContain('歌单数据底稿');
    expect(user).toContain('重复艺人与谱系');
    expect(system).toContain('个人音乐审美分析引擎');
    expect(system).toContain('最终输出 JSON 合同');
    expect(system).toContain('底稿');
  });
});
