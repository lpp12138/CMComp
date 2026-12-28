import assert from "node:assert/strict";
import test from "node:test";
import {
  isTeamRecovery,
  recoveryLink,
  teamInvitation,
  teamRecovery,
} from "../src/teamEndpoint.js";

const token = "A_-".repeat(14) + "b";
const base = "https://app.example.org/CMComp/";
const server = "https://team.example.org/desk";

test("private recovery links carry an explicit server and a bearer only in the fragment", () => {
  const link = recoveryLink(base, "C110", server + "/", token);
  assert.equal(link.split("#")[0], base + "?event=C110");
  assert.deepEqual(teamRecovery(link), { token, server });
  assert.deepEqual(teamRecovery(" " + token + " "), { token });
  for (const value of [token, link]) {
    assert.equal(isTeamRecovery(value), true);
    assert.throws(() => teamInvitation(value));
  }
  assert.equal(isTeamRecovery("123456789A"), false);
});

test("recovery refuses missing, ambiguous and insecure servers and malformed credentials", () => {
  for (const value of [
    "personal",
    base + "#recover=" + token,
    base + "?server=" + server + "#recover=" + token,
    base + "?join=ABC#recover=" + token + "&server=" + server,
    base + "#recover=" + token + "&server=http://team.example.org",
    base + "#recover=" + token + "&server=" + server + "&server=" + server,
    base + "#recover=personal&server=" + server,
  ])
    assert.throws(() => teamRecovery(value));
  assert.throws(() =>
    recoveryLink("http://app.example.org", "C110", server, token),
  );
});
