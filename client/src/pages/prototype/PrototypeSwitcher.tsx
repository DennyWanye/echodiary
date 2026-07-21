// PROTOTYPE — throwaway. Floating variant switcher (dev-only; caller gates on DEV).
// Plan: four variants of the device home, switchable via ?variant=, on the existing / route.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import './variants.css';

export type VariantEntry = [key: string, label: string];

export default function PrototypeSwitcher({
  variants,
  current,
}: {
  variants: VariantEntry[];
  current: string;
}) {
  const [, setSearchParams] = useSearchParams();
  const idx = Math.max(0, variants.findIndex(([k]) => k === current));
  const go = (delta: number) => {
    const next = variants[(idx + delta + variants.length) % variants.length];
    if (next) setSearchParams({ variant: next[0] }, { replace: true });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="pv-switch">
      <button onClick={() => go(-1)} aria-label="上一个变体">‹</button>
      <span className="pv-switch-label">
        {variants[idx]?.[0]} — {variants[idx]?.[1]}
      </span>
      <button onClick={() => go(1)} aria-label="下一个变体">›</button>
    </div>
  );
}
