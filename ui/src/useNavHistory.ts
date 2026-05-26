import { useCallback, useRef, useState } from "react";

export interface UseNavHistory<T> {
  readonly current: T;
  readonly push: (s: T) => void;
  readonly back: () => T | null;
  readonly forward: () => T | null;
  readonly canBack: boolean;
  readonly canForward: boolean;
  readonly len: number;
  readonly idx: number;
}

/**
 * Linear nav history with back/forward. Use a ref flag (`suppress`) when
 * applying a snapshot from back/forward so the caller's downstream effect
 * doesn't immediately push the same snapshot again.
 */
export function useNavHistory<T>(initial: T, eq: (a: T, b: T) => boolean): UseNavHistory<T> {
  const [stack, setStack] = useState<T[]>([initial]);
  const [idx, setIdx] = useState(0);

  const push = useCallback(
    (s: T) => {
      const truncated = stack.slice(0, idx + 1);
      const last = truncated[truncated.length - 1];
      if (last !== undefined && eq(last, s)) return;
      const next = [...truncated, s];
      setStack(next);
      setIdx(next.length - 1);
    },
    [stack, idx, eq]
  );

  const back = useCallback((): T | null => {
    if (idx <= 0) return null;
    const next = idx - 1;
    setIdx(next);
    return stack[next] ?? null;
  }, [idx, stack]);

  const forward = useCallback((): T | null => {
    if (idx >= stack.length - 1) return null;
    const next = idx + 1;
    setIdx(next);
    return stack[next] ?? null;
  }, [idx, stack]);

  return {
    current: stack[idx]!,
    push,
    back,
    forward,
    canBack: idx > 0,
    canForward: idx < stack.length - 1,
    len: stack.length,
    idx,
  };
}

/**
 * Helper for using a ref-flag to suppress one downstream effect run after
 * apply. Pattern:
 *   const { suppress, take } = useApplySuppress();
 *   useEffect(() => { if (take()) return; push(snapshot); }, [...deps]);
 *   const apply = (s) => { suppress(); setX(s.x); setY(s.y); };
 */
export function useApplySuppress() {
  const ref = useRef(false);
  return {
    suppress: () => {
      ref.current = true;
    },
    take: () => {
      const v = ref.current;
      ref.current = false;
      return v;
    },
  };
}
