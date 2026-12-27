import { useEffect, useState, type RefObject } from 'react';
import { ArrowRight, ArrowUpRight, FileUp } from 'lucide-react';
import type { SettingsSection } from '../types/settings';
import type { AestheticReport } from '../types/report';
import type { RunState } from '../types/run';
import {
  CLOUDMUSICFREE_URL,
  GITHUB_URL,
  GOMUSIC_REPO_URL,
  GOMUSIC_URL,
  LICENSE_LABEL,
} from '../content/site';
import { PlaylistConsole } from './PlaylistConsole';
import { RunPanel } from './RunPanel';

interface HomeProps {
  input: string;
  onInputChange: (value: string) => void;
  inputError: string | null;
  onSubmit: () => void;
  onOpenSettings: (target?: SettingsSection) => void;
  onPickTxt: () => void;
  run: RunState;
  onCancelRun: () => void;
  onRetryRun: () => void;
  onResetRun: () => void;
  llmReady: boolean;
  llmLabel: string;
  llmDetail: string;
  inputRef: RefObject<HTMLInputElement | null>;
  focusSignal: number;
  savedReport: AestheticReport | null;
  onOpenSaved: () => void;
}

type SourceMode = 'link' | 'txt';

export function Home({
  input,
  onInputChange,
  inputError,
  onSubmit,
  onOpenSettings,
  onPickTxt,
  run,
  onCancelRun,
  onRetryRun,
  onResetRun,
  llmReady,
  llmLabel,
  llmDetail,
  inputRef,
  focusSignal,
  savedReport,
  onOpenSaved,
}: HomeProps) {
  const [mode, setMode] = useState<SourceMode>('link');

  useEffect(() => {
    if (focusSignal > 0 && run.phase === 'idle' && mode === 'link') {
      const timer = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [focusSignal, run.phase, inputRef, mode]);

  return (
    <div className="home">
      <div className={`stage ${run.phase !== 'idle' ? 'stage--running' : ''}`}>
        <div className="stage__inner">
          <header className="stage__intro">
            <h1 className="hero__title">大音希声</h1>
            <p className="hero__pinyin">DA YIN XI SHENG</p>
            <p className="stage__sub">从声音中描摹审美的脉络</p>
          </header>

          <div className="stage__composer">
            {run.phase === 'idle' ? (
              <>
                <div className="source-switch" role="group" aria-label="歌单来源">
                  <button
                    type="button"
                    className={`source-tab ${mode === 'link' ? 'is-active' : ''}`}
                    aria-pressed={mode === 'link'}
                    onClick={() => setMode('link')}
                  >
                    网易云链接
                  </button>
                  <button
                    type="button"
                    className={`source-tab ${mode === 'txt' ? 'is-active' : ''}`}
                    aria-pressed={mode === 'txt'}
                    onClick={() => setMode('txt')}
                  >
                    GoMusic TXT
                  </button>
                </div>

                {mode === 'link' ? (
                  <PlaylistConsole
                    input={input}
                    onInputChange={onInputChange}
                    inputError={inputError}
                    onSubmit={onSubmit}
                    inputRef={inputRef}
                  />
                ) : (
                  <div className="composer composer--txt glass">
                    <div className="composer__row composer__row--txt">
                      <FileUp size={17} className="composer__icon" aria-hidden="true" />
                      <div className="composer__txt-copy">
                        <strong>GoMusic 歌单 TXT</strong>
                        <span>默认「歌名 - 歌手」格式，多行自动读取</span>
                      </div>
                    </div>
                    <button type="button" className="composer__submit" onClick={onPickTxt}>
                      <span>选择 TXT 并生成</span>
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="stage__meta">
                  <button
                    type="button"
                    className={`conn-chip meta-link ${llmReady ? 'is-ready' : ''}`}
                    onClick={() => onOpenSettings('llm')}
                    title={llmReady ? `模型：${llmDetail}` : '配置模型 API'}
                  >
                    <span
                      className={`status-dot status-dot--${llmReady ? 'ready' : 'empty'}`}
                      aria-hidden="true"
                    />
                    模型 {llmReady ? llmLabel : '未配置'}
                  </button>
                  {mode === 'txt' ? (
                    <>
                      <span className="stage__sep" aria-hidden="true">
                        ·
                      </span>
                      <a
                        className="meta-link"
                        href={GOMUSIC_URL}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        去 GoMusic 下载 TXT
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    </>
                  ) : null}
                </div>

                {savedReport ? (
                  <button type="button" className="resume-strip" onClick={onOpenSaved}>
                    继续阅读《{savedReport.meta.title}》
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </>
            ) : (
              <div className="console console--run glass">
                <RunPanel
                  run={run}
                  onCancel={onCancelRun}
                  onRetry={onRetryRun}
                  onReset={onResetRun}
                  onOpenSettings={onOpenSettings}
                  onPickTxt={onPickTxt}
                />
              </div>
            )}
          </div>
        </div>

        <footer className="home-foot">
          <a href={GITHUB_URL} target="_blank" rel="noreferrer noopener">
            GitHub
          </a>
          <span className="home-foot__dot" aria-hidden="true">
            ·
          </span>
          <span className="home-foot__credit">基于</span>
          <a href={GOMUSIC_REPO_URL} target="_blank" rel="noreferrer noopener">
            GoMusic
          </a>
          <span className="home-foot__credit">与</span>
          <a href={CLOUDMUSICFREE_URL} target="_blank" rel="noreferrer noopener">
            CloudMusicFree
          </a>
          <span className="home-foot__dot" aria-hidden="true">
            ·
          </span>
          <span>{LICENSE_LABEL} 开源</span>
        </footer>
      </div>
    </div>
  );
}
