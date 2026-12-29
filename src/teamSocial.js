import { officialId } from "./boothFields.js";
import { fullCut } from "./mapCuts.js";
import { resolveSpace } from "./layout.js";
import { socialLinks } from "./social.js";
import { personalApi } from "./personal.js";
import { agentRequest } from "./agent.js";

const nameKey = (b) => (b.name || "").normalize("NFKC").replace(/\s/g, "");

// Team storage has its own IDs. A shared circle URL survives most exports,
// but older lists may only have a name and placement. Never pick a neighbour.
export function personalProfiles(rows) {
  const desks = new Map();
  for (const row of rows) {
    if (!row.webId || row.corporate) continue;
    const point = resolveSpace(row.space, row.day);
    if (!point || point.corporate) continue;
    const key = row.day + "/" + point.code;
    if (!desks.has(key)) desks.set(key, []);
    desks.get(key).push({ row, side: point.side });
  }
  return (b) => {
    const point = resolveSpace(b.space, b.day);
    if (!point || point.corporate || b.corporate) return;
    const id = officialId(b);
    const candidates = desks.get(b.day + "/" + point.code) || [];
    const matches = candidates.filter(
      ({ row, side }) =>
        (!point.side || side === point.side) &&
        (id
          ? String(row.webId) === id
          : nameKey(b) && nameKey(row) === nameKey(b)),
    );
    if (matches.length === 1) return matches[0].row;
  };
}

// Keep the display overlay out of team edits, exports and sync payloads.
export function withPersonalLinks(booth, profile) {
  if (!profile) return booth;
  return {
    ...booth,
    webId: profile.webId,
    socialUrls: [
      ...(booth.socialUrls || []),
      ...socialLinks(profile).map(({ href }) => href),
    ],
  };
}

export async function resolveBoothProfile({
  booth,
  signal,
  refresh,
  profileFor,
  bindLocal = false,
  onDeskRead,
  api = personalApi,
  request = agentRequest,
}) {
  signal.throwIfAborted();
  const desk = resolveSpace(booth.space, booth.day);
  if (!desk || desk.corporate || booth.corporate) return;
  const find = async () =>
    personalProfiles((await api("team", "GET", {}, "C109")).booths)(booth);
  const local = !bindLocal && (profileFor ? profileFor(booth) : await find());
  signal.throwIfAborted();
  if (local) return { booth: local };
  const profileId = officialId(booth);
  const result = await request(
    "webcatalog",
    {
      action: "mapCuts",
      day: booth.day,
      block: desk.code.slice(0, -2),
      spaces: [desk.code],
      ...(profileId ? { profileId } : { lookup: true, detailCut: true }),
    },
    signal,
  );
  signal.throwIfAborted();
  if (result.status !== "ready") return;
  const row = personalProfiles(result.rows || [])(booth);
  if (!row?.name || !/^\d+$/.test(row.webId)) return;
  // Seed only the verified catalog identity, never team fields or favorites.
  const { name, webId, day, space } = row;
  const includeCuts =
    !row.mapPreview &&
    row.images?.length === (space.endsWith("ab") ? 2 : 1) &&
    (await Promise.all(row.images.map(fullCut))).every(Boolean);
  signal.throwIfAborted();
  const committed = await api(
    "webcatalog",
    "POST",
    {
      ...(bindLocal && { bindId: booth.id }),
      rows: [
        {
          ...(includeCuts && { images: row.images }),
          name,
          webId,
          day,
          space,
          circleUrl: "https://webcatalog.circle.ms/circle/" + webId,
        },
      ],
    },
    "C109",
  );
  if (includeCuts && committed?.matched && !signal.aborted) onDeskRead?.();
  // Updating the open local sheet here would cancel its own profile read.
  if (!bindLocal) await refresh();
  signal.throwIfAborted();
  const saved = await find();
  if (
    saved &&
    (!bindLocal || saved.id === booth.id) &&
    String(saved.webId) === String(webId)
  )
    return { booth: saved, profile: profileId ? result : undefined };
}
