import type { ReportLens } from '../types/report';

/**
 * One way of looking at a playlist.
 *
 * `description` is the short, user-facing copy for the lens picker;
 * `directive` is the longer instruction injected into the system prompt.
 * Keep the JSON contract and the grounding rules identical across lenses —
 * only the centre of gravity changes.
 */
export interface LensDefinition {
  id: ReportLens;
  /** Short Chinese label shown in the lens picker. */
  label: string;
  /** English label shown beside the Chinese one. */
  labelEn: string;
  /** One-sentence blurb for the picker card. */
  description: string;
  /** Editorial directive handed to the model. */
  directive: string;
}

const BALANCED: LensDefinition = {
  id: 'balanced',
  label: '均衡侧写',
  labelEn: 'Balanced',
  description: '看整体审美画像：核心偏好、深度与暗流。',
  directive:
    '以整张歌单为单位取景：先看年代、语种、重复艺人与专辑等数据线索，再找曲风/子类型、演奏语汇、情绪与质地上反复出现的偏好和至少一处反例，最后收束为一个能同时解释「核心趣味」与「裂口」的审美判断。声音、情绪、时代三条线都要在场，但把篇幅让给最有解释力的那一条，不平均分配，也不堆砌术语；不要按播放顺序逐首点评。',
};

const SOUND: LensDefinition = {
  id: 'sound',
  label: '声音本体',
  labelEn: 'Sound',
  description: '从编曲、音色、人声与节奏进入。',
  directive:
    '把耳朵放在最前面：优先从编曲层次、音色、人声处理、节奏与律动、动态起伏，以及聆听空间（耳机、夜路、房间、舞池）里找证据，再说明这些声音如何塑造情绪。可以谈歌词与年代，但不得压过声音分析；对不熟悉的编曲只写可确信的听感与结构，不编造乐器、制作人、录音室或年份。',
};

const EMOTION: LensDefinition = {
  id: 'emotion',
  label: '情绪地理',
  labelEn: 'Emotion',
  description: '沿依恋、失落与余温辨认情绪底色。',
  directive:
    '以情绪的底色与浓度为轴：找出歌单里反复出现的依恋、闪躲、逞强、疲惫或余温，观察它们如何被放大、收住、反复回到，判断哪些是稳定的情绪偏好、哪些只是边缘试探。分清「歌里唱的情绪」和「编排暗示的情绪」，写具体的触发点；不做心理诊断，不贴人格标签，不替听者规定他「其实」感受到什么。',
};

const CULTURE: LensDefinition = {
  id: 'culture',
  label: '文化坐标',
  labelEn: 'Culture',
  description: '放回年代、城市与语言里。',
  directive:
    '把歌单放回年代、城市、语种与流行文化记忆里：留意老歌、翻唱、复古风潮、地域口音与代际经验如何反复被选择、被重新调用。让「哪些年代与语言的声音在构成这个人的审美底色」成为主线，而不是罗列资料；只写有把握的公共事实，年份、专辑、创作背景不确定就略去，不拿时代标签替代作品分析。',
};

/** Ordered for the lens picker: overview first, then three closer readings. */
export const LENSES: readonly LensDefinition[] = [BALANCED, SOUND, EMOTION, CULTURE];

export const DEFAULT_LENS: ReportLens = 'balanced';

const LENS_IDS: readonly ReportLens[] = ['balanced', 'sound', 'emotion', 'culture'];

/** Narrow an untrusted value (e.g. a value read back from localStorage) to a known lens id. */
export function isReportLens(value: unknown): value is ReportLens {
  return typeof value === 'string' && (LENS_IDS as readonly string[]).includes(value);
}

/**
 * Look up a lens. Unknown or empty values fall back to the balanced lens so a
 * stale persisted choice can never break the analysis flow.
 */
export function getLens(id: ReportLens | string | null | undefined): LensDefinition {
  return LENSES.find((lens) => lens.id === id) ?? BALANCED;
}
