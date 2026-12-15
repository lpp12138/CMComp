// One encrypted snapshot per repository and branch. Keep the connection's
// token, key, decrypted rows and automatic publishing choices in memory only.
function key(repo, branch) {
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
  snapshot("readwrite", (s) => s.delete(key(repo, branch)));
export const saveSnapshot = (repo, branch, login, files) =>
  snapshot("readwrite", (s) =>
    s.put({ login, files, at: Date.now() }, key(repo, branch)),
  );
