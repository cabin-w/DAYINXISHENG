import { describe, expect, it } from 'vitest';
import { SAMPLE_REPORT } from '../data/sampleReport';
import { DEMO_ANALYSIS_INPUT, DEMO_PLAYLIST } from '../data/demo';
import { buildPlaylistBrief } from './dataBrief';
import { buildReportFromText, findJsonObjectSpan, normalizeReport, rebalanceShares } from './report';
import type { AestheticReport, ReportTrack } from '../types/report';
import type { ParsedPlaylist, PlaylistTrack } from '../types/playlist';
import { isAppError } from './errors';

function refs(evidence: Array<{ track: ReportTrack; note: string }>) {
  return evidence.map((item) => ({ track: item.track.analysisIndex, note: item.note }));
}

/** Reshape the grounded sample fixture into the exact raw contract sent by a model. */
function toRaw(report: AestheticReport = SAMPLE_REPORT) {
  return {
    meta: {
      title: report.meta.title,
      subtitle: report.meta.subtitle,
      archetype: report.meta.archetype,
      archetypeEn: report.meta.archetypeEn,
      essence: report.meta.essence,
      keywords: report.meta.keywords,
      trackCount: report.meta.trackCount,
      artistCount: report.meta.artistCount,
      yearRange: report.meta.yearRange,
      medianYear: report.meta.medianYear,
    },
    overview: report.overview,
    charts: report.charts,
    genreAnalysis: report.genreAnalysis,
    aestheticProfile: {
      dimensions: report.aestheticProfile.dimensions,
      coreTaste: {
        title: report.aestheticProfile.coreTaste.title,
        description: report.aestheticProfile.coreTaste.description,
        evidence: refs(report.aestheticProfile.coreTaste.evidence),
      },
      extendedTaste: {
        title: report.aestheticProfile.extendedTaste.title,
        description: report.aestheticProfile.extendedTaste.description,
        evidence: refs(report.aestheticProfile.extendedTaste.evidence),
      },
      independentTaste: {
        title: report.aestheticProfile.independentTaste.title,
        description: report.aestheticProfile.independentTaste.description,
        evidence: refs(report.aestheticProfile.independentTaste.evidence),
      },
    },
    hiddenPatterns: report.hiddenPatterns.map((pattern) => ({
      ...pattern,
      evidence: refs(pattern.evidence),
    })),
    tensions: report.tensions.map((tension) => ({
      ...tension,
      evidence: tension.evidence.map((track) => track.analysisIndex),
    })),
    chapters: report.chapters.map((chapter) => ({
      ...chapter,
      evidence: refs(chapter.evidence),
    })),
    highlights: report.highlights.map((highlight) => ({
      track: highlight.track.analysisIndex,
      title: highlight.title,
      reason: highlight.reason,
    })),
    blindSpots: report.blindSpots,
    closing: report.closing,
    finalReview: report.finalReview,
  };
}

function sampleContext(overrides: Record<string, unknown> = {}) {
  const brief = buildPlaylistBrief(DEMO_PLAYLIST);
  return {
    lens: 'balanced' as const,
    model: 'test-model',
    generatedAt: '2026-12-27T10:00:00.000Z',
    playlistName: DEMO_PLAYLIST.name,
    playlistSource: DEMO_PLAYLIST.source,
    playlistUrl: DEMO_PLAYLIST.requestedUrl,
    totalTracks: 26,
    upstreamTotal: 26,
    complete: true,
    warnings: [],
    sampled: false,
    analysisTracks: DEMO_ANALYSIS_INPUT.tracks,
    originalIndices: DEMO_ANALYSIS_INPUT.originalIndices,
    dataBrief: brief,
    ...overrides,
  };
}

function customPlaylist(): ParsedPlaylist {
  const tracks: PlaylistTrack[] = Array.from({ length: 12 }, (_, index) => ({
    id: String(index + 1),
    title: `曲目 ${index + 1}`,
    artists: [index < 7 ? '核心艺人' : `一次性艺人 ${index}`],
    year: 2025 - index,
    album: index < 5 ? '核心专辑' : `单张 ${index}`,
  }));
  return {
    name: '测试歌单',
    source: '内置网易云解析',
    tracks,
    songsCount: 12,
    totalCount: 12,
    complete: true,
    warnings: [],
    requestedUrl: 'https://music.163.com/playlist?id=1',
    fetchedAt: '2026-12-27T10:00:00.000Z',
    engine: 'builtin-netease',
  };
}

describe('parseRawReport', () => {
  it('finds the first balanced JSON object even with braces in strings', () => {
    const raw = findJsonObjectSpan('前言 {"a": {"b": "}"}} 后记');
    expect(raw).toBe('{"a": {"b": "}"}}');
  });

  it('accepts fenced JSON through the public builder and rejects empty output', () => {
    const text = '```json\n' + JSON.stringify(toRaw()) + '\n```';
    const result = buildReportFromText(text, sampleContext());
    expect(result.report.meta.title).toBe('白昼与余音');
    expect(() => buildReportFromText('   ', sampleContext())).toThrow();
  });
});

describe('normalizeReport — new aesthetic-portrait contract', () => {
  it('grounds the full contract and computes meta statistics from real data', () => {
    const { report, droppedRefs } = normalizeReport(toRaw(), sampleContext());
    expect(droppedRefs).toBe(0);
    expect(report.meta.title).toBe('白昼与余音');
    expect(report.meta.trackCount).toBe(26);
    expect(report.meta.artistCount).toBe(buildPlaylistBrief(DEMO_PLAYLIST).artists.uniqueArtists);
    expect(report.meta.yearRange).toBe('未知');
    expect(report.meta.medianYear).toBe(0);
    expect(report.meta.isDemo).toBe(false);
    expect(report.overview.observations).toHaveLength(3);
    expect(report.charts.genres.data.reduce((sum, point) => sum + (point.percentage ?? 0), 0)).toBe(100);
    expect(report.aestheticProfile.dimensions).toHaveLength(5);
    expect(report.aestheticProfile.coreTaste.evidence[0].track.title).toBe('夏夜晚风');
    expect(report.hiddenPatterns).toHaveLength(2);
    expect(report.hiddenPatterns[0].confidence).toBe('高');
    expect(report.tensions[0].evidence[0].analysisIndex).toBe(1);
    expect(report.chapters).toHaveLength(4);
    expect(report.highlights).toHaveLength(3);
    expect(report.blindSpots).toHaveLength(2);
    expect(report.finalReview).toContain('怀旧当成材料');
    expect(report.finalReview.length).toBeGreaterThan(300);
    expect(report.charts.genreHierarchy.data[0].parent).toBe('独立流行');
    expect(report.charts.languages.data[0].label).toBe('华语');
    // No time-order analysis is part of the contract.
    expect('order' in report.meta.dataBrief!).toBe(false);
  });

  it('overrides decade & artist charts with the computed brief, and rebalances genre shares', () => {
    const playlist = customPlaylist();
    const brief = buildPlaylistBrief(playlist);
    const context = sampleContext({
      totalTracks: 12,
      upstreamTotal: 12,
      analysisTracks: playlist.tracks,
      originalIndices: playlist.tracks.map((_, index) => index + 1),
      dataBrief: brief,
      playlistName: playlist.name,
    });
    const raw = toRaw();
    raw.charts.decades.data = [{ label: '假年代', value: 999 }];
    raw.charts.artists.data = [{ label: '假艺人', value: 999 }];
    raw.charts.genres.data = [
      { label: '爵士', value: 7, percentage: 10 },
      { label: '电子', value: 3, percentage: 20 },
      { label: '民谣', value: 2, percentage: 5 },
    ];
    const { report } = normalizeReport(raw, context);
    expect(report.charts.decades.data).toEqual(
      brief.year!.decades.map((item) => ({ label: item.label, value: item.count, percentage: item.percent })),
    );
    expect(report.charts.artists.data[0]).toEqual({ label: '核心艺人', value: 7 });
    expect(report.charts.genres.data.map((point) => point.label)).toEqual(['爵士', '电子', '民谣']);
    expect(
      report.charts.genres.data.reduce((sum, point) => sum + (point.percentage ?? 0), 0),
    ).toBe(100);
    expect(report.meta.yearRange).toBe(`${brief.year!.min}–${brief.year!.max}`);
    expect(report.meta.medianYear).toBe(brief.year!.median);
    expect(report.meta.trackCount).toBe(12);
  });

  it('drops invented or out-of-range references without leaking them into the report', () => {
    const raw = toRaw();
    raw.aestheticProfile.coreTaste.evidence.push({ track: 999, note: '不存在的曲目' });
    raw.hiddenPatterns[0].evidence.push({ track: 0, note: 'bad' });
    raw.chapters[0].evidence.push({ track: 888, note: 'bad' });
    raw.highlights.push({ track: 777, title: 'bad', reason: 'bad' });
    raw.tensions[0].evidence = [1, 999];
    const { report, droppedRefs } = normalizeReport(raw, sampleContext());
    expect(droppedRefs).toBe(3);
    const allIndices = [
      ...report.aestheticProfile.coreTaste.evidence,
      ...report.hiddenPatterns.flatMap((pattern) => pattern.evidence),
      ...report.chapters.flatMap((chapter) => chapter.evidence),
      ...report.highlights.map((item) => ({ track: item.track })),
    ].map((item) => item.track.analysisIndex);
    expect(allIndices.every((index) => index >= 1 && index <= 26)).toBe(true);
    expect(report.tensions[0].evidence).toHaveLength(1);
  });

  it('rejects missing dimensions and too-few chapters with a retryable format error', () => {
    const raw = toRaw();
    raw.aestheticProfile.dimensions = raw.aestheticProfile.dimensions.slice(0, 2);
    let error: unknown;
    try {
      normalizeReport(raw, sampleContext());
    } catch (caught) {
      error = caught;
    }
    expect(isAppError(error) && error.code).toBe('report-format');
    expect(isAppError(error) && error.retryable).toBe(true);

    const raw2 = toRaw();
    raw2.chapters = raw2.chapters.slice(0, 1);
    expect(() => normalizeReport(raw2, sampleContext())).toThrow();
  });

  it('falls back to computed observations, charts, genre analysis and highlights when omitted', () => {
    const raw = toRaw();
    (raw.overview as { observations: unknown[] }).observations = [];
    raw.genreAnalysis = [];
    raw.charts.artists.data = [];
    raw.highlights = [];
    const { report } = normalizeReport(raw, sampleContext());
    expect(report.overview.observations.length).toBeGreaterThanOrEqual(1);
    expect(report.charts.artists.data.length).toBeGreaterThan(0);
    expect(report.genreAnalysis.length).toBeGreaterThan(0);
    expect(report.highlights.length).toBeGreaterThan(0);
    expect(report.highlights.every((item) => item.track.analysisIndex >= 1)).toBe(true);
  });

  it('normalises confidence, clamps scores and deduplicates evidence', () => {
    const raw = toRaw();
    (raw.hiddenPatterns[0] as { confidence: string }).confidence = '很高';
    raw.aestheticProfile.dimensions[0].score = 140;
    raw.aestheticProfile.dimensions[1].score = -5;
    raw.chapters[0].evidence = [
      { track: 1, note: 'a' },
      { track: 1, note: 'b' },
    ];
    const { report } = normalizeReport(raw, sampleContext());
    expect(report.hiddenPatterns[0].confidence).toBe('中');
    expect(report.aestheticProfile.dimensions[0].score).toBe(100);
    expect(report.aestheticProfile.dimensions[1].score).toBe(0);
    expect(report.chapters[0].evidence).toHaveLength(1);
  });

  it('keeps empty decades honest for year-less sources and uses the unavailable insight', () => {
    const { report } = normalizeReport(toRaw(), sampleContext());
    expect(report.charts.decades.data).toEqual([]);
    expect(report.charts.decades.insight).toContain('没有提供发行年份');
  });
});

describe('rebalanceShares', () => {
  it('uses largest-remainder rounding so integer shares always total 100', () => {
    expect(rebalanceShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(rebalanceShares([0, 0, 0]).reduce((sum, value) => sum + value, 0)).toBe(100);
  });
});
