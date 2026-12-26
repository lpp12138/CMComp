// Share in-flight reads, never settled results. Scope by the workspace
// snapshot and keep independent abort signals for each caller.
export function sharedReads() {
  const workspaces = new WeakMap();
  return async function read(workspace, key, signal, run) {
    signal?.throwIfAborted();
    let pending = workspaces.get(workspace);
    if (!pending) {
      pending = new Map();
      workspaces.set(workspace, pending);
    }
    let job = pending.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { controller, readers: 0 };
      job.result = run(controller.signal).finally(() => {
        if (pending.get(key) === job) pending.delete(key);
      });
      pending.set(key, job);
    }
    job.readers++;
    let abort;
    let attached = true;
    function detach() {
      if (!attached) return;
      attached = false;
      if (--job.readers === 0 && pending.get(key) === job) {
        pending.delete(key);
        job.controller.abort();
      }
    }
    try {
      if (!signal) return await job.result;
      return await new Promise((resolve, reject) => {
        abort = () => {
          // A synchronous retry must never join an abandoned request.
          detach();
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        job.result.then(resolve, reject);
        if (signal.aborted) abort();
      });
    } finally {
      if (abort) signal.removeEventListener("abort", abort);
      detach();
    }
  };
}
