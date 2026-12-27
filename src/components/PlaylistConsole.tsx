import { useId, useState, type RefObject } from 'react';
import { AlertCircle, ArrowRight, Clipboard, Link2, X } from 'lucide-react';

interface PlaylistConsoleProps {
  input: string;
  onInputChange: (value: string) => void;
  inputError: string | null;
  onSubmit: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

/**
 * The whole input surface: one link row, one action row. No helper copy, no
 * secondary panels; missing configuration is handled in the settings sheet.
 */
export function PlaylistConsole({
  input,
  onInputChange,
  inputError,
  onSubmit,
  inputRef,
}: PlaylistConsoleProps) {
  const fieldId = useId();
  const errorId = useId();
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const updateInput = (value: string) => {
    setPasteNotice(null);
    onInputChange(value);
  };

  const handlePaste = async () => {
    setPasteNotice(null);
    try {
      if (!navigator.clipboard?.readText) {
        setPasteNotice('请长按输入框粘贴');
        inputRef.current?.focus();
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setPasteNotice('剪贴板里没有文字');
        inputRef.current?.focus();
        return;
      }
      updateInput(text.trim());
      inputRef.current?.focus();
    } catch {
      setPasteNotice('请长按输入框粘贴');
      inputRef.current?.focus();
    }
  };

  return (
    <form
      className="composer glass"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      noValidate
    >
      <label htmlFor={fieldId} className="sr-only">
        公开歌单分享链接或分享文案
      </label>
      <div className={`composer__row ${inputError ? 'is-invalid' : ''}`}>
        <Link2 size={17} className="composer__icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={fieldId}
          type="text"
          inputMode="url"
          value={input}
          onChange={(event) => updateInput(event.target.value)}
          placeholder="粘贴网易云歌单链接"
          maxLength={4096}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={inputError ? 'true' : undefined}
          aria-describedby={inputError ? errorId : undefined}
        />
        {input ? (
          <button
            type="button"
            className="composer__clear"
            onClick={() => {
              updateInput('');
              inputRef.current?.focus();
            }}
            aria-label="清空输入"
          >
            <X size={15} />
          </button>
        ) : null}
        <button type="button" className="composer__paste" onClick={handlePaste}>
          <Clipboard size={13} aria-hidden="true" />
          粘贴
        </button>
      </div>

      {inputError ? (
        <p id={errorId} className="composer__error" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {inputError}
        </p>
      ) : null}

      {pasteNotice ? (
        <p className="composer__hint" role="status">
          {pasteNotice}
        </p>
      ) : null}

      <button type="submit" className="composer__submit">
        <span>生成报告</span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}
