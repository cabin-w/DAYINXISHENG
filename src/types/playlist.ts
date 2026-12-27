export interface PlaylistTrack {
  id: string;
  title: string;
  artists: string[];
  /** Release year when the source provides one (built-in NetEase does; TXT does not). */
  year?: number;
  album?: string;
  durationMs?: number;
}

/** Deterministic statistics computed in the browser from the full playlist. */
export interface PlaylistBrief {
  totalTracks: number;
  year: {
    known: number;
    min: number;
    max: number;
    median: number;
    decades: Array<{ label: string; count: number; percent: number }>;
    recentFrom: number;
    recentCount: number;
    recentShare: number;
    earlierCount: number;
    topDecade: { label: string; count: number; share: number } | null;
    span: number;
  } | null;
  artists: {
    totalAppearances: number;
    uniqueArtists: number;
    repeatedArtists: number;
    top: Array<{ name: string; count: number; share: number }>;
    topShare: number;
    /** Tracks involving the single most frequent artist, as % of all tracks. */
    topArtistTrackShare: number;
    /** Tracks involving any of the top five repeated artists, as % of all tracks. */
    topFiveTrackShare: number;
    /** Tracks involving at least one artist heard more than once, as % of all tracks. */
    repeatedArtistTrackShare: number;
  };
  albums: {
    knownTracks: number;
    uniqueAlbums: number;
    repeatedAlbums: number;
    top: Array<{ name: string; count: number }>;
    /** Tracks on an album represented at least twice, as % of tracks with album info. */
    repeatedAlbumTrackShare: number;
    topAlbumShare: number;
  } | null;
}

/** Which resolver produced this playlist. Custom GoMusic vs. the built-in UI. */
export type PlaylistEngine = 'gomusic' | 'builtin-netease' | 'upload-txt';

/** A playlist after GoMusic has resolved and normalised it. */
export interface ParsedPlaylist {
  name: string;
  source: string;
  tracks: PlaylistTrack[];
  /** Number of tracks actually returned by GoMusic. */
  songsCount: number;
  /** Largest total reported by the upstream platform. */
  totalCount: number;
  complete: boolean;
  warnings: string[];
  /** The public share link (or Kugou code) the user submitted. */
  requestedUrl: string;
  /** ISO timestamp of parsing. */
  fetchedAt: string;
  /** Defaults to GoMusic for older callers; built-in NetEase sets its own. */
  engine?: PlaylistEngine;
}

export interface ArtistCount {
  name: string;
  count: number;
}

/**
 * The deterministic slice of a playlist that is sent to the LLM.
 * Keeping this separate from the playlist makes sampling transparent and
 * lets the report ground every cited track against the exact input.
 */
export interface AnalysisInput {
  playlist: ParsedPlaylist;
  /** Tracks selected for analysis, in original playlist order. */
  tracks: PlaylistTrack[];
  /** 1-based positions of `tracks` within the full playlist. */
  originalIndices: number[];
  sampled: boolean;
  totalArtistCount: number;
  topArtists: ArtistCount[];
}
