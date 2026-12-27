import type { Theme } from '../types/settings';
import { Brand } from './Brand';

interface TopBarProps {
  view: 'home' | 'report';
  theme: Theme;
  onToggleTheme: () => void;
  onHome: () => void;
  onOpenSettings: () => void;
  onDownload: () => void;
  onPrint: () => void;
  onNew: () => void;
  llmReady: boolean;
}

/**
 * Minimal navigation: a single mark, and plain text links. The selected
 * state (if any) is always a hairline underline — no pills, no icons.
 */
export function TopBar({
  view,
  theme,
  onToggleTheme,
  onHome,
  onOpenSettings,
  onDownload,
  onPrint,
  onNew,
  llmReady,
}: TopBarProps) {
  const themeLabel = theme === 'light' ? '切换到夜幕模式' : '切换到晨光模式';
  const configLabel = llmReady ? '连接已就绪' : '模型待配置';

  return (
    <header className="topbar-wrap">
      <div className="topbar">
        <Brand onClick={onHome} />

        {view === 'home' ? (
          <nav className="topbar__actions" aria-label="全局操作">
            <button
              type="button"
              className="topbar__text"
              onClick={onToggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
            >
              {theme === 'light' ? '夜幕' : '晨光'}
            </button>
            <button
              type="button"
              className="topbar__text topbar__settings"
              onClick={onOpenSettings}
              aria-label={`设置（${configLabel}）`}
              title={configLabel}
            >
              设置
            </button>
          </nav>
        ) : (
          <nav className="topbar__actions" aria-label="报告操作">
            <button
              type="button"
              className="topbar__text"
              onClick={onToggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
            >
              {theme === 'light' ? '夜幕' : '晨光'}
            </button>
            <button
              type="button"
              className="topbar__text topbar__tool"
              onClick={onDownload}
              aria-label="下载 Markdown 报告"
              title="下载 Markdown"
            >
              下载
            </button>
            <button
              type="button"
              className="topbar__text topbar__tool"
              onClick={onPrint}
              aria-label="打印或保存为 PDF"
              title="打印 / PDF"
            >
              打印
            </button>
            <button type="button" className="topbar__new" onClick={onNew}>
              新解读
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
