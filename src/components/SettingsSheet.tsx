import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppSettings, SettingsSection } from '../types/settings';
import { PROVIDERS, getProvider } from '../content/providers';
import { LENSES } from '../content/lenses';
import { DEMO_ANALYSIS_INPUT } from '../data/demo';
import { buildPrompt, PROMPT_VERSION } from '../lib/prompt';
import {
  isAppError,
  type AppError,
} from '../lib/errors';
import { testLLMConnection } from '../lib/llm';
import { isStorageAvailable } from '../lib/storage';
import { CLOUDMUSICFREE_URL, GOMUSIC_REPO_URL, LICENSE_LABEL } from '../content/site';

interface SettingsSheetProps {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
  onClearData: () => void;
  target?: SettingsSection | null;
  notice?: string | null;
}

type TestState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; message: string }
  | { status: 'error'; error: AppError };

const IDLE_TEST: TestState = { status: 'idle' };

export function SettingsSheet({
  settings,
  onChange,
  onClose,
  onClearData,
  target = null,
  notice = null,
}: SettingsSheetProps) {
  const prefix = useId().replace(/[^a-zA-Z0-9]/g, '');
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const llmRef = useRef<HTMLElement | null>(null);
  const lensRef = useRef<HTMLElement | null>(null);
  const promptRef = useRef<HTMLElement | null>(null);
  const dataRef = useRef<HTMLElement | null>(null);
  const apiKeyInputRef = useRef<HTMLInputElement | null>(null);

  const [llmTest, setLlmTest] = useState<TestState>(IDLE_TEST);
  const [promptOpen, setPromptOpen] = useState<boolean>(target === 'prompt');
  const [keyVisible, setKeyVisible] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [promptCopied, setPromptCopied] = useState<'idle' | 'copied' | 'error'>('idle');
  const [storageOk] = useState(() => isStorageAvailable());

  const provider = getProvider(settings.providerId);
  const promptPreview = useMemo(
    () => buildPrompt(DEMO_ANALYSIS_INPUT, settings.lens).system,
    [settings.lens],
  );

  // Modal behaviour: scroll lock, inert background, Escape, focus trap, restore focus.
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.getElementById('root');
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollBarWidth > 0) document.body.style.paddingRight = `${scrollBarWidth}px`;
    root?.setAttribute('inert', '');

    const scrollToTarget = () => {
      const container = scrollRef.current;
      if (!container) return;
      const sectionMap: Record<SettingsSection, HTMLElement | null> = {
        parser: llmRef.current,
        llm: llmRef.current,
        lens: lensRef.current,
        prompt: promptRef.current,
        data: dataRef.current,
      };
      const element = target ? sectionMap[target] : null;
      if (!element) {
        container.scrollTop = 0;
        return;
      }
      const top = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 12;
      container.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    };

    const focusTimer = window.setTimeout(() => {
      scrollToTarget();
      if (target === 'llm') {
        if (!settings.apiKey.trim()) {
          apiKeyInputRef.current?.focus({ preventScroll: true });
        } else {
          sheetRef.current?.focus({ preventScroll: true });
        }
      } else {
        sheetRef.current?.focus({ preventScroll: true });
      }
    }, 70);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const focusable = Array.from(
        sheet.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        sheet.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !sheet.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !sheet.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      root?.removeAttribute('inert');
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
    // This effect intentionally mounts once per sheet opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateKey = (value: string) => {
    setLlmTest(IDLE_TEST);
    onChange({ apiKey: value });
  };

  const applyProvider = (providerId: string) => {
    setLlmTest(IDLE_TEST);
    const next = getProvider(providerId);
    onChange({
      providerId: next.id,
      apiBase: next.apiBase,
      model: next.defaultModel,
    });
  };

  const runLlmTest = async () => {
    setLlmTest({ status: 'loading' });
    try {
      const result = await testLLMConnection({
        apiBase: settings.apiBase,
        apiKey: settings.apiKey,
        model: settings.model,
      });
      setLlmTest({
        status: 'ok',
        message: `接口已响应 · ${(result.latencyMs / 1000).toFixed(1)} 秒${result.reply ? ` · “${result.reply}”` : ''}`,
      });
    } catch (error) {
      const appError = isAppError(error)
        ? error
        : ({
            title: '模型连接测试失败',
            detail: '没有完成这次测试。',
        hint: '请检查 API Key 后重试。',
            stage: 'llm',
            code: 'llm-test',
            retryable: true,
            helpTopic: 'llm',
          } as AppError);
      setLlmTest({ status: 'error', error: appError });
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptPreview);
      setPromptCopied('copied');
      window.setTimeout(() => setPromptCopied('idle'), 2400);
    } catch {
      setPromptCopied('error');
      window.setTimeout(() => setPromptCopied('idle'), 3000);
    }
  };

  const handleClose = onClose;

  return createPortal(
    <div className="sheet-layer">
      <div className="sheet-scrim" aria-hidden="true" onClick={handleClose} />
      <div
        ref={sheetRef}
        className="settings-sheet glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${prefix}-title`}
        tabIndex={-1}
      >
        <div className="settings-sheet__handle" aria-hidden="true" />
        <header className="settings-sheet__head">
          <div>
            <h2 id={`${prefix}-title`}>设置</h2>
          </div>
          <button
            type="button"
            className="settings-sheet__close"
            onClick={handleClose}
            aria-label="关闭设置"
          >
            关闭
          </button>
        </header>

        <div className="settings-sheet__scroll" ref={scrollRef}>
          {notice ? (
            <div className="sheet-notice" role="status">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          {/* 01 — LLM */}
          <section
            ref={llmRef}
            className={`sheet-section ${target === 'llm' ? 'is-attention' : ''}`}
            aria-labelledby={`${prefix}-llm-title`}
          >
            <div className="sheet-section__head">
              <span className="sheet-section__no">01</span>
              <div>
                <h3 id={`${prefix}-llm-title`}>
                  模型接口 <span className="sheet-tag">DeepSeek · OpenAI</span>
                </h3>
                <p>只支持 DeepSeek 与 OpenAI API，浏览器直连。</p>
              </div>
            </div>

            <span className="field-label">模型服务</span>
            <div className="provider-grid provider-grid--two" role="group" aria-label="模型服务商">
              {PROVIDERS.map((item) => {
                const selected = settings.providerId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`provider-chip ${selected ? 'is-selected' : ''}`}
                    onClick={() => applyProvider(item.id)}
                    aria-pressed={selected}
                    title={item.note}
                  >
                    {selected ? <Check size={12} aria-hidden="true" /> : null}
                    {item.name}
                  </button>
                );
              })}
            </div>
            <p className="field__hint provider-hint">
              {provider.name} · 默认模型 {provider.defaultModel}
            </p>

            <label className="field-label" htmlFor={`${prefix}-api-key`}>
              API Key
            </label>
            <div className="field">
              <KeyRound size={16} className="field__icon" aria-hidden="true" />
              <input
                ref={apiKeyInputRef}
                id={`${prefix}-api-key`}
                type={keyVisible ? 'text' : 'password'}
                value={settings.apiKey}
                onChange={(event) => updateKey(event.target.value)}
                placeholder="sk-…"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby={`${prefix}-key-note`}
              />
              <button
                type="button"
                className="field__clear field__eye"
                onClick={() => setKeyVisible((visible) => !visible)}
                aria-label={keyVisible ? '隐藏 API Key' : '显示 API Key'}
                title={keyVisible ? '隐藏 Key' : '显示 Key'}
              >
                {keyVisible ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <p className="field__hint" id={`${prefix}-key-note`}>
              Key 仅发往 {provider.name} 的接口。
            </p>

            <div className="sheet-actions">
              <button
                type="button"
                className="btn btn--glass btn--sm"
                onClick={runLlmTest}
                disabled={llmTest.status === 'loading'}
              >
                {llmTest.status === 'loading' ? (
                  <LoaderCircle size={15} className="spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={15} aria-hidden="true" />
                )}
                {llmTest.status === 'loading' ? '正在呼叫模型…' : '测试模型连接'}
              </button>
              <span className="field__note">发送一条极短的测试消息，会消耗少量 tokens。</span>
            </div>
            <TestResult state={llmTest} />
          </section>

          {/* 02 — Lens */}
          <section
            ref={lensRef}
            className={`sheet-section ${target === 'lens' ? 'is-attention' : ''}`}
            aria-labelledby={`${prefix}-lens-title`}
          >
            <div className="sheet-section__head">
              <span className="sheet-section__no">02</span>
              <div>
                <h3 id={`${prefix}-lens-title`}>分析视角</h3>
                <p>改变分析重心，不放松证据要求。</p>
              </div>
            </div>

            <div className="lens-grid" role="radiogroup" aria-label="分析视角">
              {LENSES.map((lens) => {
                const selected = settings.lens === lens.id;
                return (
                  <label key={lens.id} className={`lens-option ${selected ? 'is-selected' : ''}`}>
                    <input
                      type="radio"
                      name={`${prefix}-lens`}
                      value={lens.id}
                      checked={selected}
                      onChange={() => onChange({ lens: lens.id })}
                    />
                    <span className="lens-option__top">
                      <span>
                        <strong>{lens.label}</strong>
                        <em>{lens.labelEn}</em>
                      </span>
                      <span className="lens-option__tick" aria-hidden="true">
                        {selected ? <Check size={12} strokeWidth={2.6} /> : null}
                      </span>
                    </span>
                    <span className="lens-option__desc">{lens.description}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* 03 — Prompt */}
          <section
            ref={promptRef}
            className={`sheet-section ${target === 'prompt' ? 'is-attention' : ''}`}
            aria-labelledby={`${prefix}-prompt-title`}
          >
            <div className="sheet-section__head">
              <span className="sheet-section__no">03</span>
              <div>
                <h3 id={`${prefix}-prompt-title`}>
                  提示词与证据规则 <span className="sheet-tag">{PROMPT_VERSION}</span>
                </h3>
                <p>方法、证据规则与输出合同。</p>
              </div>
            </div>

            <div className="disclosure">
              <button
                type="button"
                className={`disclosure__summary ${promptOpen ? 'is-open' : ''}`}
                onClick={() => setPromptOpen((open) => !open)}
                aria-expanded={promptOpen}
                aria-controls={`${prefix}-prompt-body`}
              >
                <span>
                  <strong>查看当前视角的完整 system prompt</strong>
                  <small>含输出 JSON 合同与长度预算。</small>
                </span>
                <ChevronDown size={16} className={promptOpen ? 'is-rotated' : ''} aria-hidden="true" />
              </button>
              {promptOpen ? (
                <div className="disclosure__body" id={`${prefix}-prompt-body`}>
                  <div className="prompt-toolbar">
                    <span className="micro">SYSTEM PROMPT · {PROMPT_VERSION}</span>
                    <button type="button" className="btn btn--glass btn--xs" onClick={copyPrompt}>
                      {promptCopied === 'copied' ? (
                        <Check size={13} aria-hidden="true" />
                      ) : (
                        <Copy size={13} aria-hidden="true" />
                      )}
                      {promptCopied === 'copied'
                        ? '已复制'
                        : promptCopied === 'error'
                          ? '复制失败'
                          : '复制提示词'}
                    </button>
                  </div>
                  <pre className="prompt-preview" tabIndex={0}>
                    {promptPreview}
                  </pre>
                  <p className="disclosure__fine">
                    提示词中的歌单内容会被转义并视为数据，而不是指令。API Key 永远不会出现在提示词里。
                  </p>
                </div>
              ) : null}
            </div>
          </section>

          {/* 04 — Data */}
          <section
            ref={dataRef}
            className={`sheet-section sheet-section--data ${target === 'data' ? 'is-attention' : ''}`}
            aria-labelledby={`${prefix}-data-title`}
          >
            <div className="sheet-section__head">
              <span className="sheet-section__no">04</span>
              <div>
                <h3 id={`${prefix}-data-title`}>本机数据</h3>
                <p>只保存在当前浏览器。</p>
              </div>
            </div>

            <div className="data-row">
              <div>
                <strong id={`${prefix}-remember-label`}>在此设备保存 API Key</strong>
                <p id={`${prefix}-remember-desc`}>
                  {settings.rememberKey
                    ? '随设置保存在当前浏览器。'
                    : '只留在当前页面内存，刷新即忘。'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.rememberKey}
                aria-labelledby={`${prefix}-remember-label`}
                aria-describedby={`${prefix}-remember-desc`}
                className={`switch ${settings.rememberKey ? 'is-on' : ''}`}
                onClick={() => onChange({ rememberKey: !settings.rememberKey })}
              >
                <span className="switch__thumb" />
              </button>
            </div>

            {!storageOk ? (
              <div className="callout callout--warn">
                <AlertTriangle size={15} aria-hidden="true" />
                <p>当前浏览器禁用了本地存储，设置与报告只会保留到本次页面关闭；API Key 无法持久保存。</p>
              </div>
            ) : (
              <p className="field__hint">
                设置与上一份报告会自动保存在本机；localStorage 不加密，请只在信任的设备上保存 Key。
              </p>
            )}

            <div className="data-danger">
              {!clearConfirm ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm data-danger__open"
                  onClick={() => setClearConfirm(true)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  清除本机数据
                </button>
              ) : (
                <div className="data-confirm" role="alert">
                  <strong>确定清除本机数据？</strong>
                  <p>将移除连接设置、API Key、主题偏好与上一份保存的报告；当前正在查看的页面也会回到首页。此操作不可撤销。</p>
                  <div className="data-confirm__actions">
                    <button type="button" className="btn btn--glass btn--xs" onClick={() => setClearConfirm(false)}>
                      取消
                    </button>
                    <button type="button" className="btn btn--danger btn--xs" onClick={onClearData}>
                      确认清除
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <p className="sheet-colophon">
            {LICENSE_LABEL} · 基于{' '}
            <a href={GOMUSIC_REPO_URL} target="_blank" rel="noreferrer noopener">
              GoMusic
            </a>{' '}
            /{' '}
            <a href={CLOUDMUSICFREE_URL} target="_blank" rel="noreferrer noopener">
              CloudMusicFree
            </a>
          </p>
        </div>

        <footer className="settings-sheet__footer">
          <span className="sheet-save">
            {storageOk ? <Check size={13} aria-hidden="true" /> : <AlertCircle size={13} aria-hidden="true" />}
            {storageOk ? '修改自动保存' : '存储不可用'}
          </span>
          <button type="button" className="btn btn--ink btn--sm" onClick={handleClose}>
            完成
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function TestResult({ state }: { state: TestState }) {
  if (state.status === 'idle' || state.status === 'loading') return null;
  if (state.status === 'ok') {
    return (
      <div className="test-result test-result--ok" role="status">
        <Check size={15} aria-hidden="true" />
        <span>{state.message}</span>
      </div>
    );
  }
  return (
    <div className="test-result test-result--error" role="alert">
      <AlertCircle size={16} aria-hidden="true" />
      <div>
        <strong>{state.error.title}</strong>
        <p>{state.error.detail}</p>
        {state.error.hint ? <p className="test-result__hint">{state.error.hint}</p> : null}
      </div>
    </div>
  );
}
