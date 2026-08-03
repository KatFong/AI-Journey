import { useEffect, useState } from 'react';

/** 依 version / deps 重新跑 async DB query，畫面用。 */
export function useAsyncQuery<T>(
  factory: () => Promise<T>,
  deps: readonly unknown[],
  initial: T,
): T {
  const [value, setValue] = useState<T>(initial);

  useEffect(() => {
    let cancelled = false;
    factory()
      .then((next) => {
        if (!cancelled) setValue(next);
      })
      .catch((err) => {
        console.error('useAsyncQuery failed', err);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return value;
}
