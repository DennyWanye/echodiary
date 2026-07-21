/**
 * DeviceThemeProps — shared props contract for the two production device
 * themes (OrbDevice 光球 / TapeDevice 答录机, AC-12), promoted from the
 * prototype's DeviceVariantProps after the orb+tape verdict
 * (plans/voice-diary/prototype-verdict.md).
 *
 * v2 extensions:
 * - speaking: TTS is reading the reply aloud (AC-13 "在说话" motion).
 * - moodTint: today's mood color for the idle orb body (AC-15).
 */
import type { DeviceCtx, DeviceState } from '../../machine/deviceState';

export interface DeviceThemeProps {
  state: DeviceState;
  ctx: DeviceCtx;
  dailyPrompt?: string;
  interimText: string;
  streamText: string;
  errorMessage?: string;
  idleHint?: string;
  savedNotice: boolean;
  showTextInput: boolean;
  textPrefill?: string;
  busy: boolean;
  /** TTS is currently reading the last reply aloud (AC-13). */
  speaking: boolean;
  /**
   * Today's mood color (hex) for the orb's idle body (AC-15).
   * undefined → default warm white. Only applied when idle with no open session.
   */
  moodTint?: string;
  onPressStart: () => void;
  onPressEnd: () => void;
  onSubmitText: (text: string) => void;
  onFinish: () => void;
  onRetry: () => void;
  onGiveUp: () => void;
}

/** Shared state-word labels so themes agree on vocabulary. */
export const STATE_WORD: Record<DeviceState, string> = {
  idle: '静候',
  listening: '在听',
  thinking: '整理',
  responding: '回应',
  error: '走神了',
};

/** Theme registry (AC-12): persisted under localStorage `echodiary-theme`. */
export type ThemeKey = 'orb' | 'tape';

export const THEME_LABEL: Record<ThemeKey, string> = {
  orb: '光球',
  tape: '答录机',
};
