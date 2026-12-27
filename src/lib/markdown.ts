import type { AestheticReport, ReportTrack, TastedEvidence } from '../types/report';
import { formatDate, formatDateTime, formatNumber, sourceLabel } from './format';

function line(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function trackLine(title: string, artists: string[]): string {
  return artists.length > 0 ? `《${line(title)}》— ${line(artists.join(' / '))}` : `《${line(title)}》`;
}

function reference(track: ReportTrack): string {
  return trackLine(track.title, track.artists);
}

function evidenceLines(evidence: TastedEvidence[]): string[] {
  return evidence.map(
    (item) => `- ${reference(item.track)}${item.note ? `：${line(item.note)}` : ''}`,
  );
}

/**
 * A portable Markdown copy of the report. It contains no settings, API keys
 * or request metadata. The web page stays the canonical designed artefact.
 */
export function reportToMarkdown(report: AestheticReport): string {
  const { meta, charts, overview, aestheticProfile } = report;
  const out: string[] = [];
  out.push(`# ${line(meta.title)}`);
  out.push('');
  out.push(`> ${line(meta.subtitle)}`);
  out.push('');
  if (meta.isDemo) {
    out.push('> 示例报告 · 基于一份虚构策展歌单，展示完整分析结构。');
    out.push('');
  }
  out.push(`**审美原型**：${line(meta.archetype)} · ${line(meta.archetypeEn)}`);
  out.push('');
  out.push(`**歌单**：《${line(meta.playlistName)}》 · ${sourceLabel(meta.playlistSource)}`);
  out.push('');
  out.push(
    `**曲目**：${formatNumber(meta.totalTracks)} 首 · **艺人**：${formatNumber(meta.artistCount)} 位 · **年份**：${line(meta.yearRange)}${meta.medianYear ? ` · 中位 ${meta.medianYear} 年` : ''}`,
  );
  out.push('');

  const brief = meta.dataBrief;
  if (brief) {
    out.push('## 数据底稿');
    out.push('');
    if (brief.year) {
      out.push(
        `- **年份**：${brief.year.min}–${brief.year.max} 年，中位 ${brief.year.median} 年（${formatNumber(brief.year.known)} 首可辨年份）。`,
      );
      out.push(
        `- **年代分布**：${brief.year.decades.map((item) => `${item.label} ${item.count} 首 ${item.percent}%`).join(' / ')}。`,
      );
      out.push(
        `- **年代倾向**：近五年（${brief.year.recentFrom}–${brief.year.max}）${brief.year.recentCount} 首，占 ${brief.year.recentShare}%；更早 ${brief.year.earlierCount} 首。${brief.year.topDecade ? `最集中的年代：${brief.year.topDecade.label}（${brief.year.topDecade.count} 首，${brief.year.topDecade.share}%）。` : ''}`,
      );
    } else {
      out.push('- **年份**：这份 TXT 不含发行年份；不推断具体年代，也不生成年代分布。');
    }
    out.push(
      `- **重复艺人与谱系**：${brief.artists.uniqueArtists} 位艺人，${brief.artists.repeatedArtists} 位出现 ≥2 次。${
        brief.artists.top.length > 0
          ? `出现最多：${brief.artists.top.map((item) => `${item.name} ${item.count} 首`).join('、')}。`
          : '没有重复出现的艺人。'
      }`,
    );
    out.push(
      `- **集中度线索**：出现最多的艺人覆盖 ${brief.artists.topArtistTrackShare}% 的曲目；前 5 位重复艺人合计覆盖 ${brief.artists.topFiveTrackShare}%；至少含一位重复艺人的曲目占 ${brief.artists.repeatedArtistTrackShare}%。`,
    );
    if (brief.albums) {
      out.push(
        `- **专辑集中度**：${brief.albums.knownTracks} 首有专辑信息，涉及 ${brief.albums.uniqueAlbums} 张专辑；${brief.albums.repeatedAlbums} 张重复出现，覆盖 ${brief.albums.repeatedAlbumTrackShare}% 的可辨曲目。${brief.albums.top.length > 0 ? `重复出现的专辑：${brief.albums.top.map((item) => `《${item.name}》${item.count} 首`).join('、')}。` : ''}`,
      );
    } else {
      out.push('- **专辑集中度**：这份来源没有专辑信息，无法统计。');
    }
    out.push('');
  }

  out.push(`**生成时间**：${formatDateTime(meta.generatedAt)} · 模型 ${line(meta.model)}`);
  out.push('');
  out.push('## 一句话画像');
  out.push('');
  out.push(line(meta.essence));
  out.push('');
  if (meta.keywords.length > 0) {
    out.push(`**关键词**：${meta.keywords.map((keyword) => `\`${line(keyword)}\``).join(' · ')}`);
    out.push('');
  }

  out.push('## 歌单概况');
  out.push('');
  out.push(line(overview.summary));
  out.push('');
  for (const observation of overview.observations) {
    out.push(`- **${line(observation.label)}**：${line(observation.value)}${observation.interpretation ? `——${line(observation.interpretation)}` : ''}`);
  }
  out.push('');

  // Charts: copy model-authored data + data-brief-verified numbers.
  const chartBlocks: Array<{ key: string; title: string; data: Array<{ label: string; value: number; percentage?: number }>; insight: string }> = [
    { key: 'decades', title: charts.decades.title, data: charts.decades.data, insight: charts.decades.insight },
    { key: 'genres', title: charts.genres.title, data: charts.genres.data, insight: charts.genres.insight },
    { key: 'languages', title: charts.languages.title, data: charts.languages.data, insight: charts.languages.insight },
    { key: 'artists', title: charts.artists.title, data: charts.artists.data, insight: charts.artists.insight },
  ];
  out.push('## 数据图表');
  out.push('');
  for (const chart of chartBlocks) {
    out.push(`### ${line(chart.title)}`);
    out.push('');
    for (const point of chart.data) {
      out.push(
        `- ${line(point.label)}：${formatNumber(point.value)} 首${typeof point.percentage === 'number' ? `（${point.percentage}%）` : ''}`,
      );
    }
    if (chart.data.length === 0) out.push('- 暂无可用数据。');
    if (chart.insight) {
      out.push('');
      out.push(`*${line(chart.insight)}*`);
    }
    out.push('');
  }
  if (charts.genreHierarchy.data.length > 0) {
    out.push(`### ${line(charts.genreHierarchy.title)}`);
    out.push('');
    for (const group of charts.genreHierarchy.data) {
      out.push(`- **${line(group.parent)}**：${group.children.map((child) => `${line(child.label)} ${child.value}`).join('、')}`);
    }
    out.push('');
  }

  if (report.genreAnalysis.length > 0) {
    out.push('## 流派分析');
    out.push('');
    for (const genre of report.genreAnalysis) {
      out.push(`### ${line(genre.genre)} · ${line(genre.role)}`);
      out.push('');
      if (genre.description) out.push(line(genre.description));
      out.push('');
      if (genre.representativeArtists.length > 0) {
        out.push(`**代表艺人**：${genre.representativeArtists.map(line).join('、')}`);
        out.push('');
      }
      if (genre.characteristics.length > 0) {
        out.push(`**音乐特征**：${genre.characteristics.map(line).join('；')}`);
        out.push('');
      }
    }
  }

  out.push('## 审美画像');
  out.push('');
  if (aestheticProfile.dimensions.length > 0) {
    out.push('### 审美维度');
    out.push('');
    for (const dimension of aestheticProfile.dimensions) {
      out.push(
        `- **${line(dimension.label)} · ${dimension.score}/100** — ${line(dimension.description)}${dimension.evidence ? `（依据：${line(dimension.evidence)}）` : ''}`,
      );
    }
    out.push('');
  }
  for (const tier of [
    aestheticProfile.coreTaste,
    aestheticProfile.extendedTaste,
    aestheticProfile.independentTaste,
  ]) {
    out.push(`### ${line(tier.title)}`);
    out.push('');
    if (tier.description) out.push(line(tier.description));
    out.push('');
    out.push(...evidenceLines(tier.evidence));
    out.push('');
  }

  if (report.hiddenPatterns.length > 0) {
    out.push('## 隐性审美线索');
    out.push('');
    for (const pattern of report.hiddenPatterns) {
      out.push(`### ${line(pattern.title)}（${pattern.confidence}）`);
      out.push('');
      out.push(line(pattern.description));
      out.push('');
      out.push(...evidenceLines(pattern.evidence));
      out.push('');
      if (pattern.boundary) {
        out.push(`**适用边界**：${line(pattern.boundary)}`);
        out.push('');
      }
    }
  }

  if (report.tensions.length > 0) {
    out.push('## 内在张力');
    out.push('');
    for (const tension of report.tensions) {
      out.push(`### ${line(tension.left)} × ${line(tension.right)}`);
      out.push('');
      out.push(line(tension.description));
      out.push('');
      if (tension.evidence.length > 0) {
        out.push(`**相关曲目**：${tension.evidence.map(reference).join('、')}`);
        out.push('');
      }
    }
  }

  out.push('## 审美章节');
  out.push('');
  for (const chapter of report.chapters) {
    out.push(`### ${line(chapter.title)}${chapter.subtitle ? `｜${line(chapter.subtitle)}` : ''}`);
    out.push('');
    out.push(line(chapter.summary));
    out.push('');
    out.push(...evidenceLines(chapter.evidence));
    out.push('');
  }

  if (report.highlights.length > 0) {
    out.push('## 值得重听');
    out.push('');
    for (const highlight of report.highlights) {
      out.push(`### ${reference(highlight.track)}${highlight.title ? ` · ${line(highlight.title)}` : ''}`);
      out.push('');
      out.push(line(highlight.reason));
      out.push('');
    }
  }

  if (report.blindSpots.length > 0) {
    out.push('## 审美留白');
    out.push('');
    for (const blindSpot of report.blindSpots) {
      out.push(`### ${line(blindSpot.title)}`);
      out.push('');
      out.push(line(blindSpot.description));
      out.push('');
      if (blindSpot.entry) out.push(`**声音入口**：${line(blindSpot.entry)}`);
      out.push('');
    }
  }

  if (report.finalReview) {
    out.push('## 编辑点评');
    out.push('');
    out.push(line(report.finalReview));
    out.push('');
  }

  out.push('## 写到最后');
  out.push('');
  out.push(`> ${line(report.closing.statement)}`);
  out.push('');
  out.push(`**留给下一次聆听的问题**：${line(report.closing.question)}`);
  out.push('');
  out.push('---');
  out.push('');
  out.push(`生成于 ${formatDate(meta.generatedAt)}。`);
  out.push('');
  out.push('这份侧写来自歌单数据与模型推断，不是对个人的定义。请把不准的地方，当作重新聆听的入口。');
  out.push('');
  return out.join('\n');
}

export function reportFilename(report: AestheticReport): string {
  const safeTitle = report.meta.title
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const date = formatDate(report.meta.generatedAt).replace(/\./g, '');
  return `审美侧写-${safeTitle || '音乐报告'}-${date}.md`;
}
