import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { connectGithub, offlineGithub } from "../src/github.js";
import { readSnapshot, saveSnapshot } from "../src/githubCache.js";
for (const mode of ["overwrite", "delete", "control", "migration"])
  test("GitHub snapshot " + mode, async (t) => {
    const opts = { repo: "owner/" + mode, token: "fake", secret: "local-test" };
    const one = {
      ...opts,
      branch: mode === "control" ? "alt" : "team@C110",
      event: "C109",
    };
    const two = { ...opts, branch: "team", event: "C110" };
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const path = new URL(url).pathname;
      if (path === "/user") return Response.json({ login: "me" });
      if (path.includes("/git/ref/heads/"))
        return Response.json({ object: { sha: "commit" } });
      if (path.endsWith("/members")) return Response.json([]);
      if (init.method === "PUT")
        return Response.json({ content: { sha: "version" } });
      return Response.json({ default_branch: "main" });
    });
    const a = await connectGithub(one),
      b = await connectGithub(two);
    await a.write({ version: 1, booths: [], items: [], label: "first" });
    assert.equal(
      (await (await offlineGithub(one)).read())[0].table.label,
      "first",
    );
    if (mode === "migration") {
      const old = await readSnapshot(one.repo, [one.branch, one.event]);
      const repo = one.repo;
      const db = await new Promise((resolve) => {
        const req = indexedDB.open("cmcomp-github", 1);
        req.onsuccess = () => resolve(req.result);
      });
      db.transaction("snapshots", "readwrite")
        .objectStore("snapshots")
        .delete(JSON.stringify([repo, one.branch, one.event]));
      db.close();
      await saveSnapshot(repo, one.branch, old.login, old.files, old.at);
      await assert.rejects(offlineGithub(two));
      const restored = await offlineGithub(one);
      assert.equal(restored.cachedAt, old.at);
      assert.deepEqual(await readSnapshot(repo, [one.branch, one.event]), old);
      assert.equal(await readSnapshot(repo, one.branch), undefined);
      await restored.clearSnapshot();
      await assert.rejects(offlineGithub(one));
      return;
    }
    if (mode === "delete") await b.clearSnapshot();
    else await b.write({ version: 1, booths: [], items: [], label: "second" });
    assert.equal(
      (await (await offlineGithub(one)).read())[0].table.label,
      "first",
    );
  });
