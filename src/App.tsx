import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { AestheticReport } from './types/report';
import type { AppSettings, SettingsSection, Theme } from './types/settings';
import { DEFAULT_SETTINGS } from './types/settings';
import type { AnalysisInput, ParsedPlaylist } from './types/playlist';
import {
  IDLE_RUN,
  isRunActive,
  type RunState,
} from './types/run';
import { getProvider } from './content/providers';
import {
  asAppError,
  isAppError,
  isCancelledError,
  RequestCancelledError,
} from './lib/errors';
import {
  validateShareInput,
} from './lib/gomusic';
import { fetchBuiltinPlaylist } from './lib/builtinParser';
import { readGoMusicTxtFile } from './lib/txtPlaylist';
import {
  generateReportText,
  isLLMConfigured,
  validateLLMConfig,
} from './lib/llm';
import { buildPrompt } from './lib/prompt';
import { prepareAnalysisInput } from './lib/sampling';
import { buildPlaylistBrief } from './lib/dataBrief';
import { buildReportFromText } from './lib/report';
import { reportFilename, reportToMarkdown } from './lib/markdown';
import {
  buildShareSummary,
  copyToClipboard,
  downloadTextFile,
} from './lib/share';
import {
  clearAllLocalData,
  loadLastView,
  loadReport,
  loadSettings,
  loadTheme,
  saveLastView,
  saveReport,
  saveSettings,
  saveTheme,
} from './lib/storage';
import { TopBar } from './components/TopBar';
import { Home } from './components/Home';
import { ReportView } from './components/ReportView';
import { SettingsSheet } from './components/SettingsSheet';

type View = 'home' | 'report';
type ToastKind = 'success' | 'info' | 'warn';

interface ToastState {
  id: number;
  message: string;
  kind: ToastKind;
}

function readBootState(): { saved: AestheticReport | null; view: View } {
  const saved = loadReport();
  const lastView = loadLastView();
  return {
    saved,
    view: lastView === 'report' && saved ? 'report' : 'home',
  };
}

const BOOT = readBootState();

function stripLocationHash(): void {
  if (typeof window !== 'undefined' && window.location.hash) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
}

function scrollPageTop(): void {
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const [view, setView] = useState<View>(BOOT.view);
  const [savedReport, setSavedReport] = useState<AestheticReport | null>(BOOT.saved);
  const [activeReport, setActiveReport] = useState<AestheticReport | null>(BOOT.saved);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [run, setRun] = useState<RunState>(IDLE_RUN);
  const [focusSignal, setFocusSignal] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTarget, setSettingsTarget] = useState<SettingsSection | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cancelIntentRef = useRef(false);
  const toastIdRef = useRef(0);
  const storageWarnedRef = useRef(false);

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => {
      setToast((previous) => (previous && previous.id === toast.id ? null : previous));
    }, 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121110' : '#fafaf9');
  }, [theme]);

  useEffect(() => {
    const ok = saveSettings(settings);
    if (!ok && !storageWarnedRef.current) {
      storageWarnedRef.current = true;
      showToast('浏览器未能保存设置；当前修改只在本次页面会话中有效。', 'warn');
    }
  }, [settings, showToast]);

  useEffect(() => {
    if (view === 'report' && activeReport && !activeReport.meta.isDemo) {
    document.title = `${activeReport.meta.title} · 大音希声`;
  } else {
    document.title = '大音希声 · 从声音中描摹审美的脉络';
    }
  }, [view, activeReport]);

  const llmReady = isLLMConfigured(settings);
  const provider = getProvider(settings.providerId);
  const llmLabel = settings.providerId === 'custom' ? '自定义' : provider.shortName;

  const llmDetail = `${settings.model || '未填模型'} · ${settings.apiBase || '未填地址'}`;

  const openSettings = useCallback(
    (target: SettingsSection | null = null, notice: string | null = null) => {
      setSettingsTarget(target);
      setSettingsNotice(notice);
      setSettingsOpen(true);
    },
    [],
  );

  const handleOpenSettings = useCallback(
    (target?: SettingsSection) => openSettings(target ?? null, null),
    [openSettings],
  );

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsTarget(null);
    setSettingsNotice(null);
  }, []);

  const ensureConnections = (): boolean => {
    const llmError = validateLLMConfig({
      apiBase: settings.apiBase,
      apiKey: settings.apiKey,
      model: settings.model,
    });
    if (llmError) {
      openSettings('llm', `${llmError.title}：${llmError.hint ?? llmError.detail}`);
      return false;
    }
    return true;
  };

  const runGeneration = async (
    shareInput: string,
    cached?: { playlist: ParsedPlaylist; analysis: AnalysisInput },
  ): Promise<void> => {
    if (!cached) {
      const inputProblem = validateShareInput(shareInput);
      if (inputProblem) {
        setInputError(inputProblem);
        inputRef.current?.focus();
        return;
      }
    }
    if (!ensureConnections()) return;

    abortRef.current?.abort();
    cancelIntentRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    let playlist: ParsedPlaylist | null = cached?.playlist ?? null;
    let analysis: AnalysisInput | null = cached?.analysis ?? null;

    setInputError(null);
    setRun({
      phase: cached ? 'thinking' : 'parsing',
      input: shareInput,
      playlist,
      analysis,
      receivedChars: 0,
      reasoningChars: 0,
      startedAt,
      error: null,
    });

    try {
      if (!playlist || !analysis) {
        playlist = await fetchBuiltinPlaylist({
          shareInput,
          signal: controller.signal,
        });
        // Full analysis: every track is sent to the model. Very large playlists
        // may exceed a model's context window; the error panel then asks for a
        // larger-context model (or a TXT round-trip through GoMusic).
        analysis = prepareAnalysisInput(playlist, playlist.tracks.length);
        if (controller.signal.aborted) throw new RequestCancelledError();
        setRun((previous) => ({
          ...previous,
          phase: 'thinking',
          playlist,
          analysis,
        }));
      }

      const prompt = buildPrompt(analysis, settings.lens);
      const result = await generateReportText({
        apiBase: settings.apiBase,
        apiKey: settings.apiKey,
        model: settings.model,
        system: prompt.system,
        user: prompt.user,
        signal: controller.signal,
        onProgress: ({ contentChars, reasoningChars }) => {
          setRun((previous) =>
            previous.phase === 'thinking' || previous.phase === 'parsing'
              ? {
                  ...previous,
                  phase: 'thinking',
                  receivedChars: contentChars,
                  reasoningChars,
                }
              : previous,
          );
        },
      });

      if (controller.signal.aborted) throw new RequestCancelledError();
      setRun((previous) => ({
        ...previous,
        phase: 'finalizing',
        receivedChars: result.text.length,
      }));

      const normalized = buildReportFromText(result.text, {
        lens: settings.lens,
        model: settings.model,
        generatedAt: new Date().toISOString(),
        playlistName: playlist.name,
        playlistSource: playlist.source,
        playlistUrl: playlist.requestedUrl,
        totalTracks: playlist.songsCount,
        upstreamTotal: playlist.totalCount,
        complete: playlist.complete,
        warnings: playlist.warnings,
        sampled: analysis.sampled,
        analysisTracks: analysis.tracks,
        originalIndices: analysis.originalIndices,
        isDemo: false,
        engine: playlist.engine ?? 'gomusic',
        dataBrief: buildPlaylistBrief(playlist),
      });

      if (controller.signal.aborted) throw new RequestCancelledError();
      const report = normalized.report;
      setActiveReport(report);
      setSavedReport(report);
      const stored = saveReport(report);
      saveLastView('report');
      setRun(IDLE_RUN);
      setView('report');
      stripLocationHash();
      scrollPageTop();

      if (!stored) {
        showToast('报告已生成，但未能自动保存；请先导出 Markdown。', 'warn');
      } else if (normalized.droppedRefs > 0) {
        showToast(
          `报告已生成；已校对并移除 ${normalized.droppedRefs} 处无法在歌单中核实的曲目引用。`,
          'info',
        );
      } else {
        showToast('报告已装帧完成。', 'success');
      }
    } catch (error) {
      if (controller.signal.aborted || isCancelledError(error)) {
        setRun(IDLE_RUN);
        if (cancelIntentRef.current) {
          showToast('已停止这次解读，歌单与配置都还在。', 'info');
        }
        cancelIntentRef.current = false;
        return;
      }
      const appError = isAppError(error)
        ? error
        : asAppError(error, {
            code: 'unexpected',
            title: '生成时遇到了意外',
            detail: '应用没能完成这次解读，可能是浏览器或网络临时出了状况。',
            hint: '请再试一次；如果问题一直出现，可以检查连接设置或换一个模型。',
            stage: playlist ? 'llm' : 'parse',
          });
      setRun((previous) => ({ ...previous, phase: 'error', error: appError }));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      cancelIntentRef.current = false;
    }
  };

  const handleSubmit = () => {
    void runGeneration(input);
  };

  const handleRetry = () => {
    const cached =
      run.playlist && run.analysis
        ? { playlist: run.playlist, analysis: run.analysis }
        : undefined;
    void runGeneration(run.input || input, cached);
  };

  const handleCancel = () => {
    if (!isRunActive(run.phase) || run.phase === 'cancelling') return;
    cancelIntentRef.current = true;
    setRun((previous) =>
      isRunActive(previous.phase) ? { ...previous, phase: 'cancelling' } : previous,
    );
    abortRef.current?.abort();
  };

  const handleResetRun = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    cancelIntentRef.current = false;
    setRun(IDLE_RUN);
    setInputError(null);
    setFocusSignal((value) => value + 1);
  };

  const handleHome = () => {
    if (view === 'report') {
      abortRef.current?.abort();
      abortRef.current = null;
      setRun(IDLE_RUN);
      setActiveReport(savedReport);
      setView('home');
      saveLastView('home');
      stripLocationHash();
      scrollPageTop();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleNew = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    cancelIntentRef.current = false;
    setRun(IDLE_RUN);
    setActiveReport(savedReport);
    setView('home');
    saveLastView('home');
    setInput('');
    setInputError(null);
    stripLocationHash();
    scrollPageTop();
    setFocusSignal((value) => value + 1);
  };

  const handleOpenSaved = () => {
    if (!savedReport) return;
    setActiveReport(savedReport);
    setView('report');
    saveLastView('report');
    stripLocationHash();
    scrollPageTop();
  };

  const handleDownload = () => {
    if (!activeReport) return;
    const ok = downloadTextFile(reportFilename(activeReport), reportToMarkdown(activeReport));
    showToast(ok ? 'Markdown 已开始下载，可直接归档或分享。' : '下载没有成功，请检查浏览器权限后重试。', ok ? 'success' : 'warn');
  };

  const handlePrint = () => {
    if (!activeReport) return;
    const previousTitle = document.title;
    document.title = `${activeReport.meta.title} · 大音希声`;
    const restore = () => {
      document.title = previousTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.setTimeout(restore, 2500);
    window.print();
  };

  const handleCopy = async () => {
    if (!activeReport) return;
    const ok = await copyToClipboard(buildShareSummary(activeReport));
    showToast(ok ? '摘要已复制，可以粘贴到聊天或备忘录。' : '浏览器没有允许写入剪贴板，可以改用下载 Markdown。', ok ? 'success' : 'warn');
  };

  const handleClearData = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    cancelIntentRef.current = false;
    clearAllLocalData();
    setSettings({ ...DEFAULT_SETTINGS });
    setTheme('light');
    setSavedReport(null);
    setActiveReport(null);
    setView('home');
    setRun(IDLE_RUN);
    setInput('');
    setInputError(null);
    setSettingsOpen(false);
    setSettingsTarget(null);
    setSettingsNotice(null);
    saveLastView('home');
    stripLocationHash();
    scrollPageTop();
    showToast('本机数据已清除：连接设置、Key、报告与偏好都已移除。', 'success');
  };

  const handleToggleTheme = () => {
    setTheme((previous) => (previous === 'light' ? 'dark' : 'light'));
  };

  const handleInputChange = (value: string) => {
    setInput(value);
    if (inputError) setInputError(null);
  };

  const handlePickTxt = () => {
    if (!llmReady) {
      openSettings('llm', '先填好模型 API Key，再上传歌单 TXT。');
      return;
    }
    fileInputRef.current?.click();
  };

  const handleTxtSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      const playlist = await readGoMusicTxtFile(file);
      if (settingsOpen) {
        setSettingsOpen(false);
        setSettingsTarget(null);
        setSettingsNotice(null);
      }
      const analysis = prepareAnalysisInput(playlist, playlist.tracks.length);
      await runGeneration(playlist.requestedUrl || playlist.name, { playlist, analysis });
    } catch (error) {
      const message = isAppError(error)
        ? `${error.title}：${error.detail}`
        : 'TXT 没能读取，请确认是 GoMusic 导出的歌单文件。';
      showToast(message, 'warn');
    }
  };

  const settingsSheet = settingsOpen ? (
    <SettingsSheet
      settings={settings}
      onChange={(patch) => setSettings((previous) => ({ ...previous, ...patch }))}
      onClose={handleCloseSettings}
      onClearData={handleClearData}
      target={settingsTarget}
      notice={settingsNotice}
    />
  ) : null;

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <TopBar
        view={view}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onHome={handleHome}
        onOpenSettings={() => openSettings(null, null)}
        onDownload={handleDownload}
        onPrint={handlePrint}
        onNew={handleNew}
        llmReady={llmReady}
      />

      <main id="main-content" tabIndex={-1}>
        {view === 'home' ? (
          <Home
            key="home"
            input={input}
            onInputChange={handleInputChange}
            inputError={inputError}
            onSubmit={handleSubmit}
            onOpenSettings={handleOpenSettings}
            onPickTxt={handlePickTxt}
            run={run}
            onCancelRun={handleCancel}
            onRetryRun={handleRetry}
            onResetRun={handleResetRun}
            llmReady={llmReady}
            llmLabel={llmLabel}
            llmDetail={llmDetail}
            inputRef={inputRef}
            focusSignal={focusSignal}
            savedReport={savedReport}
            onOpenSaved={handleOpenSaved}
          />
        ) : activeReport ? (
          <ReportView
            key={`${activeReport.meta.generatedAt}-${activeReport.meta.title}`}
            report={activeReport}
            onNew={handleNew}
            onDownload={handleDownload}
            onPrint={handlePrint}
            onCopy={handleCopy}
          />
        ) : null}
      </main>

      {settingsSheet}
      {createPortal(
        <div role="region" aria-label="上传 GoMusic 歌单 TXT">
          <input
            ref={fileInputRef}
            className="sr-only"
            type="file"
            accept=".txt,text/plain"
            tabIndex={-1}
            aria-label="选择 GoMusic 歌单 TXT 文件"
            onChange={handleTxtSelected}
          />
        </div>,
        document.body,
      )}

      {toast ? (
        <div className="toast-layer" role="status" aria-live="polite">
          <div className={`toast toast--${toast.kind} glass`}>
            {toast.kind === 'success' ? (
              <CheckCircle2 size={16} aria-hidden="true" />
            ) : toast.kind === 'warn' ? (
              <AlertTriangle size={16} aria-hidden="true" />
            ) : (
              <Info size={16} aria-hidden="true" />
            )}
            <span>{toast.message}</span>
            <button
              type="button"
              className="toast__close"
              aria-label="关闭提示"
              onClick={() => setToast(null)}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
