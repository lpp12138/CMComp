import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Run the actual loader and polling effect on one clock across team switches.
const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const loader = main.slice(main.indexOf("async function load("), main.indexOf("function logout() {"));
const effect = main.slice(main.indexOf("useEffect(", main.indexOf("const refreshing =")), main.indexOf("}, [token, root, viewGit, sessionRevision]);"));
const mount = Function("scope", `
  const { token, api, setTeam, setOffline, version, document, window } = scope;
  const setSavedRefreshFailed = () => {};
  const readingTeam = { current: null };
  const sessionRevision = 0, root = "", viewGit = false, isLocal = false, refreshing = { current: false };
  const useEffect = fn => fn();
  ${loader}
  return ${effect}}, [token, root, viewGit, sessionRevision]);
`);

test("slow team reads survive two poll intervals and discard stale responses on cleanup", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  const requests = [], applied = [], offline = [];
  const version = { current: 0 };
  function connect(token) {
    return mount({
      token, version, window: new EventTarget(), document: new EventTarget(),
      setTeam: team => applied.push(team), setOffline: value => offline.push(value),
      api(path) {
        assert.equal(path, "team");
        const id = [token, Date.now()];
        requests.push(id);
        return new Promise(resolve => setTimeout(() => resolve(id), 10000));
      },
    });
  }
  async function step(ms) {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  }
  const leaveA = connect("A");
  await step(8000);
  assert.equal(requests.length, 1);
  await step(2000);
  assert.deepEqual(applied, [["A", 0]]);
  await step(6000);
  await step(8000);
  assert.equal(requests.length, 2);
  await step(2000);
  assert.deepEqual(applied, [["A", 0], ["A", 16000]]);
  await step(6000);
  leaveA();
  await step(1000);
  const leaveB = connect("B");
  await step(8000);
  await step(1000);
  assert.equal(applied.length, 2);
  await step(1000);
  assert.deepEqual(applied.at(-1), ["B", 33000]);
  await step(6000);
  leaveB();
  await step(20000);
  assert.equal(requests.length, 5);
  assert.equal(applied.length, 3);
  assert.deepEqual(offline, [false, false, false]);
});
