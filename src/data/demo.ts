import type { AnalysisInput, ArtistCount, ParsedPlaylist, PlaylistTrack } from '../types/playlist';
import type { ReportLens } from '../types/report';

/**
 * Demo playlist 《夜色留声》 — a fictional, editorially curated night playlist
 * built from 26 real songs. The list is intentionally a sequence, not a bag:
 * it moves from 1990s city nights, through borrowed old songs and a raw
 * mid-section, to a last dance before dawn.
 *
 * Metadata note: every title/artist pair was checked against public release
 * information. The playlist itself (its name, order and framing) is fictional.
 */
const DEMO_TRACK_SEEDS: ReadonlyArray<Pick<PlaylistTrack, 'title' | 'artists'>> = [
  { title: '夏夜晚风', artists: ['伍佰 & China Blue'] },
  { title: '夜太黑', artists: ['林忆莲'] },
  { title: '飞机场的10:30', artists: ['陶喆'] },
  { title: '倾城', artists: ['许美静'] },
  { title: '暧昧', artists: ['王菲'] },
  { title: '梦中人', artists: ['王菲'] },
  { title: '勃艮第红', artists: ['落日飞车'] },
  { title: '水星记', artists: ['郭顶'] },
  { title: '无人知晓', artists: ['田馥甄'] },
  { title: '你啊你啊', artists: ['魏如萱'] },
  { title: '关于我爱你', artists: ['张悬'] },
  { title: '思念是一种病', artists: ['张震岳'] },
  { title: '历历万乡', artists: ['陈粒'] },
  { title: '黑夜不再来', artists: ['陈奕迅'] },
  { title: '夜长梦少', artists: ['傻子与白痴'] },
  { title: '海浪', artists: ['deca joins'] },
  { title: '山海', artists: ['草东没有派对'] },
  { title: '我还年轻 我还年轻', artists: ['老王乐队'] },
  { title: '浪流连', artists: ['茄子蛋'] },
  { title: '搁浅的人', artists: ['康士坦的变化球'] },
  { title: '披星戴月的想你', artists: ['告五人'] },
  { title: '城市潜水', artists: ['椅子乐团'] },
  { title: '我想和你一起', artists: ['温蒂漫步'] },
  { title: 'My Jinji', artists: ['落日飞车'] },
  { title: '悬日', artists: ['田馥甄'] },
  { title: 'Last Dance', artists: ['伍佰 & China Blue'] },
];

const DEMO_FETCHED_AT = '2026-01-18T15:40:00.000Z';
const DEMO_URL = 'demo://night-songs';

/** The lens the demo report was written for. */
export const DEMO_LENS: ReportLens = 'balanced';

function toPlaylistTrack(seed: Pick<PlaylistTrack, 'title' | 'artists'>, index: number): PlaylistTrack {
  return {
    id: `demo-${String(index + 1).padStart(2, '0')}`,
    title: seed.title,
    artists: [...seed.artists],
  };
}

/** The fictional demo playlist, shaped exactly like a playlist parsed by GoMusic. */
export const DEMO_PLAYLIST: ParsedPlaylist = {
  name: '夜色留声',
  source: 'demo',
  tracks: DEMO_TRACK_SEEDS.map(toPlaylistTrack),
  songsCount: DEMO_TRACK_SEEDS.length,
  totalCount: DEMO_TRACK_SEEDS.length,
  complete: true,
  warnings: [],
  requestedUrl: DEMO_URL,
  fetchedAt: DEMO_FETCHED_AT,
};

/** 1-based original playlist positions; in the demo they are identical to the analysis order. */
const DEMO_ORIGINAL_INDICES: readonly number[] = DEMO_PLAYLIST.tracks.map((_, index) => index + 1);

function buildTopArtists(tracks: readonly PlaylistTrack[], limit = 5): ArtistCount[] {
  const firstSeen = new Map<string, number>();
  const counts = new Map<string, number>();

  tracks.forEach((track, trackIndex) => {
    track.artists.forEach((artist) => {
      if (!firstSeen.has(artist)) firstSeen.set(artist, trackIndex);
      counts.set(artist, (counts.get(artist) ?? 0) + 1);
    });
  });

  return [...counts.entries()]
    .sort(([aName, aCount], [bName, bCount]) => {
      if (bCount !== aCount) return bCount - aCount;
      return (firstSeen.get(aName) ?? 0) - (firstSeen.get(bName) ?? 0);
    })
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

/**
 * Convenience input for `buildPrompt(DEMO_ANALYSIS_INPUT, 'balanced')` and for
 * end-to-end render checks. Every track is analysed; nothing is sampled.
 */
export const DEMO_ANALYSIS_INPUT: AnalysisInput = {
  playlist: DEMO_PLAYLIST,
  tracks: DEMO_PLAYLIST.tracks,
  originalIndices: [...DEMO_ORIGINAL_INDICES],
  sampled: false,
  totalArtistCount: new Set(DEMO_PLAYLIST.tracks.flatMap((track) => track.artists)).size,
  topArtists: buildTopArtists(DEMO_PLAYLIST.tracks),
};
