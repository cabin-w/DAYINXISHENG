import { describe, expect, it } from 'vitest';
import { SAMPLE_REPORT } from '../data/sampleReport';
import { reportFilename, reportToMarkdown } from './markdown';
import { buildShareSummary } from './share';

describe('reportToMarkdown', () => {
  const markdown = reportToMarkdown(SAMPLE_REPORT);

  it('is a complete, portable copy of the portrait contract', () => {
    expect(markdown).toContain('# 白昼与余音');
    expect(markdown).toContain('> 一份关于夜行者的审美画像');
    expect(markdown).toContain('## 数据底稿');
    expect(markdown).toContain('## 歌单概况');
    expect(markdown).toContain('## 数据图表');
    expect(markdown).toContain('### 主要流派');
    expect(markdown).toContain('## 流派分析');
    expect(markdown).toContain('## 审美画像');
    expect(markdown).toContain('### 核心趣味');
    expect(markdown).toContain('## 隐性审美线索');
    expect(markdown).toContain('## 内在张力');
    expect(markdown).toContain('## 审美章节');
    expect(markdown).toContain('## 值得重听');
    expect(markdown).toContain('## 审美留白');
    expect(markdown).toContain('## 编辑点评');
    expect(markdown).toContain('如果把这份歌单摊开在灯下');
    expect(markdown).toContain('## 写到最后');
    expect(markdown).toContain('**留给下一次聆听的问题**');
    expect(markdown).toContain('《夏夜晚风》— 伍佰 & China Blue');
    expect(markdown).toContain('生成于');
    expect(markdown).not.toContain('耳界');
    expect(markdown).not.toContain('EARSCOPE');
    expect(markdown).not.toContain('sk-');
    expect(markdown).not.toMatch(/undefined|\[object Object\]|NaN/);
    expect(markdown.length).toBeGreaterThan(1800);
  });

  it('produces a safe, readable filename', () => {
    const filename = reportFilename(SAMPLE_REPORT);
    expect(filename).toMatch(/^审美侧写-.*\.md$/);
    expect(filename).not.toMatch(/[\\/:*?"<>|]/);
    expect(filename).toContain('白昼与余音');
    expect(filename).toContain('20260119');
  });
});

describe('buildShareSummary', () => {
  it('is a compact summary that preserves the portrait, essence and keywords', () => {
    const summary = buildShareSummary(SAMPLE_REPORT);
    expect(summary).toContain('《白昼与余音》');
    expect(summary).toContain('夜色采集者 · The Night Collector');
    expect(summary).toContain(SAMPLE_REPORT.meta.essence);
    expect(summary).toContain('关键词：夜色 / 旧声');
    expect(summary).toContain('《夜色留声》 · 26 首');
    expect(summary).toContain('大音希声');
    expect(summary.length).toBeLessThan(500);
  });
});
