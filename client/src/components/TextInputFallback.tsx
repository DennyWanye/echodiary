import { useEffect, useState } from 'react';

export interface TextInputFallbackProps {
  /** Same submit pipeline as voice input (AC-2). */
  onSubmit: (text: string) => void;
  /** Disabled during thinking / responding. */
  disabled?: boolean;
  /** Prefill (e.g. ctx.draft after a connect-phase failure, plan Task 9). */
  initialValue?: string;
  placeholder?: string;
}

/**
 * Text input fallback (Task 7 / AC-2): used when speech is unavailable,
 * fails, or the user prefers typing. Submits trimmed non-empty text only.
 */
export default function TextInputFallback({
  onSubmit,
  disabled = false,
  initialValue,
  placeholder = '写下想说的话……',
}: TextInputFallbackProps) {
  const [value, setValue] = useState(initialValue ?? '');

  // Sync when the parent injects a new prefill (connect-failure draft).
  useEffect(() => {
    if (initialValue !== undefined) setValue(initialValue);
  }, [initialValue]);

  const submit = () => {
    const text = value.trim();
    if (text === '' || disabled) return;
    onSubmit(text);
    setValue('');
  };

  return (
    <div className="text-fallback">
      <textarea
        className="text-fallback-input"
        rows={2}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button
        type="button"
        className="text-fallback-send"
        disabled={disabled || value.trim() === ''}
        onClick={submit}
      >
        发送
      </button>
    </div>
  );
}
