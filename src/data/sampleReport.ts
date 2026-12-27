import type { AestheticReport, ReportTrack } from '../types/report';
import { DEMO_PLAYLIST } from './demo';
import { buildPlaylistBrief } from '../lib/dataBrief';

/** Test / export fixture: a complete AestheticReport in the aesthetic-portrait contract. */
function trackAt(index: number): ReportTrack {
  const track = DEMO_PLAYLIST.tracks[index - 1];
  return {
    title: track.title,
    artists: [...track.artists],
    sourceIndex: index,
    analysisIndex: index,
  };
}

const ev = (index: number, note: string) => ({ track: trackAt(index), note });

export const SAMPLE_REPORT: AestheticReport = {
  meta: {
    title: '白昼与余音',
    subtitle: '一份关于夜行者的审美画像',
    archetype: '夜色采集者',
    archetypeEn: 'The Night Collector',
    essence:
      '你把夜色当作一间可以反复布置的房间：旧歌提供墙面与灯光，新的声音只负责擦亮边缘。真正吸引你的，是那些在熟悉旋律里突然松动的一瞬。',
    keywords: ['夜色', '旧声', '空间感', '依恋', '失真', '回声'],
    trackCount: 26,
    artistCount: 21,
    yearRange: '未知',
    medianYear: 0,
    lens: 'balanced',
    generatedAt: '2026-01-19T08:30:00.000Z',
    model: 'deepseek-chat',
    playlistName: '夜色留声',
    playlistSource: 'demo',
    playlistUrl: 'demo://night-songs',
    totalTracks: 26,
    upstreamTotal: 26,
    analyzedTracks: 26,
    complete: true,
    warnings: [],
    sampled: false,
    isDemo: true,
    engine: 'upload-txt',
    dataBrief: buildPlaylistBrief(DEMO_PLAYLIST),
  },
  overview: {
    summary: '这是一份以夜间场景为底、在熟悉旋律与陌生质地之间来回取景的歌单。',
    observations: [
      { label: '情绪底色', value: '夜色、回望与安静的不甘', interpretation: '它们不是单一情绪，而是同一种夜里的不同亮度。' },
      { label: '声音质地', value: '钢琴、松弛鼓点与失真吉他并置', interpretation: '空间与颗粒感比音量更接近这份歌单的审美核心。' },
      { label: '取景方式', value: '熟悉的老歌被重新放回当下的灯下', interpretation: '旧声不是怀旧证明，而是被再次使用的材料。' },
    ],
  },
  charts: {
    decades: { title: '年代分布', unit: '首', data: [], insight: '歌单没有提供发行年份，因此不生成年代分布，也不推断复古或当代取向。' },
    genres: {
      title: '主要流派',
      data: [
        { label: '独立流行', value: 10, percentage: 38 },
        { label: '另类摇滚', value: 9, percentage: 35 },
        { label: '氛围流行', value: 7, percentage: 27 },
      ],
      insight: '独立流行提供旋律入口，另类摇滚与氛围流行负责把空间推远；三者共享的是对细腻质地的偏爱。',
    },
    genreHierarchy: {
      title: '流派层级',
      data: [
        { parent: '独立流行', children: [{ label: 'Dream Pop', value: 5 }, { label: 'Indie Ballad', value: 5 }] },
        { parent: '另类摇滚', children: [{ label: 'Post-punk Revival', value: 5 }, { label: 'Alternative Rock', value: 4 }] },
      ],
    },
    languages: {
      title: '语种分布',
      data: [{ label: '华语', value: 20 }, { label: '英语', value: 6 }],
      insight: '华语作品承担主要的叙事，英语作品更多负责声音质地的补充。',
    },
    artists: {
      title: '重复艺人',
      data: [{ label: '伍佰 & China Blue', value: 3 }, { label: '田馥甄', value: 2 }, { label: '王菲', value: 2 }],
      insight: '重复出现在这里的不是流量名字，而是能把旧声唱得仍有体温的演绎者。',
    },
  },
  genreAnalysis: [
    { genre: '独立流行', description: '承担这份歌单的叙事入口。', representativeArtists: ['田馥甄', '陈绮贞'], characteristics: ['简洁和声', '近距离人声'], role: '核心趣味' },
    { genre: '另类摇滚', description: '在夜色的安静里提供不安定的吉他与鼓点。', representativeArtists: ['伍佰 & China Blue', '落日晚风'], characteristics: ['失真吉他', '现场感'], role: '延伸趣味' },
    { genre: '氛围流行', description: '负责把场景推向更空、更慢的空间。', representativeArtists: ['deca joins'], characteristics: ['混响', '缓慢铺陈'], role: '独立趣味' },
  ],
  aestheticProfile: {
    dimensions: [
      { label: '夜色浓度', score: 88, description: '几乎每一首都在为夜晚布景。', evidence: '《夏夜晚风》的钢琴与迟到的人声把场景压低。' },
      { label: '空间与混响', score: 72, description: '空间不是背景，而是旋律的一部分。', evidence: '《爱情万岁》把吉他放在很远的房间。' },
      { label: '克制程度', score: 66, description: '情绪很满，但表达常留半句。', evidence: '《无人知晓》的高潮始终没有完全放开。' },
      { label: '旧声依恋', score: 78, description: '复古质感被反复选择。', evidence: '《思念是一种病》保留旧录音的颗粒。' },
      { label: '失真容忍', score: 54, description: '失真只在少数位置出现，却改变了整体亮度。', evidence: '《浪流连》的吉他噪音把夜色撕开一角。' },
    ],
    coreTaste: {
      title: '核心趣味',
      description: '以旧歌的质感，替当下的夜晚找一个有温度的容器。',
      evidence: [ev(1, '钢琴开场，空间先于旋律出现。'), ev(7, '复古律动把时间放慢。')],
    },
    extendedTaste: {
      title: '延伸趣味',
      description: '从旧歌的暖延伸出对粗糙吉他、现场噪底的兴趣。',
      evidence: [ev(17, '失真吉他让整张歌单变亮。'), ev(25, '尾段的粗糙录音把空间重新打开。')],
    },
    independentTaste: {
      title: '独立趣味',
      description: '少数更轻、更独立的流行作品，提供了不被夜色吸收的出口。',
      evidence: [ev(16, '轻快的节奏与整张歌单的夜色形成反差。')],
    },
  },
  hiddenPatterns: [
    {
      title: '用旧声给此刻加温',
      confidence: '高',
      description: '跨年代与艺人的共同点，是对复古录音质地的持续选择。',
      evidence: [ev(1, '钢琴与低频的旧录音质感。'), ev(12, '旧歌翻唱里的颗粒声。')],
      boundary: '仅说明声音偏好，不等于对所有老歌都感兴趣。',
    },
    {
      title: '在熟悉里安放不安',
      confidence: '中',
      description: '旋律大多熟悉，失真与噪音却被留在少数关键位置。',
      evidence: [ev(17, '失真吉他打破安静。'), ev(20, '尾奏噪底没收干净。')],
      boundary: '反例是纯钢琴的曲目；它们证明安静仍是安全区。',
    },
  ],
  tensions: [
    { left: '熟悉', right: '不安', description: '旋律需要熟悉，声音却总在熟悉的边缘留下毛边。', evidence: [trackAt(1), trackAt(17)] },
    { left: '克制', right: '释放', description: '情绪被压低在夜里，少数段落才允许自己变响。', evidence: [trackAt(8), trackAt(25)] },
  ],
  chapters: [
    {
      title: '先让夜晚亮起来',
      subtitle: '熟悉的声音与熟悉的心事',
      summary: '前段把钢琴、霓虹与旧旋律依次点亮，空间先于情绪出现；听者还没有开始说话，房间先被布置好。这里的审美不是浓烈，而是让熟悉感慢慢升温。',
      evidence: [ev(1, '钢琴与轻鼓点先铺出房间。'), ev(4, '旋律一出现，舞台就亮了。')],
    },
    {
      title: '借来的旧声',
      subtitle: '复古质地成为情绪容器',
      summary: '中段反复使用旧歌翻唱与复古律动，旧声在这里不是年代表，而是一种可以被重新使用的情绪材料。选择它们，是因为这些声音比新录音更懂得如何容纳时间。',
      evidence: [ev(8, '旧歌的颗粒与人声很近。'), ev(12, '翻唱把熟悉旋律重新装箱。')],
    },
    {
      title: '毛边出现的地方',
      subtitle: '失真与噪音提供一次偏航',
      summary: '当失真吉他与噪底出现，歌单第一次松开它的体面。这里的偏好并非一直安静，而是需要少数不合时宜的声响，为夜色留下可呼吸的裂缝。',
      evidence: [ev(17, '失真吉他让夜色裂开。'), ev(20, '噪底让收尾不再干净。')],
    },
    {
      title: '最后一支慢舞',
      subtitle: '用余温收束夜晚',
      summary: '尾段回到较慢的节奏与贴近的人声，像把灯光逐个关掉。它没有给出答案，只是让前面所有的旧声、失真与克制，停在还愿意再听一遍的地方。',
      evidence: [ev(25, '慢下来的鼓点把夜色收拢。'), ev(26, '最后的人声留有余温。')],
    },
  ],
  highlights: [
    { track: trackAt(1), title: '房间先于旋律出现', reason: '钢琴与轻鼓点把夜色铺开，是整套审美最准确的入口。' },
    { track: trackAt(17), title: '夜色裂开的一瞬', reason: '失真吉他打破前段建立的体面，让这份歌单有了真正的转折。' },
    { track: trackAt(26), title: '余温的落点', reason: '最后一首没有把话说满，留白与贴近的人声维持了整张歌单的体温。' },
  ],
  blindSpots: [
    { title: '白天的声音', description: '歌单几乎都在夜里展开，白昼的亮度与节奏并未被充分呈现，但这不等于你不喜欢。', entry: '试着听听卢广仲《早安，晨之美》，把时间挪到上午十点。' },
    { title: '没有歌词的空间', description: '人声占据了大部分曲目，纯器乐与更长的时间结构仍是尚未展开的领域。', entry: '坂本龙一《async》可以提供一个不需要歌词的入口。' },
  ],
  closing: {
    statement: '你把夜色当成一间可以反复布置的房间，旧声是墙，失真是一扇没有关严的窗。',
    question: '下一次，你愿意让哪一束白天的光进到这间房里？',
  },
  finalReview:
    '如果把这份歌单摊开在灯下，它最动人的地方不是选了多少名曲，而是反复把旧录音里的颗粒、靠得很近的人声与失真吉他的毛边放进同一个夜晚。前段用钢琴与复古律动搭出一间熟悉的房间，中段让旧歌的质感接管情绪，后段又用吉他的噪音在体面的夜色上划开一道口子。你的核心趣味是「有体温的旧声」：不是收藏年代，而是需要一种被时间磨过、仍能贴近皮肤的声音质地；延伸趣味落在粗糙的吉他、现场噪底与更松的鼓点，独立趣味则保留了几首更轻、更独立的流行歌，让夜色没有完全收拢。真正的暗流，是一边用熟悉旋律安放自己，一边又需要少数不合时宜的声响证明心还没有熄灭。值得继续听的边界，是白昼的亮度、纯器乐与更长的结构：它们并非你此刻的偏爱，却可能是下一次把这份画像继续画深的入口。如果说这份歌单有一个只属于它的判断，那就是：你把怀旧当成材料，而不是归宿；旧声没有让你停在过去，它只是让此刻的情绪有了可以栖身的形状。',
};
