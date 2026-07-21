import { useRef } from 'react';

export interface TalkButtonProps {
  /** Disabled during thinking / responding (parent decides). */
  disabled?: boolean;
  onPressStart: () => void;
  onPressEnd: () => void;
}

/**
 * Hold-to-talk button (Task 7 / AC-2).
 * pointerdown starts; pointerup ends; pointerleave / pointercancel while
 * pressed are treated as release (plan Task 7).
 */
export default function TalkButton({
  disabled = false,
  onPressStart,
  onPressEnd,
}: TalkButtonProps) {
  const pressedRef = useRef(false);

  const begin = () => {
    if (disabled || pressedRef.current) return;
    pressedRef.current = true;
    onPressStart();
  };

  const end = () => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    onPressEnd();
  };

  return (
    <button
      type="button"
      className="talk-button"
      disabled={disabled}
      onPointerDown={begin}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      按住说话
    </button>
  );
}
