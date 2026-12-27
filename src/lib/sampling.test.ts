import { describe, expect, it } from 'vitest';
import { DEMO_PLAYLIST } from '../data/demo';
import {
  MAX_ANALYSIS_TRACKS,
  countArtists,
  prepareAnalysisInput,
  selectAnalysisTracks,
} from './sampling';
import type { PlaylistTrack } from '../types/playlist';

function tracks(count: number): PlaylistTrack[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${index + 1}`,
    title: `曲目 ${index + 1}`,
    artists: [`歌手 ${index + 1}`],
  }));
}

describe('selectAnalysisTracks', () => {
  it('keeps every track when the playlist fits the analysis budget', () => {
    for (const count of [1, 3, 26, MAX_ANALYSIS_TRACKS]) {
      const source = tracks(count);
      const result = selectAnalysisTracks(source);
      expect(result.sampled).toBe(false);
      expect(result.tracks).toHaveLength(count);
      expect(result.originalIndices).toEqual(Array.from({ length: count }, (_, index) => index + 1));
      expect(result.tracks.map((item) => item.id)).toEqual(source.map((item) => item.id));
    }
  });

  it('keeps opening, closing and an even middle slice for 180 tracks', () => {
    const source = tracks(180);
    const result = selectAnalysisTracks(source);
    expect(result.sampled).toBe(true);
    expect(result.tracks).toHaveLength(MAX_ANALYSIS_TRACKS);
    expect(new Set(result.originalIndices).size).toBe(MAX_ANALYSIS_TRACKS);
    expect(result.originalIndices).toEqual([...result.originalIndices].sort((a, b) => a - b));
    expect(result.originalIndices.slice(0, 15)).toEqual(
      Array.from({ length: 15 }, (_, index) => index + 1),
    );
    expect(result.originalIndices.slice(-15)).toEqual(
      Array.from({ length: 15 }, (_, index) => 166 + index),
    );
    expect(Math.min(...result.originalIndices)).toBe(1);
    expect(Math.max(...result.originalIndices)).toBe(180);

    // Indices are in original order and map to the matching track objects.
    result.originalIndices.forEach((original, index) => {
      expect(result.tracks[index]).toBe(source[original - 1]);
    });

    // Deterministic: same input always yields the same slice.
    expect(selectAnalysisTracks(source).originalIndices).toEqual(result.originalIndices);
  });

  it('scales the samples evenly for very long playlists and respects custom limits', () => {
    const big = selectAnalysisTracks(tracks(5000));
    expect(big.tracks).toHaveLength(150);
    expect(big.originalIndices[0]).toBe(1);
    expect(big.originalIndices.at(-1)).toBe(5000);
    expect(big.sampled).toBe(true);

    const small = selectAnalysisTracks(tracks(100), 9);
    expect(small.tracks).toHaveLength(9);
    expect(small.originalIndices.slice(0, 3)).toEqual([1, 2, 3]);
    expect(small.originalIndices.slice(-3)).toEqual([98, 99, 100]);
    expect(small.sampled).toBe(true);

    const tiny = selectAnalysisTracks(tracks(10), 3);
    expect(tiny.tracks).toHaveLength(3);
    // Head [1], center of indices 1..8 in zero-based terms -> original 6, tail [10].
    expect(tiny.originalIndices).toEqual([1, 6, 10]);
  });

  it('never duplicates indices at boundary sizes', () => {
    for (const count of [151, 152, 160, 180, 300, 1000]) {
      const result = selectAnalysisTracks(tracks(count));
      expect(result.tracks).toHaveLength(150);
      expect(new Set(result.originalIndices).size).toBe(150);
      expect(result.originalIndices.every((value) => value >= 1 && value <= count)).toBe(true);
      expect(result.originalIndices.at(-1)).toBe(count);
    }
  });
});

describe('countArtists', () => {
  it('counts an artist once per track and only surfaces repeated artists', () => {
    const sample: PlaylistTrack[] = [
      { id: '1', title: 'A', artists: ['甲', '乙', '甲'] },
      { id: '2', title: 'B', artists: ['甲', '丙'] },
      { id: '3', title: 'C', artists: ['乙', '丙'] },
      { id: '4', title: 'D', artists: ['丁'] },
      { id: '5', title: 'E', artists: [' 甲 '] },
    ];
    const result = countArtists(sample);
    expect(result.totalArtistCount).toBe(4);
    expect(result.topArtists[0]).toEqual({ name: '甲', count: 3 });
    expect(result.topArtists).toHaveLength(3);
    expect(result.topArtists.slice(1)).toEqual(
      expect.arrayContaining([
        { name: '乙', count: 2 },
        { name: '丙', count: 2 },
      ]),
    );
  });

  it('handles empty playlists and tracks without artists', () => {
    expect(countArtists([])).toEqual({ totalArtistCount: 0, topArtists: [] });
    expect(countArtists([{ id: '1', title: '无名', artists: [] }])).toEqual({
      totalArtistCount: 0,
      topArtists: [],
    });
  });
});

describe('prepareAnalysisInput', () => {
  it('keeps a 26-track playlist whole and computes artist statistics from the full list', () => {
    const input = prepareAnalysisInput(DEMO_PLAYLIST);
    expect(input.sampled).toBe(false);
    expect(input.tracks).toHaveLength(26);
    expect(input.originalIndices).toHaveLength(26);
    expect(input.originalIndices[25]).toBe(26);
    expect(input.totalArtistCount).toBe(22);
    expect(input.topArtists).toHaveLength(4);
    expect(input.topArtists.map((artist) => artist.name)).toEqual(
      expect.arrayContaining(['伍佰 & China Blue', '王菲', '落日飞车', '田馥甄']),
    );
    expect(input.topArtists.every((artist) => artist.count === 2)).toBe(true);
    expect(input.topArtists.every((artist) => artist.count >= 2)).toBe(true);
  });

  it('uses the full playlist for statistics while sampling the model input', () => {
    const longPlaylist = {
      ...DEMO_PLAYLIST,
      tracks: Array.from({ length: 200 }, (_, index) => ({
        ...DEMO_PLAYLIST.tracks[index % DEMO_PLAYLIST.tracks.length],
        id: `long-${index}`,
      })),
    };
    const input = prepareAnalysisInput(longPlaylist);
    expect(input.sampled).toBe(true);
    expect(input.tracks).toHaveLength(150);
    expect(input.originalIndices[0]).toBe(1);
    expect(input.originalIndices.at(-1)).toBe(200);
    expect(input.originalIndices.every((value) => value >= 1 && value <= 200)).toBe(true);
    expect(input.totalArtistCount).toBe(22);
    expect(input.topArtists[0].count).toBeGreaterThan(2);
    expect(input.topArtists.map((artist) => artist.name)).toContain('伍佰 & China Blue');
  });
});
