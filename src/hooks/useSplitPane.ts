import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

export function useSplitPane(initialPercent = 58) {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [splitPercent, setSplitPercent] = useState(initialPercent);
  const [isStacked, setIsStacked] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 820px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 820px)');
    const onChange = (e: MediaQueryListEvent) => setIsStacked(e.matches);
    setIsStacked(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const rect = workspace.getBoundingClientRect();
    const vertical = isStacked;

    const onMove = (moveEvent: PointerEvent) => {
      const pct = vertical
        ? ((moveEvent.clientY - rect.top) / rect.height) * 100
        : ((moveEvent.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(25, Math.min(80, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = vertical ? 'row-resize' : 'col-resize';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleDividerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const decKey = isStacked ? 'ArrowUp' : 'ArrowLeft';
    const incKey = isStacked ? 'ArrowDown' : 'ArrowRight';
    if (e.key === decKey) {
      e.preventDefault();
      setSplitPercent((p) => Math.max(25, p - 4));
    } else if (e.key === incKey) {
      e.preventDefault();
      setSplitPercent((p) => Math.min(80, p + 4));
    }
  };

  return {
    workspaceRef,
    splitPercent,
    isStacked,
    startResize,
    handleDividerKeyDown,
  };
}
