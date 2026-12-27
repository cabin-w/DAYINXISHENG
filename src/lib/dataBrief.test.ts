import { describe, expect, it } from 'vitest';
import { buildPlaylistBrief } from './dataBrief';
import type { ParsedPlaylist, PlaylistTrack } from '../types/playlist';

interface Extra {
  years?: Array<number | undefined>;
  artists?: string[][];
  albums?: Array<string | undefined>;
}

function playlist(extra: Extra): ParsedPlaylist {
  const count = extra.years?.length ?? extra.artists?.length ?? 20;
  const tracks: PlaylistTrack[] = Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    title: `曲目 ${index + 1}`,
    artists: extra.artists?.[index] ?? ['同一位歌手'],
    ...(extra.years?.[index] ? { year: extra.years[index] } : {}),
    ...(extra.albums?.[index] ? { album: extra.albums[index] } : {}),
  }));
  return {
    name: '测试歌单',
    source: '内置网易云解析',
    tracks,
    songsCount: tracks.length,
    totalCount: tracks.length,
    complete: true,
    warnings: [],
    requestedUrl: 'https://music.163.com/playlist?id=1',
    fetchedAt: new Date().toISOString(),
    engine: 'builtin-netease',
  };
}

describe('buildPlaylistBrief — evidence for an aesthetic portrait, not a timeline', () => {
  it('describes era concentration without scoring new-to-old ordering', () => {
    const years = Array.from({ length: 20 }, (_, index) => 2026 - index);
    const brief = buildPlaylistBrief(playlist({ years }));
    expect(brief.year?.min).toBe(2007);
    expect(brief.year?.max).toBe(2026);
    expect(brief.year?.recentFrom).toBe(2022);
    expect(brief.year?.recentCount).toBe(5);
    expect(brief.year?.span).toBe(19);
    expect(brief.year?.topDecade?.label).toBe('2010s');
    expect(brief.year?.decades.map((decade) => decade.label)).toEqual(['2020s', '2010s', '2000s']);
    // There is no ordering/direction field any more: sequence is not the thesis.
    expect('order' in brief).toBe(false);
  });

  it('measures artist depth and concentration (core vs periphery clues)', () => {
    const artists = [
      ['A', 'B'],
      ['A', 'A'],
      ['C'],
      ['A'],
      ['B'],
      ['D'],
      ['E'],
      ['F'],
    ];
    const brief = buildPlaylistBrief(playlist({ artists }));
    expect(brief.artists).toMatchObject({
      uniqueArtists: 6,
      totalAppearances: 9,
      repeatedArtists: 2,
      topShare: 56,
      topArtistTrackShare: 38,
      topFiveTrackShare: 88,
      repeatedArtistTrackShare: 50,
    });
    expect(brief.artists.top[0]).toMatchObject({ name: 'A', count: 3 });
  });

  it('measures album / record concentration when album metadata exists', () => {
    const albums = [
      'Blue Train',
      'Blue Train',
      'Blue Train',
      'Kind of Blue',
      'Kind of Blue',
      'Giant Steps',
      'Giant Steps',
      'Solo',
      'Solo',
      'One Off',
    ];
    const brief = buildPlaylistBrief(playlist({ albums }));
    expect(brief.albums).toMatchObject({
      knownTracks: 10,
      uniqueAlbums: 5,
      repeatedAlbums: 4,
      repeatedAlbumTrackShare: 90,
      topAlbumShare: 30,
    });
    expect(brief.albums?.top[0]).toEqual({ name: 'Blue Train', count: 3 });
  });

  it('reports missing year/album metadata for TXT without inventing eras', () => {
    const brief = buildPlaylistBrief(
      playlist({
        years: [undefined, undefined, undefined, undefined],
        artists: [['A', 'B'], ['A', 'A'], ['C'], ['A']],
      }),
    );
    expect(brief.year).toBeNull();
    expect(brief.albums).toBeNull();
    expect(brief.artists).toMatchObject({
      uniqueArtists: 3,
      totalAppearances: 5,
      repeatedArtists: 1,
    });
    expect(brief.artists.top[0]).toMatchObject({ name: 'A', count: 3 });
  });

  it('flags sparse year coverage as unavailable instead of inventing eras', () => {
    const brief = buildPlaylistBrief(
      playlist({ years: [2024, undefined, undefined, undefined, undefined] }),
    );
    expect(brief.year).toBeNull();
  });
});
