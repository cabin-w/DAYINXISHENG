import type { AppError } from '../lib/errors';
import type { AnalysisInput, ParsedPlaylist } from './playlist';

export type RunPhase = 'idle' | 'parsing' | 'thinking' | 'finalizing' | 'cancelling' | 'error';

export interface RunState {
  phase: RunPhase;
  input: string;
  playlist: ParsedPlaylist | null;
  analysis: AnalysisInput | null;
  receivedChars: number;
  reasoningChars: number;
  startedAt: number;
  error: AppError | null;
}

export const IDLE_RUN: RunState = {
  phase: 'idle',
  input: '',
  playlist: null,
  analysis: null,
  receivedChars: 0,
  reasoningChars: 0,
  startedAt: 0,
  error: null,
};

export function isRunActive(phase: RunPhase): boolean {
  return phase === 'parsing' || phase === 'thinking' || phase === 'finalizing' || phase === 'cancelling';
}
