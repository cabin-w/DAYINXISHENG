import { useEffect } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Plus,
  Printer,
  Sparkles,
} from 'lucide-react';
import type {
  AestheticReport,
  ReportChart,
  ReportTrack,
  TastedEvidence,
} from '../types/report';
import { getLens } from '../content/lenses';
import { formatDate, formatDateTime, formatNumber, sourceLabel } from '../lib/format';

interface ReportViewProps {
  report: AestheticReport;
  onNew: () => void;
  onDownload: () => void;
  onPrint: () => void;
  onCopy: () => void;
}

function trackLabel(track: ReportTrack): string {
  return `《${track.title}》${track.artists.length > 0 ? ` — ${track.artists.join(' / ')}` : ''}`;
}

function EvidenceList({ evidence }: { evidence: TastedEvidence[] }) {
  if (evidence.length === 0) return null;
  return (
    <div className="report-evidence-list">
      {evidence.map((item) => (
        <div key={`${item.track.analysisIndex}-${item.note.slice(0, 12)}`} className="evidence">
          <span className="evidence__trackno" aria-hidden="true">
            {String(item.track.sourceIndex).padStart(2, '0')}
          </span>
          <div className="evidence__body">
            <div className="evidence__track">
              <strong>《{item.track.title}》</strong>
              <span>{item.track.artists.join(' / ') || '未知歌手'}</span>
            </div>
            {item.note ? <p className="evidence__note">{item.note}</p> : null}
            <span className="evidence__ground">
              <Check size={11} strokeWidth={2.5} aria-hidden="true" />
              已核对 · 歌单第 {item.track.sourceIndex} 首
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function BarChartBlock({
  chart,
  base,
  showPercentage = false,
}: {
  chart: ReportChart;
  base: number;
  showPercentage?: boolean;
}) {
  const max = Math.max(1, ...chart.data.map((point) => point.value));
  return (
    <article className="chart-block">
      <div className="chart-block__head">
        <h3>{chart.title}</h3>
        <span className="chart-block__unit">{chart.unit || '首'}</span>
      </div>
      {chart.data.length > 0 ? (
        <ul className="chart-rows">
          {chart.data.map((point) => {
            const share =
              typeof point.percentage === 'number'
                ? point.percentage
                : base > 0
                  ? Math.round((point.value / base) * 100)
                  : 0;
            return (
              <li key={point.label} className="chart-row">
                <span className="chart-row__label">{point.label}</span>
                <span className="chart-row__bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(3, (point.value / max) * 100)}%` }} />
                </span>
                <span className="chart-row__value">
                  {formatNumber(point.value)}
                  {showPercentage ? ` · ${share}%` : ` 首`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="chart-empty">这一项没有可用的分类数据，图表留空，不做无依据的呈现。</p>
      )}
      {chart.insight ? (
        <p className="chart-insight">
          <span>解读</span>
          {chart.insight}
        </p>
      ) : null}
    </article>
  );
}

export function ReportView({ report, onNew, onDownload, onPrint, onCopy }: ReportViewProps) {
  const { meta, overview, charts, genreAnalysis, aestheticProfile, hiddenPatterns, tensions, chapters, highlights, blindSpots, closing, finalReview } = report;
  const serial = formatDate(meta.generatedAt).slice(2, 7);
  const lens = getLens(meta.lens);
  const builtinParser = meta.engine === 'builtin-netease';
  const uploadTxt = meta.engine === 'upload-txt';
  const brief = meta.dataBrief;

  const toc = [
    { id: 'overview', label: '概况' },
    { id: 'data', label: '数据' },
    { id: 'genres', label: '流派' },
    { id: 'profile', label: '画像' },
    { id: 'patterns', label: '暗流' },
    { id: 'chapters', label: '章节' },
    { id: 'highlights', label: '重听' },
    ...(blindSpots.length > 0 ? [{ id: 'blindspots', label: '留白' }] : []),
    ...(finalReview.trim() ? [{ id: 'review', label: '点评' }] : []),
  ];

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [report]);

  return (
    <article className="report-view">
      <header className="report-cover container">
        <div className="report-cover__top">
          <span className="micro">
            AURAL PORTRAIT <span className="report-cover__serial">/ N° {serial || '—'}</span>
          </span>
          <div className="report-hero__badges">
            <span className="badge badge--accent">
              <Sparkles size={12} aria-hidden="true" />
              {meta.isDemo ? '示例报告' : 'AI 审美画像'}
            </span>
            <span className="badge">{formatDate(meta.generatedAt)}</span>
          </div>
        </div>

        <h1 className="report-hero__title">{meta.title}</h1>
        <p className="report-cover__subtitle">{meta.subtitle}</p>

        <p className="report-cover__archetype">
          <span>审美原型</span>
          <strong>{meta.archetype}</strong>
          <em>{meta.archetypeEn}</em>
        </p>

        <p className="report-cover__essence">{meta.essence}</p>

        {meta.keywords.length > 0 ? (
          <ul className="report-keywords" aria-label="审美关键词">
            {meta.keywords.map((keyword) => (
              <li key={keyword}>{keyword}</li>
            ))}
          </ul>
        ) : null}

        <div className="report-cover__bottom">
          <div className="report-cover__stats">
            <span>
              <strong>{formatNumber(meta.trackCount)}</strong> 首
            </span>
            <span>
              <strong>{formatNumber(meta.artistCount)}</strong> 位艺人
            </span>
            <span>
              <strong>{meta.yearRange || '未知'}</strong>
              {meta.medianYear > 0 ? ` · 中位 ${meta.medianYear}` : ''}
            </span>
          </div>
          <div className="report-cover__meta">
            <span>《{meta.playlistName}》</span>
            <span>{sourceLabel(meta.playlistSource)}</span>
            <span>{formatNumber(meta.totalTracks)} 首</span>
            <span>{lens.label}</span>
          </div>
        </div>

        {meta.isDemo ? (
          <p className="report-verified">
            <Check size={12} strokeWidth={2.4} aria-hidden="true" />
            示例策展稿 · {formatNumber(meta.totalTracks)} 首 · 完整结构
          </p>
        ) : uploadTxt && meta.complete ? (
          <p className="report-verified">
            <Check size={12} strokeWidth={2.4} aria-hidden="true" />
            上传 TXT · 已解析 {formatNumber(meta.totalTracks)} 首
          </p>
        ) : meta.complete ? (
          <p className="report-verified">
            <Check size={12} strokeWidth={2.4} aria-hidden="true" />
            {builtinParser ? '网易云' : 'GoMusic'} 返回 {formatNumber(meta.totalTracks)} /{' '}
            {formatNumber(meta.upstreamTotal)} 首 · 已确认完整
          </p>
        ) : null}
      </header>

      {meta.isDemo ? (
        <div className="container report-notices">
          <div className="report-notice report-notice--demo">
            <Sparkles size={14} aria-hidden="true" />
            <div>
              <strong>示例报告 · 非实时生成</strong>
              <p>基于虚构策展歌单《{meta.playlistName}》与内置策展稿，用来展示完整结构。</p>
            </div>
            <button type="button" className="report-notice__action" onClick={onNew}>
              用我的歌单生成
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      <nav className="report-dock container" aria-label="报告章节">
        {toc.map((item, index) => (
          <a key={item.id} href={`#${item.id}`} className="report-dock__link">
            <span className="report-dock__no">0{index + 1}</span>
            {item.label}
          </a>
        ))}
      </nav>

      <section id="overview" className="report-section container" aria-label="歌单概况">
        <div className="section-head">
          <span className="section-head__no">01</span>
          <h2>歌单概况</h2>
          <span className="section-head__rule" aria-hidden="true" />
        </div>
        <p className="section-lead">{overview.summary}</p>
        <div className="observation-grid">
          {overview.observations.map((observation) => (
            <article key={observation.label} className="observation">
              <span className="observation__label">{observation.label}</span>
              <strong className="observation__value">{observation.value}</strong>
              {observation.interpretation ? (
                <p className="observation__meaning">{observation.interpretation}</p>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      <section id="data" className="report-section container" aria-label="数据底稿与图表">
        <div className="section-head">
          <span className="section-head__no">02</span>
          <h2>数据底稿</h2>
          <span className="section-head__rule" aria-hidden="true" />
        </div>
        <p className="data-brief__lead">
          数据只用来读审美：它说明你听什么、听得多深、哪些趣味反复出现；它不是年表。年代、重复艺人与专辑集中度来自全量统计；流派与语种由正文依据曲目归纳，不冒充平台标签。
        </p>

        {brief ? (
          <dl className="data-brief">
            {brief.year ? (
              <>
                <div className="data-brief__row">
                  <dt>曲目与年份</dt>
                  <dd>
                    {formatNumber(meta.trackCount)} 首；{brief.year.min}–{brief.year.max} 年，中位{' '}
                    {brief.year.median} 年（{formatNumber(brief.year.known)} 首可辨年份）。
                  </dd>
                </div>
                <div className="data-brief__row">
                  <dt>年代倾向</dt>
                  <dd>
                    近五年（{brief.year.recentFrom}–{brief.year.max}）{formatNumber(brief.year.recentCount)} 首，占{' '}
                    {brief.year.recentShare}%；更早 {formatNumber(brief.year.earlierCount)} 首。
                    {brief.year.topDecade ? (
                      <>
                        {' '}
                        最集中的年代：{brief.year.topDecade.label}（{formatNumber(brief.year.topDecade.count)} 首，
                        {brief.year.topDecade.share}%）。
                      </>
                    ) : null}
                  </dd>
                </div>
                <div className="data-brief__row">
                  <dt>年代分布</dt>
                  <dd>
                    <ul className="brief-decades">
                      {brief.year.decades.map((decade) => (
                        <li key={decade.label}>
                          <span className="brief-decades__label">{decade.label}</span>
                          <span className="brief-decades__bar" aria-hidden="true">
                            <span style={{ width: `${Math.max(4, decade.percent)}%` }} />
                          </span>
                          <span className="brief-decades__num">
                            {formatNumber(decade.count)} 首 · {decade.percent}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              </>
            ) : (
              <div className="data-brief__row">
                <dt>年份</dt>
                <dd>这份 TXT 不含发行年份；以下分析只依据艺人、标题与曲目线索，不推断具体年代。</dd>
              </div>
            )}
            <div className="data-brief__row">
              <dt>重复艺人与谱系</dt>
              <dd>
                {formatNumber(brief.artists.uniqueArtists)} 位艺人，
                {formatNumber(brief.artists.repeatedArtists)} 位出现 ≥2 次。
                {brief.artists.top.length > 0 ? (
                  <>
                    出现最多：
                    {brief.artists.top.map((item, index) => (
                      <span key={item.name}>
                        {index > 0 ? '、' : ''}
                        {item.name} {item.count} 首
                      </span>
                    ))}
                    ；前 {brief.artists.top.length} 位占全部艺人署名的 {brief.artists.topShare}%。
                  </>
                ) : (
                  ' 没有重复出现的艺人。'
                )}
              </dd>
            </div>
            <div className="data-brief__row">
              <dt>集中度线索</dt>
              <dd>
                出现最多的艺人覆盖 {brief.artists.topArtistTrackShare}% 的曲目；前 5 位重复艺人合计覆盖{' '}
                {brief.artists.topFiveTrackShare}%；至少含一位重复艺人的曲目占{' '}
                {brief.artists.repeatedArtistTrackShare}%。这些只是「核心趣味 / 外围试探」的线索，不是结论。
              </dd>
            </div>
            <div className="data-brief__row">
              <dt>专辑集中度</dt>
              <dd>
                {brief.albums ? (
                  <>
                    {formatNumber(brief.albums.knownTracks)} 首有专辑信息，涉及{' '}
                    {formatNumber(brief.albums.uniqueAlbums)} 张专辑，其中{' '}
                    {formatNumber(brief.albums.repeatedAlbums)} 张重复出现；重复专辑覆盖{' '}
                    {brief.albums.repeatedAlbumTrackShare}% 的可辨曲目。出现最多的专辑覆盖{' '}
                    {brief.albums.topAlbumShare}%。
                    {brief.albums.top.length > 0 ? (
                      <>
                        {' '}
                        重复出现的专辑：
                        {brief.albums.top.map((item, index) => (
                          <span key={item.name}>
                            {index > 0 ? '、' : ''}
                            《{item.name}》{item.count} 首
                          </span>
                        ))}
                        。
                      </>
                    ) : null}
                  </>
                ) : (
                  '这份来源没有专辑信息，无法统计专辑重复度与作品集中度；不要编造专辑名。'
                )}
              </dd>
            </div>
          </dl>
        ) : null}

        <div className="chart-grid">
          <BarChartBlock chart={charts.decades} base={meta.trackCount} />
          <BarChartBlock chart={charts.genres} base={meta.trackCount} showPercentage />
          <BarChartBlock chart={charts.languages} base={meta.trackCount} />
          <BarChartBlock chart={charts.artists} base={meta.trackCount} />
        </div>

        {charts.genreHierarchy.data.length > 0 ? (
          <div className="hierarchy-block">
            <div className="chart-block__head">
              <h3>{charts.genreHierarchy.title}</h3>
            </div>
            <ul className="hierarchy-rows">
              {charts.genreHierarchy.data.map((group) => (
                <li key={group.parent} className="hierarchy-row">
                  <strong>{group.parent}</strong>
                  <span>
                    {group.children.map((child, index) => (
                      <span key={child.label}>
                        {index > 0 ? ' / ' : ''}
                        {child.label} <em>{child.value}</em>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {genreAnalysis.length > 0 ? (
        <section id="genres" className="report-section container" aria-label="流派分析">
          <div className="section-head">
            <span className="section-head__no">03</span>
            <h2>流派分析</h2>
            <span className="section-head__rule" aria-hidden="true" />
          </div>
          <div className="genre-list">
            {genreAnalysis.map((genre) => (
              <article key={genre.genre} className="genre-entry">
                <div className="genre-entry__head">
                  <h3>{genre.genre}</h3>
                  <span className="genre-entry__role">{genre.role}</span>
                </div>
                {genre.description ? <p className="genre-entry__desc">{genre.description}</p> : null}
                {genre.representativeArtists.length > 0 ? (
                  <p className="genre-entry__line">
                    <span>代表艺人</span>
                    {genre.representativeArtists.join(' · ')}
                  </p>
                ) : null}
                {genre.characteristics.length > 0 ? (
                  <p className="genre-entry__line">
                    <span>音乐特征</span>
                    {genre.characteristics.join('；')}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section id="profile" className="report-section container" aria-label="审美画像">
        <div className="section-head">
          <span className="section-head__no">04</span>
          <h2>审美画像</h2>
          <span className="section-head__rule" aria-hidden="true" />
        </div>

        <div className="dimension-list">
          {aestheticProfile.dimensions.map((dimension) => (
            <div key={dimension.label} className="dimension-row">
              <div className="dimension-row__top">
                <span className="dimension-row__label">{dimension.label}</span>
                <span className="dimension-row__score">
                  {dimension.score}
                  <small>/100</small>
                </span>
              </div>
              <div className="dimension-row__bar" aria-hidden="true">
                <span style={{ width: `${dimension.score}%` }} />
              </div>
              <p className="dimension-row__desc">{dimension.description}</p>
              {dimension.evidence ? (
                <p className="dimension-row__evidence">依据：{dimension.evidence}</p>
              ) : null}
            </div>
          ))}
        </div>

        <div className="taste-grid">
          {[
            aestheticProfile.coreTaste,
            aestheticProfile.extendedTaste,
            aestheticProfile.independentTaste,
          ].map((tier, index) => (
            <article key={tier.title} className="taste-tier">
              <span className="taste-tier__no">0{index + 1}</span>
              <h3>{tier.title}</h3>
              <p>{tier.description}</p>
              <EvidenceList evidence={tier.evidence} />
            </article>
          ))}
        </div>
      </section>

      {hiddenPatterns.length > 0 || tensions.length > 0 ? (
        <section id="patterns" className="report-section container" aria-label="隐性暗流与张力">
          <div className="section-head">
            <span className="section-head__no">05</span>
            <h2>隐性暗流</h2>
            <span className="section-head__rule" aria-hidden="true" />
          </div>
          {hiddenPatterns.length > 0 ? (
            <div className="pattern-list">
              {hiddenPatterns.map((pattern) => (
                <article key={pattern.title} className="pattern">
                  <div className="pattern__head">
                    <h3>{pattern.title}</h3>
                    <span className="pattern__confidence">置信 · {pattern.confidence}</span>
                  </div>
                  <p className="pattern__desc">{pattern.description}</p>
                  <EvidenceList evidence={pattern.evidence} />
                  {pattern.boundary ? (
                    <p className="pattern__boundary">
                      <span>适用边界</span>
                      {pattern.boundary}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}

          {tensions.length > 0 ? (
            <div className="tension-list">
              <h3 className="subhead">内在张力</h3>
              {tensions.map((tension, index) => (
                <article key={`${tension.left}-${tension.right}-${index}`} className="tension">
                  <div className="tension__pair">
                    <span>{tension.left}</span>
                    <i aria-hidden="true">×</i>
                    <span>{tension.right}</span>
                  </div>
                  <p className="tension__desc">{tension.description}</p>
                  {tension.evidence.length > 0 ? (
                    <p className="tension__evidence">
                      <span>相关曲目</span>
                      {tension.evidence.map((track) => (
                        <span key={track.analysisIndex}>{trackLabel(track)}</span>
                      ))}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section id="chapters" className="report-section container" aria-label="审美章节">
        <div className="section-head">
          <span className="section-head__no">06</span>
          <h2>审美章节</h2>
          <span className="section-head__rule" aria-hidden="true" />
        </div>
        <div className="chapters">
          {chapters.map((chapter, index) => (
            <article key={`${index + 1}-${chapter.title}`} className="chapter">
              <div className="chapter__side" aria-hidden="true">
                <span className="chapter__index">{String(index + 1).padStart(2, '0')}</span>
              </div>
              <div className="chapter__main">
                <h3 className="chapter__title">{chapter.title}</h3>
                {chapter.subtitle ? <p className="chapter__subtitle">{chapter.subtitle}</p> : null}
                <p className="chapter__summary">{chapter.summary}</p>
                <EvidenceList evidence={chapter.evidence} />
              </div>
            </article>
          ))}
        </div>
      </section>

      {highlights.length > 0 ? (
        <section id="highlights" className="report-section container" aria-label="值得重听">
          <div className="section-head">
            <span className="section-head__no">07</span>
            <h2>值得重听</h2>
            <span className="section-head__rule" aria-hidden="true" />
          </div>
          <div className="highlight-list">
            {highlights.map((highlight) => (
              <article key={highlight.track.analysisIndex} className="highlight-card">
                <div className="highlight-card__head">
                  <span className="highlight-card__no">
                    {String(highlight.track.sourceIndex).padStart(2, '0')}
                  </span>
                  <h3>
                    《{highlight.track.title}》
                    <span>{highlight.track.artists.join(' / ')}</span>
                  </h3>
                </div>
                {highlight.title ? <p className="highlight-card__title">{highlight.title}</p> : null}
                <p className="highlight-card__reason">{highlight.reason}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {blindSpots.length > 0 ? (
        <section id="blindspots" className="report-section container" aria-label="审美留白">
          <div className="section-head">
            <span className="section-head__no">08</span>
            <h2>审美留白</h2>
            <span className="section-head__rule" aria-hidden="true" />
          </div>
          <div className="blindspot-grid">
            {blindSpots.map((blindSpot, index) => (
              <article key={`${blindSpot.title}-${index}`} className="blindspot">
                <span className="blindspot__no">0{index + 1}</span>
                <h3>{blindSpot.title}</h3>
                <p className="blindspot__desc">{blindSpot.description}</p>
                {blindSpot.entry ? (
                  <p className="blindspot__entry">
                    <span>声音入口</span>
                    {blindSpot.entry}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {finalReview.trim() ? (
        <section id="review" className="report-section container" aria-label="编辑点评">
          <div className="section-head">
            <span className="section-head__no">09</span>
            <h2>编辑点评</h2>
            <span className="section-head__rule" aria-hidden="true" />
          </div>
          <p className="final-review">{finalReview}</p>
        </section>
      ) : null}

      <section id="closing" className="closing-section">
        <div className="container closing">
          <blockquote className="closing__statement">{closing.statement}</blockquote>
          <p className="closing__question">{closing.question}</p>

          <div className="closing__actions">
            <button type="button" className="btn btn--ink" onClick={onDownload}>
              <Download size={16} aria-hidden="true" />
              保存 Markdown
            </button>
            <button type="button" className="btn btn--ghost" onClick={onPrint}>
              <Printer size={16} aria-hidden="true" />
              打印 / PDF
            </button>
            <button type="button" className="btn btn--ghost" onClick={onCopy}>
              <Copy size={15} aria-hidden="true" />
              复制摘要
            </button>
            <button type="button" className="btn btn--ghost" onClick={onNew}>
              <Plus size={16} aria-hidden="true" />
              再读一份
            </button>
          </div>

          <div className="report-colophon">
            <span>{formatDateTime(meta.generatedAt)}</span>
            <span aria-hidden="true">·</span>
            <span>{meta.isDemo ? '示例策展稿' : meta.model}</span>
            <span aria-hidden="true">·</span>
            <span>{formatNumber(meta.totalTracks)} 首</span>
            <span aria-hidden="true">·</span>
            <span>{lens.label}</span>
          </div>

          <p className="report-disclaimer">
            这份侧写由 AI 基于歌单数据与提示词生成，不是心理诊断，也不是对你的定义。
            {meta.isDemo ? '当前为内置示例，非实时模型生成。' : '请带着自己的耳朵阅读。'}
          </p>
        </div>
      </section>
    </article>
  );
}
