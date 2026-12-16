// The store merges unsent fields into each new revision. Keep only the latest
// snapshot per booth and serialize writes through Circle's shared session.
export function createFavoriteQueue({ send, onSuccess, onFailure }) {
  const waiting = new Map();
  const controller = new AbortController();
  const { signal } = controller;
  let active;
  let scheduled = false;

  function schedule() {
    if (scheduled || active || !waiting.size || signal.aborted) return;
    scheduled = true;
    queueMicrotask(run);
  }

  async function run() {
    scheduled = false;
    if (signal.aborted) return;
    const booth = waiting.values().next().value;
    waiting.delete(booth.id);
    active = booth;
    let notify;
    try {
      await send(booth, signal);
      notify = () => onSuccess?.(booth);
    } catch (error) {
      notify = () => onFailure?.(booth, error);
    }
    active = undefined;
    schedule();
    // An edit made during the request supersedes both success and failure.
    if (!signal.aborted && !waiting.has(booth.id)) notify();
  }

  return {
    enqueue(booth) {
      if (signal.aborted || !booth.favoritePending) return;
      if (
        active?.id === booth.id &&
        active.favoritePending.revision === booth.favoritePending.revision
      )
        return;
      waiting.set(booth.id, booth);
      schedule();
    },
    dispose() {
      waiting.clear();
      controller.abort();
    },
  };
}
