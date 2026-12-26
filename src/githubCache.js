// One encrypted snapshot per repository, branch and event. Keep the connection's
// token, key, decrypted rows and automatic publishing choices in memory only.
function key(repo, branch) {
  if (Array.isArray(branch))
    return JSON.stringify([repo.trim().toLowerCase(), ...branch]);
  return JSON.stringify([
    repo.trim().toLowerCase(),
    branch.trim() || "cmcomp-data",
  ]);
}

async function snapshot(mode, action) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("cmcomp-github", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("snapshots");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", mode);
      const op = action(tx.objectStore("snapshots"));
      tx.oncomplete = () => resolve(op.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const readSnapshot = (repo, branch) =>
  snapshot("readonly", (s) => s.get(key(repo, branch)));
export const forgetSnapshot = (repo, branch) =>
  snapshot("readwrite", (s) =>
    Array.isArray(branch)
      ? s.put(null, key(repo, branch)) // Do not resurrect an older ambiguous snapshot.
      : s.delete(key(repo, branch)),
  );
export const saveSnapshot = (repo, branch, login, files, at = Date.now()) =>
  snapshot("readwrite", (s) => s.put({ login, files, at }, key(repo, branch)));

// The old key may belong to either scope. Only move the authenticated copy,
// and never replace a concurrent online pull or a clear from another tab.
export function migrateSnapshot(repo, legacy, scope, saved) {
  return snapshot("readwrite", (store) => {
    const old = store.get(key(repo, legacy));
    const current = store.get(key(repo, scope));
    current.onsuccess = () => {
      if (JSON.stringify(old.result) !== JSON.stringify(saved)) return;
      if (current.result === undefined) store.put(saved, key(repo, scope));
      store.delete(key(repo, legacy));
    };
    return current;
  });
}
