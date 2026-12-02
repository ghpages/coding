import { useCallback, useEffect, useRef, useState } from 'react';

export function useCopyFeedback(action: () => Promise<boolean>, resetMs = 1800) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const trigger = useCallback(async () => {
    const ok = await action();
    if (ok) {
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, resetMs);
    }
    return ok;
  }, [action, resetMs]);

  return { copied, trigger };
}
