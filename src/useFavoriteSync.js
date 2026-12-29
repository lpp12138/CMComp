import { useEffect, useMemo, useRef, useState } from "react";
import { createFavoriteQueue } from "./favoriteQueue.js";
import { syncFavorite } from "./agent.js";
import { personalApi } from "./personal.js";

// The persisted revision is the queue entry. Remounting or reconnecting
// resumes unsent edits, while a failed revision waits for an explicit retry.
export function useFavoriteSync({ booths, event, enabled, local, refresh }) {
  const queue = useRef(null);
  const [errors, setErrors] = useState(new Map());
  const pending = useMemo(
    () => local ? booths.filter((b) => b.favoritePending) : [],
    [local, booths],
  );
  useEffect(() => {
    setErrors(new Map());
    if (!enabled) return;
    const worker = createFavoriteQueue({
      send(b, signal) {
        const { revision, patch } = b.favoritePending;
        return syncFavorite(
          (path, method, data) =>
            personalApi(path, method, { ...data, revision }, event),
          b,
          patch,
          signal,
        );
      },
      onSuccess() {
        refresh.current?.();
      },
      onFailure(b, error) {
        setErrors((prev) =>
          new Map(prev).set(b.id, {
            revision: b.favoritePending.revision,
            message: error.message,
          }),
        );
      },
    });
    queue.current = { worker, seen: new Map() };
    return () => {
      worker.dispose();
      queue.current = null;
    };
  }, [enabled, event, refresh]);

  useEffect(() => {
    const session = queue.current;
    if (!session) return;
    for (const b of booths) {
      if (!b.favoritePending) {
        session.seen.delete(b.id);
        continue;
      }
      const { revision } = b.favoritePending;
      if (session.seen.get(b.id) === revision) continue;
      session.seen.set(b.id, revision);
      session.worker.enqueue(b);
    }
  }, [booths, enabled, event]);

  function errorFor(b) {
    const error = errors.get(b.id);
    return error && error.revision === b.favoritePending?.revision
      ? error.message
      : "";
  }
  function retry(id) {
    for (const b of pending)
      if ((!id || b.id === id) && errorFor(b)) queue.current?.worker.enqueue(b);
    setErrors((prev) => {
      if (!id) return new Map();
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }
  async function save(b, patch) {
    await personalApi("favoritePending/" + b.id, "PATCH", patch, event);
    await refresh.current?.();
  }
  const failed = pending.filter(errorFor);
  return {
    save,
    retry,
    failed,
    errorFor,
    errors,
    count: pending.length,
    syncing: enabled ? pending.length - failed.length : 0,
  };
}
