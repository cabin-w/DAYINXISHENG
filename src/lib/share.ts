import type { AestheticReport } from '../types/report';
import { formatDate, formatNumber } from './format';

/** A compact, copy-friendly summary; full nuance lives on the page and in Markdown. */
export function buildShareSummary(report: AestheticReport): string {
  const { meta } = report;
  const range = `${formatNumber(meta.totalTracks)} 首`;
  return [
    `《${meta.title}》`,
    `${meta.subtitle}`,
    '',
    `我的审美原型：${meta.archetype} · ${meta.archetypeEn}`,
    meta.essence,
    '',
    `关键词：${meta.keywords.join(' / ')}`,
    `歌单：《${meta.playlistName}》 · ${range} · ${formatDate(meta.generatedAt)}`,
    '',
    '—— 大音希声 · 从声音中描摹审美的脉络',
  ].join('\n');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy selection-based copy path.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8'): boolean {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}
