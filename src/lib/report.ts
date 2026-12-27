import { jsonrepair } from 'jsonrepair';
import type {
  AestheticProfile,
  AestheticReport,
  ChartPoint,
  HiddenPattern,
  RawReportPayload,
  ReportBlindSpot,
  ReportChapter,
  ReportChart,
  ReportCharts,
  ReportDimension,
  ReportGenreAnalysis,
  ReportGenreHierarchy,
  ReportHighlight,
  ReportObservation,
  ReportOverview,
  ReportTension,
  ReportTrack,
  ResolveContext,
  TasteTier,
  TastedEvidence,
} from '../types/report';
import type { PlaylistTrack } from '../types/playlist';
import { AppError, truncateTechnical } from './errors';
import { normalizeWhitespace } from './format';

type UnknownRecord = Record<string, unknown>;

export interface NormalizeResult {
  report: AestheticReport;
  /** Track references the model invented or numbered incorrectly. */
  droppedRefs: number;
}

function asRecord(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, fallback: string, maxLength: number): string {
  const result = typeof value === 'string' ? normalizeWhitespace(value) : '';
  return (result || fallback).slice(0, maxLength);
}

function clampScore(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function looksLikeReport(value: unknown): value is UnknownRecord {
  return Boolean(asRecord(value));
}

function reportFormatError(detail: string, technical?: string): AppError {
  return new AppError({
    code: 'report-format',
    title: '模型交回的稿子格式不对',
    detail,
    hint: '通常是输出被截断，或模型没有严格按 JSON 合同作答。请重试一次；如果反复出现，换一个更擅长结构化输出的模型。',
    stage: 'format',
    technical: technical ? truncateTechnical(technical, 900) : undefined,
    retryable: true,
  });
}

/**
 * Find the first balanced JSON object in a string, respecting strings and
 * escapes. This avoids being tricked by braces in prose or track titles.
 */
export function findJsonObjectSpan(input: string): string | null {
  const start = input.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < input.length; index += 1) {
    const char = input[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return input.slice(start, index + 1);
    }
  }
  return null;
}

/**
 * Turn the model's text into a plain object. Accepts fenced JSON, a short
 * preamble, and common JSON slips (trailing commas, smart quotes, unescaped
 * newlines) via jsonrepair.
 */
export function parseRawReport(input: string): RawReportPayload {
  if (typeof input !== 'string' || !input.trim()) {
    throw reportFormatError('模型返回了空内容，无法读取报告。');
  }
  let source = input.replace(/^\uFEFF/, '').trim();

  const fence = source.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence && fence[1] && fence[1].includes('{')) {
    source = fence[1].trim();
  }

  const span = findJsonObjectSpan(source);
  const candidates = [
    ...new Set(
      [span, source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1)].filter(Boolean) as string[],
    ),
  ];

  let lastError = '';
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (looksLikeReport(parsed)) return parsed as RawReportPayload;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      try {
        const repaired = jsonrepair(candidate);
        const parsed = JSON.parse(repaired);
        if (looksLikeReport(parsed)) return parsed as RawReportPayload;
      } catch (repairError) {
        lastError = repairError instanceof Error ? repairError.message : String(repairError);
      }
    }
  }

  throw reportFormatError(
    '模型输出不是可解析的 JSON 报告，可能是 JSON 被截断、包含未转义字符，或夹带了说明文字。',
    `解析错误：${lastError}\n输出片段：${input.slice(0, 500)}`,
  );
}

/** Largest-remainder rounding so integer shares always total 100. */
export function rebalanceShares(values: number[]): number[] {
  if (values.length === 0) return [];
  const positive = values.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
  const total = positive.reduce((sum, value) => sum + value, 0);
  const raw =
    total > 0
      ? positive.map((value) => (value / total) * 100)
      : positive.map(() => 100 / positive.length);
  const floored = raw.map((value) => Math.floor(value));
  let remaining = 100 - floored.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < order.length && remaining > 0; i += 1) {
    floored[order[i].index] += 1;
    remaining -= 1;
  }
  if (remaining > 0) {
    const largest = floored.indexOf(Math.max(...floored));
    floored[largest] += remaining;
  }
  return floored;
}

function normalizeKeywords(value: unknown): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of asArray(value)) {
    const keyword = text(item, '', 18).replace(/^[#＃]+/, '');
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    result.push(keyword);
    if (result.length >= 6) break;
  }
  return result.length > 0 ? result : ['音乐画像'];
}

// ---------- Grounding ----------

interface GroundingIndex {
  tracks: PlaylistTrack[];
  originalIndices: number[];
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function extractTrackNumber(record: UnknownRecord): number | null {
  const raw = record.track ?? record.trackNo ?? record.track_number ?? record.index ?? record.no;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim().replace(/^#/, ''));
    if (Number.isFinite(parsed)) return Math.round(parsed);
  }
  return null;
}

function resolveTrackReference(
  record: UnknownRecord,
  grounding: GroundingIndex,
): { track: ReportTrack; analysisIndex: number } | null {
  const number = extractTrackNumber(record);
  let index =
    number !== null && Number.isInteger(number) && number >= 1 && number <= grounding.tracks.length
      ? number
      : null;

  // Tolerate a title in place of a number; the returned metadata is always real input.
  if (index === null) {
    const title = text(record.title ?? record.song ?? record.name, '', 200);
    if (title) {
      const target = normalizeForMatch(title);
      if (target) {
        const found = grounding.tracks.findIndex(
          (track) => normalizeForMatch(track.title) === target,
        );
        if (found !== -1) index = found + 1;
      }
    }
  }
  if (index === null) return null;
  const original = grounding.tracks[index - 1];
  if (!original) return null;
  return {
    analysisIndex: index,
    track: {
      title: original.title,
      artists: [...original.artists],
      sourceIndex: grounding.originalIndices[index - 1] ?? index,
      analysisIndex: index,
    },
  };
}

function resolveNumber(value: unknown, grounding: GroundingIndex): ReportTrack | null {
  const resolved = resolveTrackReference({ track: value }, grounding);
  return resolved?.track ?? null;
}

interface EvidenceResult {
  items: TastedEvidence[];
  dropped: number;
}

function normalizeEvidence(
  value: unknown,
  grounding: GroundingIndex,
  max: number,
): EvidenceResult {
  const items: TastedEvidence[] = [];
  const seen = new Set<number>();
  let dropped = 0;
  for (const raw of asArray(value)) {
    let resolved: { track: ReportTrack; analysisIndex: number } | null = null;
    let note = '';
    const record = asRecord(raw);
    if (record) {
      resolved = resolveTrackReference(record, grounding);
      note = text(record.note ?? record.reason ?? record.why, '', 160);
    } else if (typeof raw === 'number' || typeof raw === 'string') {
      resolved = resolveTrackReference({ track: raw }, grounding);
    }
    if (!resolved) {
      dropped += 1;
      continue;
    }
    if (seen.has(resolved.analysisIndex)) continue;
    seen.add(resolved.analysisIndex);
    items.push({ track: resolved.track, note });
    if (items.length >= max) break;
  }
  return { items, dropped };
}

// ---------- Charts ----------

function meaningfulTitle(value: unknown, fallback: string): string {
  return text(value, fallback, 30) || fallback;
}

function normalizePoints(value: unknown, max = 10): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const label = text(record.label ?? record.name, '', 24);
    const number = Number(record.value ?? record.count ?? record.score);
    if (!label || !Number.isFinite(number) || number < 0) continue;
    const point: ChartPoint = { label, value: Math.round(number * 100) / 100 };
    const percentage = Number(record.percentage ?? record.share ?? record.percent);
    if (Number.isFinite(percentage) && percentage >= 0) {
      point.percentage = Math.round(percentage * 10) / 10;
    }
    if (points.some((item) => item.label === label)) continue;
    points.push(point);
    if (points.length >= max) break;
  }
  return points;
}

function normalizeChart(
  value: unknown,
  fallback: { title: string; unit?: string; data?: ChartPoint[]; insight?: string },
): ReportChart {
  const record = asRecord(value) ?? {};
  return {
    title: meaningfulTitle(record.title, fallback.title),
    unit: text(record.unit, fallback.unit ?? '', 8) || undefined,
    data: fallback.data ?? normalizePoints(record.data),
    insight: text(record.insight ?? record.note, fallback.insight ?? '', 220),
  };
}

function normalizeHierarchy(value: unknown): ReportGenreHierarchy {
  const record = asRecord(value) ?? {};
  const data: ReportGenreHierarchy['data'] = [];
  for (const raw of asArray(record.data)) {
    const parent = asRecord(raw);
    if (!parent) continue;
    const label = text(parent.parent ?? parent.label ?? parent.genre, '', 24);
    if (!label) continue;
    const children: Array<{ label: string; value: number }> = [];
    for (const rawChild of asArray(parent.children)) {
      const child = asRecord(rawChild);
      if (!child) continue;
      const childLabel = text(child.label ?? child.name, '', 24);
      const count = Number(child.value ?? child.count);
      if (!childLabel || !Number.isFinite(count) || count <= 0) continue;
      children.push({ label: childLabel, value: Math.round(count) });
      if (children.length >= 8) break;
    }
    if (children.length > 0) data.push({ parent: label, children });
    if (data.length >= 6) break;
  }
  return {
    title: meaningfulTitle(record.title, '流派层级'),
    data,
  };
}

function buildCharts(
  raw: UnknownRecord,
  context: ResolveContext,
): ReportCharts {
  const brief = context.dataBrief;
  const rawCharts = asRecord(raw.charts) ?? {};

  let decadeData: ChartPoint[] | undefined;
  let decadeInsight: string | undefined;
  if (brief?.year) {
    decadeData = brief.year.decades.map((item) => ({
      label: item.label,
      value: item.count,
      percentage: item.percent,
    }));
    decadeInsight = brief.year.topDecade
      ? `最集中的年代是 ${brief.year.topDecade.label}，占可辨年份曲目的 ${brief.year.topDecade.share}%；近五年占 ${brief.year.recentShare}%。`
      : '';
  } else {
    decadeData = [];
    decadeInsight = '歌单来源没有提供发行年份，因此不生成年代分布，也不推断复古或当代取向。';
  }

  let artistData: ChartPoint[] | undefined;
  let artistInsight: string | undefined;
  if (brief) {
    artistData = brief.artists.top.map((item) => ({ label: item.name, value: item.count }));
    artistInsight =
      artistData.length > 0
        ? `重复艺人中，${artistData[0].label} 出现最多（${artistData[0].value} 首）；重复艺人合计覆盖 ${brief.artists.repeatedArtistTrackShare}% 的曲目。`
        : '没有重复出现的艺人，歌单更像一次分散的探索。';
  }

  const rawGenres = normalizeChart(rawCharts.genres, {
    title: '主要流派',
    unit: '首',
    insight: '模型没有给出可用的流派归类。',
  });
  if (rawGenres.data.length > 0) {
    const values = rawGenres.data.map((point) => point.value);
    const shares = rebalanceShares(values);
    rawGenres.data = rawGenres.data.map((point, index) => ({
      ...point,
      percentage: shares[index],
    }));
  }

  const decades = normalizeChart(rawCharts.decades, {
      title: '年代分布',
      unit: '首',
      data: decadeData,
      insight: decadeInsight,
    });
  if (decadeInsight) decades.insight = decadeInsight;
  const artists = normalizeChart(rawCharts.artists, {
      title: '重复艺人',
      unit: '首',
      data: artistData,
      insight: artistInsight,
    });
  if (artistInsight) artists.insight = artistInsight;

  return {
    decades,
    genres: rawGenres,
    genreHierarchy: normalizeHierarchy(rawCharts.genreHierarchy),
    languages: normalizeChart(rawCharts.languages, {
      title: '语种分布',
      unit: '首',
      insight: '模型没有给出可用的语种判断。',
    }),
    artists,
  };
}

// ---------- Text modules ----------

function normalizeOverview(value: unknown, context: ResolveContext): ReportOverview {
  const record = asRecord(value) ?? {};
  const observations: ReportObservation[] = [];
  for (const raw of asArray(record.observations)) {
    const item = asRecord(raw);
    if (!item) continue;
    const label = text(item.label, '', 18);
    const fact = text(item.value, '', 120);
    const interpretation = text(item.interpretation ?? item.meaning, '', 180);
    if (!label || !fact) continue;
    observations.push({ label, value: fact, interpretation });
    if (observations.length >= 5) break;
  }
  if (observations.length < 3) {
    const brief = context.dataBrief;
    const fallback: ReportObservation[] = [];
    if (brief?.year?.topDecade) {
      fallback.push({
        label: '年代底色',
        value: `最集中的年代是 ${brief.year.topDecade.label}（${brief.year.topDecade.share}%）`,
        interpretation: '年代集中度是判断复古或当代取向的第一条线索，具体意义还要结合曲目与声音质地来读。',
      });
    }
    if (brief && brief.artists.top.length > 0) {
      fallback.push({
        label: '艺人集中度',
        value: `${brief.artists.top[0].name} 出现最多（${brief.artists.top[0].count} 首）`,
        interpretation: '重复艺人可能意味着谱系式的纵深，也可能是熟悉的安全区；正文会进一步区分。',
      });
    }
    if (brief?.albums) {
      fallback.push({
        label: '专辑集中度',
        value: `重复专辑覆盖 ${brief.albums.repeatedAlbumTrackShare}% 的可辨曲目`,
        interpretation: '围绕完整专辑或固定演奏阵容反复选择，是作品型聆听的一个线索。',
      });
    }
    for (const item of fallback) {
      if (observations.length >= 3) break;
      if (!observations.some((existing) => existing.label === item.label)) observations.push(item);
    }
  }
  if (observations.length === 0) {
    observations.push({
      label: '曲目构成',
      value: `${context.totalTracks} 首`,
      interpretation: '模型没有补充更多观察；请把它视为一份尚待展开的初稿。',
    });
  }
  return {
    summary: text(
      record.summary,
      '这份报告从歌单的年代、艺人、专辑与曲目线索出发，尝试勾勒一套属于你的音乐审美偏好。',
      240,
    ),
    observations,
  };
}

function normalizeGenreAnalysis(value: unknown, charts: ReportCharts): ReportGenreAnalysis[] {
  const result: ReportGenreAnalysis[] = [];
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const genre = text(record.genre ?? record.label, '', 32);
    if (!genre) continue;
    const artists: string[] = [];
    for (const item of asArray(record.representativeArtists)) {
      const name = text(item, '', 60);
      if (name && !artists.includes(name)) artists.push(name);
      if (artists.length >= 8) break;
    }
    const characteristics: string[] = [];
    for (const item of asArray(record.characteristics)) {
      const feature = text(item, '', 48);
      if (feature) characteristics.push(feature);
      if (characteristics.length >= 5) break;
    }
    result.push({
      genre,
      description: text(record.description, '', 280),
      representativeArtists: artists,
      characteristics,
      role: text(record.role, '延伸趣味', 12),
    });
    if (result.length >= 8) break;
  }
  if (result.length > 0) return result;
  // Resilience: if the model omitted genreAnalysis, derive a minimal version
  // from its own primary-genre chart instead of leaving a dead section.
  return charts.genres.data.slice(0, 6).map((point, index) => ({
    genre: point.label,
    description: '',
    representativeArtists: [],
    characteristics: [],
    role: index === 0 ? '核心趣味' : '延伸趣味',
  }));
}

function normalizeDimensions(value: unknown): ReportDimension[] {
  const result: ReportDimension[] = [];
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const label = text(record.label ?? record.name, '', 18);
    const score = clampScore(record.score);
    if (!label || score === null) continue;
    const rawEvidence = record.evidence;
    const evidence = Array.isArray(rawEvidence)
      ? rawEvidence.map((item) => text(item, '', 80)).filter(Boolean).join('；')
      : text(rawEvidence, '', 180);
    result.push({
      label,
      score,
      description: text(record.description ?? record.note, '', 120),
      evidence,
    });
    if (result.length >= 8) break;
  }
  return result;
}

function normalizeTasteTier(
  value: unknown,
  fallbackTitle: string,
  grounding: GroundingIndex,
): { tier: TasteTier; dropped: number } {
  const record = asRecord(value) ?? {};
  const evidence = normalizeEvidence(record.evidence, grounding, 4);
  return {
    tier: {
      title: text(record.title, fallbackTitle, 20),
      description: text(record.description, '', 320),
      evidence: evidence.items,
    },
    dropped: evidence.dropped,
  };
}

function normalizeHiddenPatterns(
  value: unknown,
  grounding: GroundingIndex,
): { items: HiddenPattern[]; dropped: number } {
  const items: HiddenPattern[] = [];
  let dropped = 0;
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const title = text(record.title, '', 30);
    const description = text(record.description, '', 300);
    if (!title || !description) continue;
    const evidence = normalizeEvidence(record.evidence, grounding, 4);
    dropped += evidence.dropped;
    items.push({
      title,
      confidence: text(record.confidence, '中', 4) === '高' ? '高' : '中',
      description,
      evidence: evidence.items,
      boundary: text(record.boundary, '', 180),
    });
    if (items.length >= 4) break;
  }
  return { items, dropped };
}

function normalizeTensions(
  value: unknown,
  grounding: GroundingIndex,
): { items: ReportTension[]; dropped: number } {
  const items: ReportTension[] = [];
  let dropped = 0;
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const left = text(record.left, '', 24);
    const right = text(record.right, '', 24);
    const description = text(record.description ?? record.insight, '', 220);
    if (!left || !right || !description) continue;
    const tracks: ReportTrack[] = [];
    const seen = new Set<number>();
    for (const value of asArray(record.evidence)) {
      const track =
        asRecord(value) !== null
          ? resolveTrackReference(asRecord(value) as UnknownRecord, grounding)?.track ?? null
          : resolveNumber(value, grounding);
      if (!track) {
        dropped += 1;
        continue;
      }
      if (seen.has(track.analysisIndex)) continue;
      seen.add(track.analysisIndex);
      tracks.push(track);
      if (tracks.length >= 4) break;
    }
    items.push({ left, right, description, evidence: tracks });
    if (items.length >= 4) break;
  }
  return { items, dropped };
}

function normalizeChapters(
  value: unknown,
  grounding: GroundingIndex,
): { chapters: ReportChapter[]; dropped: number } {
  const chapters: ReportChapter[] = [];
  let dropped = 0;
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const title = text(record.title, '', 48);
    const subtitle = text(record.subtitle ?? record.phase, '', 48);
    const summary = text(record.summary ?? record.description, '', 640);
    if (!title && !summary) continue;
    const evidence = normalizeEvidence(record.evidence, grounding, 2);
    dropped += evidence.dropped;
    chapters.push({
      title: title || '未命名章节',
      subtitle,
      summary,
      evidence: evidence.items,
    });
    if (chapters.length >= 5) break;
  }
  return { chapters, dropped };
}

function normalizeHighlights(
  value: unknown,
  grounding: GroundingIndex,
): { highlights: ReportHighlight[]; dropped: number } {
  const highlights: ReportHighlight[] = [];
  const seen = new Set<number>();
  let dropped = 0;
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const resolved = resolveTrackReference(record, grounding);
    if (!resolved) {
      dropped += 1;
      continue;
    }
    if (seen.has(resolved.analysisIndex)) continue;
    seen.add(resolved.analysisIndex);
    highlights.push({
      track: resolved.track,
      title: text(record.title ?? record.label, '', 32),
      reason: text(record.reason ?? record.note, '', 200),
    });
    if (highlights.length >= 3) break;
  }
  return { highlights, dropped };
}

function normalizeBlindSpots(value: unknown): ReportBlindSpot[] {
  const result: ReportBlindSpot[] = [];
  for (const raw of asArray(value)) {
    const record = asRecord(raw);
    if (!record) continue;
    const title = text(record.title, '', 32);
    const description = text(record.description ?? record.note, '', 220);
    if (!title || !description) continue;
    result.push({
      title,
      description,
      entry: text(record.entry ?? record.try, '', 100),
    });
    if (result.length >= 3) break;
  }
  return result;
}

/**
 * Validate a decoded model response, drop ungrounded references and produce
 * the fully resolvable report model used by the UI and exports.
 */
export function normalizeReport(rawInput: unknown, context: ResolveContext): NormalizeResult {
  if (!looksLikeReport(rawInput)) {
    throw reportFormatError('模型输出的不是一个 JSON 对象。');
  }
  const raw = rawInput;
  const rawMeta = asRecord(raw.meta) ?? {};
  const grounding: GroundingIndex = {
    tracks: context.analysisTracks,
    originalIndices: context.originalIndices,
  };
  if (grounding.tracks.length === 0) {
    throw reportFormatError('没有可用于校对引用曲目的歌单数据。');
  }

  const charts = buildCharts(raw, context);
  const overview = normalizeOverview(raw.overview, context);
  const genreAnalysis = normalizeGenreAnalysis(raw.genreAnalysis, charts);
  const dimensions = normalizeDimensions(asRecord(raw.aestheticProfile)?.dimensions);
  if (dimensions.length < 3) {
    throw reportFormatError('报告缺少足够的「审美维度」（至少需要 3 个可读的维度评分）。');
  }

  let droppedRefs = 0;
  const chapterResult = normalizeChapters(raw.chapters, grounding);
  droppedRefs += chapterResult.dropped;
  if (chapterResult.chapters.length < 2) {
    throw reportFormatError('报告缺少完整的章节（至少需要 2 章）。');
  }
  const highlightResult = normalizeHighlights(raw.highlights, grounding);
  droppedRefs += highlightResult.dropped;
  const hiddenResult = normalizeHiddenPatterns(raw.hiddenPatterns, grounding);
  droppedRefs += hiddenResult.dropped;
  const tensionResult = normalizeTensions(raw.tensions, grounding);
  droppedRefs += tensionResult.dropped;
  const blindSpots = normalizeBlindSpots(raw.blindSpots);

  const rawProfile = asRecord(raw.aestheticProfile) ?? {};
  const core = normalizeTasteTier(rawProfile.coreTaste, '核心趣味', grounding);
  const extended = normalizeTasteTier(rawProfile.extendedTaste, '延伸趣味', grounding);
  const independent = normalizeTasteTier(rawProfile.independentTaste, '独立趣味', grounding);
  droppedRefs += core.dropped + extended.dropped + independent.dropped;

  // Fallback evidence keeps the three taste tiers readable even if a model
  // omitted their references. It is always grounded in real chapter evidence.
  const fallbackEvidence = chapterResult.chapters
    .flatMap((chapter) => chapter.evidence)
    .slice(0, 4);
  const ensureEvidence = (tier: TasteTier): TasteTier =>
    tier.evidence.length > 0 ? tier : { ...tier, evidence: fallbackEvidence.slice(0, 3) };
  const aestheticProfile: AestheticProfile = {
    dimensions,
    coreTaste: ensureEvidence(core.tier),
    extendedTaste: ensureEvidence(extended.tier),
    independentTaste: ensureEvidence(independent.tier),
  };

  let highlights = highlightResult.highlights;
  if (highlights.length === 0) {
    const seen = new Set<number>();
    for (const chapter of chapterResult.chapters) {
      for (const evidence of chapter.evidence) {
        if (seen.has(evidence.track.analysisIndex)) continue;
        seen.add(evidence.track.analysisIndex);
        highlights.push({
          track: evidence.track,
          title: '',
          reason: evidence.note || '它是这张歌单里值得停下来的一个坐标。',
        });
        if (highlights.length >= 3) break;
      }
      if (highlights.length >= 3) break;
    }
  }

  const rawClosing = asRecord(raw.closing) ?? {};
  const essence = text(
    rawMeta.essence,
    '这份歌单里有一些反复出现的偏好，也有一些尚未说破的审美暗流。',
    160,
  );
  const closing = {
    statement: text(rawClosing.statement, essence, 140),
    question: text(rawClosing.question, '下一次，你想把哪一首歌放进这份歌单？', 90),
  };
  const fallbackReview = [closing.statement, chapterResult.chapters[0]?.summary]
    .filter(Boolean)
    .join(' ');
  const finalReview = text(
    raw.finalReview ?? raw.editorialReview ?? raw.review ?? raw.closingReview,
    fallbackReview,
    1800,
  );

  const brief = context.dataBrief;
  const artistCount =
    brief?.artists.uniqueArtists ??
    (Number.isFinite(Number(rawMeta.artistCount)) ? Math.max(0, Math.round(Number(rawMeta.artistCount))) : 0);
  const yearRange =
    brief?.year ? `${brief.year.min}–${brief.year.max}` : '未知';
  const medianYear = brief?.year?.median ?? 0;

  const report: AestheticReport = {
    meta: {
      title: text(rawMeta.title, '未命名的审美画像', 40),
      subtitle: text(rawMeta.subtitle, '一份关于你的音乐审美侧写', 90),
      archetype: text(rawMeta.archetype, '尚未命名的听者', 24),
      archetypeEn: text(rawMeta.archetypeEn, 'The Listener', 42),
      essence,
      keywords: normalizeKeywords(rawMeta.keywords),
      trackCount: context.totalTracks,
      artistCount,
      yearRange,
      medianYear,
      lens: context.lens,
      generatedAt: context.generatedAt,
      model: context.model,
      playlistName: context.playlistName,
      playlistSource: context.playlistSource,
      playlistUrl: context.playlistUrl,
      totalTracks: context.totalTracks,
      upstreamTotal: context.upstreamTotal,
      analyzedTracks: grounding.tracks.length,
      complete: context.complete,
      warnings: [...context.warnings],
      sampled: context.sampled,
      isDemo: context.isDemo ?? false,
      engine: context.engine ?? 'gomusic',
      dataBrief: brief,
    },
    overview,
    charts,
    genreAnalysis,
    aestheticProfile,
    hiddenPatterns: hiddenResult.items,
    tensions: tensionResult.items,
    chapters: chapterResult.chapters.slice(0, 4),
    highlights,
    blindSpots,
    closing,
    finalReview,
  };

  return { report, droppedRefs };
}

/** Parse model text, validate it, and ground track references against input tracks. */
export function buildReportFromText(input: string, context: ResolveContext): NormalizeResult {
  return normalizeReport(parseRawReport(input), context);
}
