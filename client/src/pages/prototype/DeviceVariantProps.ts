// PROTOTYPE — throwaway. Shared props contract for device UI variants.
// Question: what should the EchoDiary device look like? (see NOTES.md)
import type { DeviceCtx, DeviceState } from '../../machine/deviceState';

export interface DeviceVariantProps {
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
  onPressStart: () => void;
  onPressEnd: () => void;
  onSubmitText: (text: string) => void;
  onFinish: () => void;
  onRetry: () => void;
  onGiveUp: () => void;
}

/** Shared state-word labels so variants agree on vocabulary. */
export const STATE_WORD: Record<DeviceState, string> = {
  idle: '静候',
  listening: '在听',
  thinking: '整理',
  responding: '回应',
  error: '走神了',
};
