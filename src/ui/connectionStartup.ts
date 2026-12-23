// Retry each failed subscription or snapshot independently, keeping healthy listeners live.
export function createConnectionStartup(setRetrying: (retrying: boolean) => void) {
  let disposed = false;
  const cleanups: (() => void)[] = [];
  const retryTimers = new Set<number>();
  function initialize(start: () => Promise<void | (() => void)>) {
    let delay = 1000;
    let retry: number | undefined;
    async function attempt() {
      try {
        const cleanup = await start();
        if (disposed) {
          cleanup?.();
          return;
        }
        if (cleanup) cleanups.push(cleanup);
        if (retry !== undefined) retryTimers.delete(retry);
        setRetrying(retryTimers.size > 0);
      } catch {
        if (disposed) return;
        setRetrying(true);
        if (retry !== undefined) retryTimers.delete(retry);
        retry = window.setTimeout(() => void attempt(), delay);
        retryTimers.add(retry);
        delay = Math.min(delay * 2, 30_000);
      }
    }
    void attempt();
  }

  return {
    initialize,
    dispose() {
      disposed = true;
      for (const timer of retryTimers) window.clearTimeout(timer);
      for (const cleanup of cleanups) cleanup();
    },
  };
}
