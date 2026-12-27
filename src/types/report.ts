import type { PlaylistBrief, PlaylistEngine, PlaylistTrack } from './playlist';

export type ReportLens = 'balanced' | 'sound' | 'emotion' | 'culture';

/** The model's JSON follows the public contract in the system prompt. */
export type RawReportPayload = Record<string, unknown>;

/** A track reference resolved against the numbered list the model received. */
export interface ReportTrack {
  title: string;
  artists: string[];
  /** 1-based position in the full playlist. */
  sourceIndex: number;
  /** 1-based position in the analysis input the model saw. */
  analysisIndex: number;
}

export interface ReportObservation {
  label: string;
  value: string;
  interpretation: string;
}

export interface ReportOverview {
  summary: string;
  observations: ReportObservation[];
}

export interface ChartPoint {
  label: string;
  value: number;
  /** Only used by the mutually-exclusive primary genre chart. */
  percentage?: number;
}

export interface ReportChart {
  title: string;
  unit?: string;
  data: ChartPoint[];
  insight: string;
}

export interface ReportGenreHierarchy {
  title: string;
  data: Array<{
    parent: string;
    children: Array<{ label: string; value: number }>;
  }>;
}

export interface ReportCharts {
  decades: ReportChart;
  genres: ReportChart;
  genreHierarchy: ReportGenreHierarchy;
  languages: ReportChart;
  artists: ReportChart;
}

export interface ReportGenreAnalysis {
  genre: string;
  description: string;
  representativeArtists: string[];
  characteristics: string[];
  role: string;
}

export interface ReportDimension {
  label: string;
  /** 0–100 evidence strength, not a measure of taste quality. */
  score: number;
  description: string;
  evidence: string;
}

export interface TastedEvidence {
  track: ReportTrack;
  note: string;
}

export interface TasteTier {
  title: string;
  description: string;
  evidence: TastedEvidence[];
}

export interface AestheticProfile {
  dimensions: ReportDimension[];
  coreTaste: TasteTier;
  extendedTaste: TasteTier;
  independentTaste: TasteTier;
}

export interface HiddenPattern {
  title: string;
  confidence: '高' | '中';
  description: string;
  evidence: TastedEvidence[];
  boundary: string;
}

export interface ReportTension {
  left: string;
  right: string;
  description: string;
  evidence: ReportTrack[];
}

export interface ReportChapter {
  title: string;
  subtitle: string;
  summary: string;
  evidence: TastedEvidence[];
}

export interface ReportHighlight {
  track: ReportTrack;
  title: string;
  reason: string;
}

export interface ReportBlindSpot {
  title: string;
  description: string;
  entry: string;
}

export interface ReportClosing {
  statement: string;
  question: string;
}

export interface ReportMeta {
  /** Model-authored, per the public contract. */
  title: string;
  subtitle: string;
  archetype: string;
  archetypeEn: string;
  essence: string;
  keywords: string[];
  trackCount: number;
  artistCount: number;
  yearRange: string;
  medianYear: number;

  /** Internal provenance — never requested from the model. */
  lens: ReportLens;
  generatedAt: string;
  model: string;
  playlistName: string;
  playlistSource: string;
  playlistUrl?: string;
  totalTracks: number;
  upstreamTotal: number;
  analyzedTracks: number;
  complete: boolean;
  warnings: string[];
  sampled: boolean;
  isDemo: boolean;
  engine?: PlaylistEngine;
  dataBrief?: PlaylistBrief;
}

/** A fully validated, grounded report ready to render and persist. */
export interface AestheticReport {
  meta: ReportMeta;
  overview: ReportOverview;
  charts: ReportCharts;
  genreAnalysis: ReportGenreAnalysis[];
  aestheticProfile: AestheticProfile;
  hiddenPatterns: HiddenPattern[];
  tensions: ReportTension[];
  chapters: ReportChapter[];
  highlights: ReportHighlight[];
  blindSpots: ReportBlindSpot[];
  closing: ReportClosing;
  /** A long, unbroken editorial judgment placed at the end of the report. */
  finalReview: string;
}

export interface ResolveContext {
  lens: ReportLens;
  model: string;
  generatedAt: string;
  playlistName: string;
  playlistSource: string;
  playlistUrl?: string;
  totalTracks: number;
  upstreamTotal: number;
  complete: boolean;
  warnings: string[];
  sampled: boolean;
  /** Playlist tracks in the same order as the numbered LLM input. */
  analysisTracks: PlaylistTrack[];
  /** 1-based original playlist positions for each analysis track. */
  originalIndices: number[];
  isDemo?: boolean;
  engine?: PlaylistEngine;
  dataBrief?: PlaylistBrief;
}
