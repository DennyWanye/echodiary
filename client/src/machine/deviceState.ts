/**
 * Device state machine (Task 7, per ARCHITECTURE §1).
 *
 * Five states drive the status light / screen / button together:
 *   idle → listening   (press talk button)
 *   idle → thinking    (direct text submit)
 *   listening → thinking (release & submit)
 *   listening → idle   (empty transcript guard, plan Task 8 — no request sent)
 *   thinking → responding (first token)
 *   responding → idle  (stream done)
 *   thinking|responding → error (failure / timeout / stream break)
 *   error → thinking   (retry)
 *   error → idle       (give up)
 *
 * Orthogonal context: the five states describe "what the device is doing";
 * ctx describes "what the screen should show".
 */

export type DeviceState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'responding'
  | 'error';

export interface DeviceCtx {
  /** A diary session is open (there is at least one exchange not yet saved-off). */
  sessionOpen: boolean;
  /** Last complete AI reply, shown on idle screen while session is open. */
  lastReply?: string;
  /** The just-submitted user text (echoed during thinking; retained for connect-phase retry). */
  draft?: string;
}

export type TransitionEventType =
  | 'PRESS_TALK' // idle → listening
  | 'SUBMIT' // listening → thinking; idle → thinking (text direct submit)
  | 'CANCEL_LISTEN' // listening → idle (empty/failed transcript)
  | 'FIRST_TOKEN' // thinking → responding
  | 'STREAM_DONE' // responding → idle
  | 'FAIL' // thinking|responding → error
  | 'RETRY' // error → thinking
  | 'GIVE_UP'; // error → idle

/** Typed transition table — the single source of truth for legal moves. */
export const TRANSITIONS: Readonly<
  Record<DeviceState, Partial<Record<TransitionEventType, DeviceState>>>
> = {
  idle: { PRESS_TALK: 'listening', SUBMIT: 'thinking' },
  listening: { SUBMIT: 'thinking', CANCEL_LISTEN: 'idle' },
  thinking: { FIRST_TOKEN: 'responding', FAIL: 'error' },
  responding: { STREAM_DONE: 'idle', FAIL: 'error' },
  error: { RETRY: 'thinking', GIVE_UP: 'idle' },
};

/**
 * Pure transition. Illegal transitions are ignored (state unchanged) and
 * logged with console.warn in dev builds.
 */
export function transition(
  state: DeviceState,
  event: TransitionEventType,
): DeviceState {
  const next = TRANSITIONS[state][event];
  if (next === undefined) {
    if (import.meta.env.DEV) {
      console.warn(
        `[deviceState] illegal transition ignored: ${state} --${event}-->`,
      );
    }
    return state;
  }
  return next;
}

/* ------------------------- reducer (state + ctx) ------------------------- */

export type DeviceEvent =
  | { type: TransitionEventType }
  | { type: 'SET_DRAFT'; draft: string }
  | { type: 'CLEAR_DRAFT' }
  | { type: 'SET_LAST_REPLY'; reply: string }
  | { type: 'OPEN_SESSION' }
  | { type: 'CLOSE_SESSION' };

export interface DeviceMachine {
  state: DeviceState;
  ctx: DeviceCtx;
}

export const initialMachine: DeviceMachine = {
  state: 'idle',
  ctx: { sessionOpen: false },
};

/**
 * Reducer for useReducer. Transition events move `state` through the typed
 * table; ctx events only touch `ctx` and are always legal.
 */
export function deviceReducer(
  machine: DeviceMachine,
  event: DeviceEvent,
): DeviceMachine {
  switch (event.type) {
    case 'SET_DRAFT':
      return { ...machine, ctx: { ...machine.ctx, draft: event.draft } };
    case 'CLEAR_DRAFT':
      return { ...machine, ctx: { ...machine.ctx, draft: undefined } };
    case 'SET_LAST_REPLY':
      return { ...machine, ctx: { ...machine.ctx, lastReply: event.reply } };
    case 'OPEN_SESSION':
      return { ...machine, ctx: { ...machine.ctx, sessionOpen: true } };
    case 'CLOSE_SESSION':
      // Session saved-off: reset the whole ctx so idle shows the daily prompt.
      return { ...machine, ctx: { sessionOpen: false } };
    default:
      return { ...machine, state: transition(machine.state, event.type) };
  }
}
