import { useEffect, useState } from "react";

/**
 * The time now, refreshed every `everyMs`. For figures worked out from the
 * clock while drawing (minutes waited, days left): calling Date.now() during
 * render gave a different answer on every re-render and none at all while
 * nothing else changed - a queue kept live by the socket showed the wait as of
 * its last refetch.
 */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}
