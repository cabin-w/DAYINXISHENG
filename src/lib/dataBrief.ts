import type { ParsedPlaylist, PlaylistBrief, PlaylistTrack } from '../types/playlist';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function yearOf(track: PlaylistTrack): number | null {
  return typeof track.year === 'number' && Number.isFinite(track.year) ? track.year : null;
}

function artistCountsOf(tracks: PlaylistTrack[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    const seen = new Set<string>();
    for (const raw of track.artists) {
      const name = raw.trim();
      const key = name.toLocaleLowerCase('zh-CN');
      if (!name || seen.has(key)) continue;
      seen.add(key);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Factual evidence for an AESTHETIC PORTRAIT.
 *
 * Deliberately not a timeline: we do not score opening vs closing or assume
 * any direction. The numbers below describe what is listened to, how
 * concentrated the taste is, and which artists / records / eras recur. The
 * model turns them into preferences, depth and undercurrents.
 */
export function buildPlaylistBrief(playlist: ParsedPlaylist): PlaylistBrief {
  const tracks = playlist.tracks;
  const totalTracks = tracks.length;
  const years = tracks.map(yearOf).filter((year): year is number => year !== null);
  const known = years.length;
  const hasYear = known >= Math.min(5, totalTracks) && known >= totalTracks * 0.3;

  let year: PlaylistBrief['year'] = null;
  if (hasYear) {
    const min = Math.min(...years);
    const max = Math.max(...years);
    const recentFrom = max - 4;
    const recentCount = years.filter((value) => value >= recentFrom).length;
    const decadeMap = new Map<number, number>();
    for (const value of years) {
      const decade = Math.floor(value / 10) * 10;
      decadeMap.set(decade, (decadeMap.get(decade) ?? 0) + 1);
    }
    const decades = [...decadeMap.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([decade, count]) => ({
        label: `${decade}s`,
        count,
        percent: percent(count, known),
      }));
    const topDecadeEntry = [...decades].sort((a, b) => b.count - a.count)[0] ?? null;
    year = {
      known,
      min,
      max,
      median: median(years),
      decades,
      recentFrom,
      recentCount,
      recentShare: percent(recentCount, known),
      earlierCount: known - recentCount,
      topDecade: topDecadeEntry
        ? { label: topDecadeEntry.label, count: topDecadeEntry.count, share: topDecadeEntry.percent }
        : null,
      span: max - min,
    };
  }

  const artistCounts = artistCountsOf(tracks);
  const repeated = new Set(
    [...artistCounts.entries()].filter(([, count]) => count >= 2).map(([name]) => name),
  );
  const sortedArtists = [...artistCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'),
  );
  const appearances = [...artistCounts.values()].reduce((sum, count) => sum + count, 0);
  const topEntries = sortedArtists
    .filter(([, count]) => count >= 2)
    .slice(0, 8)
    .map(([name, count]) => ({ name, count, share: percent(count, appearances) }));
  const topNames = new Set(sortedArtists.slice(0, 5).map(([name]) => name));
  const hasRepeatedOnTrack = (track: PlaylistTrack): boolean =>
    track.artists.some((raw) => repeated.has(raw.trim()));
  const hasTopFiveOnTrack = (track: PlaylistTrack): boolean =>
    track.artists.some((raw) => topNames.has(raw.trim()));
  const topArtistName = sortedArtists[0]?.[0];
  const topArtistTrackCount = topArtistName ? (artistCounts.get(topArtistName) ?? 0) : 0;

  const artists: PlaylistBrief['artists'] = {
    totalAppearances: appearances,
    uniqueArtists: artistCounts.size,
    repeatedArtists: repeated.size,
    top: topEntries,
    topShare: percent(
      topEntries.reduce((sum, item) => sum + item.count, 0),
      appearances,
    ),
    topArtistTrackShare: percent(topArtistTrackCount, totalTracks),
    topFiveTrackShare: percent(tracks.filter(hasTopFiveOnTrack).length, totalTracks),
    repeatedArtistTrackShare: percent(tracks.filter(hasRepeatedOnTrack).length, totalTracks),
  };

  // Album / record concentration is only available when the source provides
  // album names (built-in NetEase does; a default GoMusic TXT does not).
  const albumCounts = new Map<string, number>();
  for (const track of tracks) {
    const album = track.album?.trim();
    if (!album) continue;
    albumCounts.set(album, (albumCounts.get(album) ?? 0) + 1);
  }
  let albums: PlaylistBrief['albums'] = null;
  if (albumCounts.size > 0) {
    const knownTracks = [...albumCounts.values()].reduce((sum, count) => sum + count, 0);
    const sortedAlbums = [...albumCounts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'),
    );
    const repeatedAlbumCount = sortedAlbums.filter(([, count]) => count >= 2).length;
    const repeatedAlbumTracks = sortedAlbums
      .filter(([, count]) => count >= 2)
      .reduce((sum, [, count]) => sum + count, 0);
    albums = {
      knownTracks,
      uniqueAlbums: albumCounts.size,
      repeatedAlbums: repeatedAlbumCount,
      top: sortedAlbums
        .filter(([, count]) => count >= 2)
        .slice(0, 6)
        .map(([name, count]) => ({ name, count })),
      repeatedAlbumTrackShare: percent(repeatedAlbumTracks, knownTracks),
      topAlbumShare: percent(sortedAlbums[0]?.[1] ?? 0, knownTracks),
    };
  }

  return { totalTracks, year, artists, albums };
}

/**
 * Plain-text version injected into the model's user message. It marks the
 * boundary explicitly: these are preference clues, not a chronology.
 */
export function briefToPromptText(brief: PlaylistBrief): string {
  const lines: string[] = [];
  lines.push('【歌单数据底稿｜前端从全量曲目统计的偏好证据，不是要照抄的结论】');
  lines.push(`- 曲目总数：${brief.totalTracks} 首。`);
  if (brief.year) {
    const y = brief.year;
    lines.push(
      `- 年份：${y.known} 首可辨发行年（占全部 ${percent(y.known, brief.totalTracks)}%），范围 ${y.min}–${y.max}，中位 ${y.median} 年，跨度 ${y.span} 年。`,
    );
    lines.push(
      `- 年代分布（按可辨年份计）：${y.decades.map((item) => `${item.label} ${item.count} 首 ${item.percent}%`).join(' / ')}。`,
    );
    lines.push(
      `- 年代倾向：以歌单最新年份 ${y.max} 为基准，近五年（${y.recentFrom}–${y.max}）${y.recentCount} 首，占可辨年份的 ${y.recentShare}%；更早 ${y.earlierCount} 首。${y.topDecade ? `最集中的年代是 ${y.topDecade.label}（${y.topDecade.count} 首，占 ${y.topDecade.share}%）。` : ''}`,
    );
  } else {
    lines.push('- 年份：这份来源没有提供发行年份，无法统计年代分布与年代倾向；不要编造具体年份、年代或「复古/当代」的确定结论，只能从可见的艺人、标题与专辑线索分析。');
  }
  const a = brief.artists;
  lines.push(
    `- 重复艺人与谱系：共 ${a.uniqueArtists} 位艺人、${a.totalAppearances} 次艺人署名；${a.repeatedArtists} 位出现 ≥2 次。${a.top.length > 0 ? `出现最多：${a.top.map((item) => `${item.name} ${item.count} 首`).join('、')}；前 ${a.top.length} 位占全部署名的 ${a.topShare}%。` : '没有重复出现的艺人。'}`,
  );
  lines.push(
    `- 艺人集中度：出现最多的艺人覆盖 ${a.topArtistTrackShare}% 的曲目；前 5 位重复艺人合计覆盖 ${a.topFiveTrackShare}% 的曲目；至少含一位重复艺人的曲目占 ${a.repeatedArtistTrackShare}%。这些是「核心趣味 / 外围试探」的线索，不是结论。`,
  );
  if (brief.albums) {
    const al = brief.albums;
    lines.push(
      `- 专辑 / 作品集中度：有专辑信息的 ${al.knownTracks} 首，涉及 ${al.uniqueAlbums} 张专辑；${al.repeatedAlbums} 张重复出现。重复专辑覆盖 ${al.repeatedAlbumTrackShare}% 的可辨曲目；出现最多的专辑覆盖 ${al.topAlbumShare}%。${al.top.length > 0 ? `出现最多的专辑：${al.top.map((item) => `${item.name} ${item.count} 首`).join('、')}。` : ''}`,
    );
  } else {
    lines.push('- 专辑 / 作品集中度：这份来源没有专辑信息，无法统计专辑重复度与作品集中度；不要编造专辑名。');
  }
  lines.push(
    '- 使用要求：这些数字是**事实底稿与审美证据**，不是结论，也不是文章主线。meta.trackCount、artistCount、yearRange、medianYear 与 charts.decades、charts.artists 必须直接采用上列准确数字，不得改写；charts.genres、genreHierarchy 与 charts.languages 需你依据真实曲目、艺人、专辑与音乐史知识分类汇总，不确定的用「其他」「难以归类」「未知」，不冒充平台标签、不编造。不要把报告写成统计报表、年表或按播放顺序的逐首点评；请用这些数据去解释审美机制、核心／延伸／独立趣味、隐性线索与审美边界。',
  );
  return lines.join('\n');
}
