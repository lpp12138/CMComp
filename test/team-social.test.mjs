import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import {
  personalProfiles,
  resolveTeamProfile,
  withPersonalLinks,
} from "../src/teamSocial.js";
import { fetchBoothSocial } from "../src/circleSync.js";
import { personalApi } from "../src/personal.js";

const booth = { id: "shared", name: "Team Circle", day: 1, space: "ケ54a" };
const a = { ...booth, id: "mine", webId: "2345", name: "Team　Circle" };
const b = { ...a, id: "other", webId: "2346", space: "ケ54b" };
const circleUrl = "https://webcatalog.circle.ms/circle/2345";

test("shared cards require a unique placement and never fall back past a conflicting WCID", () => {
  const match = personalProfiles([a, b]);
  assert.equal(match(booth), a);
  assert.equal(match({ ...booth, space: "ケ54" }), undefined);
  assert.equal(match({ ...booth, day: 2 }), undefined);
  assert.equal(match({ ...booth, webId: b.webId }), undefined);
  assert.equal(match({ ...booth, circleUrl, name: "Renamed" }), a);
  assert.equal(match({ ...booth, circleUrl, space: "ケ54b" }), undefined);
  assert.equal(match({ ...booth, corporate: true }), undefined);
  assert.equal(match({ ...booth, name: "Other" }), undefined);
});

test("shared Circle URL reads once into a personal catalog entry without copying team fields", async () => {
  const signal = new AbortController().signal;
  const link = "https://x.com/official";
  const shared = {
    ...booth,
    circleUrl,
    name: "Team alias",
    note: "private",
    marked: true,
  };
  const target = await resolveTeamProfile({
    booth: shared,
    signal,
    refresh() {},
    request: async (_, input) => {
      assert.equal(input.profileId, a.webId);
      return { status: "ready", rows: [{ ...a, socialUrls: [link] }] };
    },
  });
  await fetchBoothSocial({
    ...target,
    signal,
    request: () => assert.fail("duplicate profile read"),
  });
  const [saved] = (await personalApi("team")).booths;
  assert.notEqual(saved.id, shared.id);
  assert.equal(saved.name, a.name);
  assert.equal(saved.marked, false);
  assert.equal(saved.note, "");
  assert.deepEqual(saved.socialUrls, [link]);
  const card = withPersonalLinks(shared, saved);
  assert.equal(card.id, shared.id);
  assert.equal(card.name, shared.name);
  assert.deepEqual(card.socialUrls, [link]);
  assert.equal(shared.socialUrls, undefined);
});

test("cancelling a team lookup before the desk returns leaves personal data alone", async () => {
  const ctrl = new AbortController();
  await assert.rejects(
    resolveTeamProfile({
      booth,
      signal: ctrl.signal,
      profileFor: personalProfiles([]),
      request: async () => {
        ctrl.abort();
        return { status: "ready", rows: [a] };
      },
      api: () => assert.fail("cancelled read"),
      refresh: () => assert.fail("cancelled refresh"),
    }),
    { name: "AbortError" },
  );
});
