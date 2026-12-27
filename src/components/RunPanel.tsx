import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  FileUp,
  LoaderCircle,
  RotateCcw,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { SettingsSection } from '../types/settings';
import type { RunState } from '../types/run';
import { isRunActive } from '../types/run';
import type { AppError } from '../lib/errors';
import { formatCountdown, formatNumber, sourceLabel } from '../lib/format';
import { GOMUSIC_URL } from '../content/site';

interface RunPanelProps {
  run: RunState;
  onCancel: () => void;
  onRetry: () => void;
  onReset: () => void;
  onOpenSettings: (target?: SettingsSection) => void;
  onPickTxt: () => void;
}

const THINKING_LINES = [
  '辨认旋律里的光线与温度',
  '追踪编曲与情绪之间的暗线',
  '对照反复出现的偏好与意外',
  '为每一句判断找到曲目证据',
];

type StageState = 'done' | 'active' | 'pending';

function stageStates(run: RunState): [StageState, StageState, StageState] {
  if (run.phase === 'parsing') return ['active', 'pending', 'pending'];
  if (run.phase === 'thinking') return ['done', 'active', 'pending'];
  if (run.phase === 'finalizing') return ['done', 'done', 'active'];
  if (run.phase === 'cancelling') return [run.playlist ? 'done' : 'active', 'pending', 'pending'];
  return ['pending', 'pending', 'pending'];
}

function stageCopy(run: RunState, index: number): { title: string; sub: string } {
  if (index === 0) {
    return {
      title: '取回歌单',
      sub:
        run.phase === 'parsing'
          ? '正在读取网易云歌单与全部曲目'
          : run.playlist
            ? `已读取 ${formatNumber(run.playlist.songsCount)} 首曲目`
            : '等待歌单回应',
    };
  }
  if (index === 1) {
    return {
      title: '读懂声音',
      sub:
        run.phase === 'thinking'
          ? run.receivedChars > 0
            ? `已落笔 ${formatNumber(run.receivedChars)} 字，正在校准判断的落点`
            : run.reasoningChars > 0
              ? '模型正在推演，还没开始落笔'
              : '沿着曲目顺序，辨认气质、转折与反复'
          : run.phase === 'finalizing'
            ? '审美画像已经写完'
            : '等待上一阶段完成',
    };
  }
  return {
    title: '校订装帧',
    sub:
      run.phase === 'finalizing'
        ? '校验结构、核对每一处曲目引用，生成单页报告'
        : '等待报告正文',
  };
}

function useElapsed(active: boolean, startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, startedAt]);
  return startedAt > 0 ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
}

function errorStageLabel(stage: AppError['stage']): string {
  if (stage === 'parse') return '歌单解析';
  if (stage === 'llm') return '模型生成';
  if (stage === 'format') return '报告校对';
  return '连接配置';
}

export function RunPanel({
  run,
  onCancel,
  onRetry,
  onReset,
  onOpenSettings,
  onPickTxt,
}: RunPanelProps) {
  const [thinkingTick, setThinkingTick] = useState(0);
  const active = isRunActive(run.phase);
  const elapsed = useElapsed(active, run.startedAt);

  useEffect(() => {
    if (run.phase !== 'thinking') {
      setThinkingTick(0);
      return;
    }
    const timer = setInterval(() => setThinkingTick((tick) => tick + 1), 3800);
    return () => clearInterval(timer);
  }, [run.phase]);

  if (run.phase === 'error' && run.error) {
    return (
      <ErrorPanel
        error={run.error}
        run={run}
        onRetry={onRetry}
        onReset={onReset}
        onOpenSettings={onOpenSettings}
        onPickTxt={onPickTxt}
      />
    );
  }

  const states = stageStates(run);
  const cancelling = run.phase === 'cancelling';
  const title =
    cancelling
      ? '正在轻轻合上…'
      : run.phase === 'parsing'
        ? '正在取回歌单'
        : run.phase === 'finalizing'
          ? '正在装帧这份报告'
          : '正在读你的歌单';

  let percent = 8;
  if (run.phase === 'thinking') {
    percent = 24 + Math.min(68, (run.receivedChars / 2200) * 68);
    if (run.receivedChars === 0) percent = run.reasoningChars > 0 ? 32 : 26;
  } else if (run.phase === 'finalizing') {
    percent = 96;
  } else if (cancelling) {
    percent = 16;
  }
  percent = Math.min(96, Math.round(percent));

  const sourceLine = run.playlist
    ? `《${run.playlist.name}》· ${formatNumber(run.playlist.songsCount)} 首 · ${sourceLabel(run.playlist.source)}`
    : run.input.trim()
      ? `“${run.input.trim().slice(0, 44)}${run.input.trim().length > 44 ? '…' : ''}”`
      : '';

  const thinkingSub =
    run.reasoningChars > 0 && run.receivedChars === 0
      ? '模型正在推演，还没开始落笔'
      : THINKING_LINES[thinkingTick % THINKING_LINES.length];

  return (
    <div className="run-panel" role="status" aria-live="polite">
      <div className="run-panel__top">
        <span className="micro">READING IN PROGRESS</span>
        <button
          type="button"
          className="run-panel__stop"
          onClick={onCancel}
          disabled={cancelling}
          aria-label="取消这次解读"
        >
          {cancelling ? '正在停下' : '取消'}
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="run-visual" aria-hidden="true">
        <div className="run-visual__orbit run-visual__orbit--outer" />
        <div className="run-visual__orbit run-visual__orbit--inner" />
        <div className="run-visual__orb">
          <span className="run-visual__blob run-visual__blob--a" />
          <span className="run-visual__blob run-visual__blob--b" />
          <span className="run-visual__blob run-visual__blob--c" />
          <span className="run-visual__shine" />
          <span className="run-visual__bars">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
        <span className="run-visual__spark run-visual__spark--a" />
        <span className="run-visual__spark run-visual__spark--b" />
      </div>

      <h2 className="run-panel__title">{title}</h2>
      {sourceLine ? <p className="run-panel__source">{sourceLine}</p> : null}
      {run.phase === 'thinking' ? (
        <p className="run-panel__poem" aria-hidden="true">
          {run.receivedChars > 0
            ? `已落笔 ${formatNumber(run.receivedChars)} 字，正在校准判断的落点`
            : thinkingSub}
        </p>
      ) : null}

      <ol className="run-stages">
        {[0, 1, 2].map((index) => {
          const copy = stageCopy(run, index);
          const state = states[index];
          return (
            <li key={copy.title} className={`run-stage run-stage--${state}`}>
              <span className="run-stage__marker" aria-hidden="true">
                {state === 'done' ? (
                  <Check size={14} strokeWidth={2.4} />
                ) : state === 'active' ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <span>{index + 1}</span>
                )}
              </span>
              <span className="run-stage__copy">
                <strong>{copy.title}</strong>
                <small>{copy.sub}</small>
              </span>
            </li>
          );
        })}
      </ol>

      <div className="run-progress">
        <div
          className="run-progress__track"
          role="progressbar"
          aria-label="生成进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            className={`run-progress__fill ${run.phase === 'thinking' && run.receivedChars === 0 ? 'is-pulsing' : ''}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="run-progress__meta">
          <span>
            {run.phase === 'parsing'
              ? '正在读取歌单'
              : run.phase === 'thinking'
                ? run.receivedChars > 0
                  ? `已落笔 ${formatNumber(run.receivedChars)} 字`
                  : '等待第一行字'
                : run.phase === 'finalizing'
                  ? '正在校对引用'
                  : '正在停止请求'}
          </span>
          <span>已用时 {formatCountdown(elapsed)}</span>
        </div>
      </div>

      <p className="run-privacy">
        <ShieldCheck size={14} aria-hidden="true" />
        {run.phase === 'parsing'
          ? '歌单只发给公开网易云接口，用于取回全部曲目'
          : '正在直连你填写的模型接口 · API Key 不会发往歌单接口'}
      </p>
    </div>
  );
}

interface ErrorPanelProps {
  error: AppError;
  run: RunState;
  onRetry: () => void;
  onReset: () => void;
  onOpenSettings: (target?: SettingsSection) => void;
  onPickTxt: () => void;
}

function ErrorPanel({
  error,
  run,
  onRetry,
  onReset,
  onOpenSettings,
  onPickTxt,
}: ErrorPanelProps) {
  const showRetry = error.retryable;
  const settingsTarget: SettingsSection | undefined =
    error.stage === 'llm' || error.stage === 'format' || error.helpTopic === 'llm' ? 'llm' : undefined;
  return (
    <div className="run-panel run-panel--error" role="alert">
      <div className="run-panel__top">
        <span className="micro">A SMALL INTERRUPTION</span>
        <button type="button" className="run-panel__stop" onClick={onReset} aria-label="关闭错误并返回">
          返回
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="run-error__mark" aria-hidden="true">
        <AlertTriangle size={24} />
      </div>
      <span className="micro run-error__stage">{errorStageLabel(error.stage)} · 被轻轻打断</span>
      <h2 className="run-error__title">{error.title}</h2>
      <p className="run-error__detail">{error.detail}</p>
      {error.hint ? <p className="run-error__hint">{error.hint}</p> : null}

      {run.playlist ? (
        <div className="run-error__kept">
          <Check size={14} aria-hidden="true" />
          歌单已成功读取：《{run.playlist.name}》· {formatNumber(run.playlist.songsCount)} 首
          {error.stage !== 'parse' ? '，重试时不必再次解析' : ''}
        </div>
      ) : null}

      {error.technical ? (
        <details className="diagnostics">
          <summary>技术细节</summary>
          <pre>{error.technical}</pre>
        </details>
      ) : null}

      <div className="run-error__actions">
        {showRetry ? (
          <button type="button" className="btn btn--ink" onClick={onRetry}>
            <RotateCcw size={16} aria-hidden="true" />
            再试一次
          </button>
        ) : null}
        {settingsTarget ? (
          <button
            type="button"
            className="btn btn--glass"
            onClick={() => onOpenSettings(settingsTarget)}
          >
            <Settings2 size={16} aria-hidden="true" />
            检查模型连接
          </button>
        ) : null}
      </div>
      {error.stage === 'parse' ? (
        <div className="run-error__fallback">
          <p>
            <strong>也可以绕开解析：</strong>去 GoMusic 粘贴同一链接，下载歌单 TXT，再回来上传（默认「歌名 - 歌手」格式即可）。
          </p>
          <div className="run-error__actions">
            <a
              className="btn btn--glass"
              href={GOMUSIC_URL}
              target="_blank"
              rel="noreferrer noopener"
            >
              去 GoMusic 下载 TXT
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            <button type="button" className="btn btn--glass" onClick={onPickTxt}>
              <FileUp size={15} aria-hidden="true" />
              上传歌单 TXT
            </button>
          </div>
        </div>
      ) : null}
      <button type="button" className="text-link run-error__reset" onClick={onReset}>
        换一份歌单，重新开始
      </button>
    </div>
  );
}
