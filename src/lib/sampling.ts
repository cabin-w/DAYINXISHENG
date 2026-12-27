import type { AnalysisInput, ArtistCount, ParsedPlaylist, PlaylistTrack } from '../types/playlist';

/**
 * The LLM receives at most this many tracks. Up to the limit, the entire
 * playlist is read. Above it, the opening, the closing and an even slice of
 * the middle are kept so a long playlist remains an arc rather than a dump.
 */
export const MAX_ANALYSIS_TRACKS = 150;

const HEAD_TRACKS = 15;
const TAIL_TRACKS = 15;

/**
 * Deterministically select tracks in original playlist order.
 * - n <= limit: all tracks.
 * - n > limit: first 15, last 15 and 120 evenly spaced tracks from the middle.
 */
export function selectAnalysisTracks(
  tracks: PlaylistTrack[],
  limit = MAX_ANALYSIS_TRACKS,
): { tracks: PlaylistTrack[]; originalIndices: number[]; sampled: boolean } {
  const safeLimit = Math.max(3, Math.floor(limit));
  const n = tracks.length;

  if (n <= safeLimit) {
    return {
      tracks: [...tracks],
      originalIndices: tracks.map((_, index) => index + 1),
      sampled: false,
    };
  }

  const head = Math.min(HEAD_TRACKS, Math.floor(safeLimit / 3));
  const tail = Math.min(TAIL_TRACKS, Math.floor(safeLimit / 3));
  const bodyCount = Math.max(0, safeLimit - head - tail);
  const bodyStart = head;
  const bodyEnd = n - tail; // exclusive
  const available = Math.max(0, bodyEnd - bodyStart);
  const selectedIndices = new Set<number>();

  for (let i = 0; i < head; i += 1) selectedIndices.add(i);
  for (let i = n - tail; i < n; i += 1) selectedIndices.add(i);

  if (bodyCount > 0 && available > 0) {
    if (available <= bodyCount) {
      for (let i = bodyStart; i < bodyEnd; i += 1) selectedIndices.add(i);
    } else {
      // Centre each pick in an equal-width bucket. This avoids favouring
      // either boundary and keeps the source order intact after sorting.
      for (let i = 0; i < bodyCount; i += 1) {
        const pick = bodyStart + Math.floor(((i + 0.5) * available) / bodyCount);
        selectedIndices.add(Math.min(bodyEnd - 1, pick));
      }
    }
  }

  const sorted = [...selectedIndices].sort((a, b) => a - b);
  return {
    tracks: sorted.map((index) => tracks[index]),
    originalIndices: sorted.map((index) => index + 1),
    sampled: true,
  };
}

export function countArtists(tracks: PlaylistTrack[]): {
  totalArtistCount: number;
  topArtists: ArtistCount[];
} {
  const counts = new Map<string, { name: string; count: number }>();
  for (const track of tracks) {
    // Count each artist once per track, even if a provider repeats a name.
    const seen = new Set<string>();
    for (const raw of track.artists) {
      const name = raw.trim();
      const key = name.toLocaleLowerCase('zh-CN');
      if (!name || seen.has(key)) continue;
      seen.add(key);
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { name, count: 1 });
    }
  }
  const topArtists = [...counts.values()]
    .filter((item) => item.count >= 2)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    .slice(0, 8);
  return { totalArtistCount: counts.size, topArtists };
}

export function prepareAnalysisInput(
  playlist: ParsedPlaylist,
  limit = MAX_ANALYSIS_TRACKS,
): AnalysisInput {
  const selection = selectAnalysisTracks(playlist.tracks, limit);
  const { totalArtistCount, topArtists } = countArtists(playlist.tracks);
  return {
    playlist,
    tracks: selection.tracks,
    originalIndices: selection.originalIndices,
    sampled: selection.sampled,
    totalArtistCount,
    topArtists,
  };
}
