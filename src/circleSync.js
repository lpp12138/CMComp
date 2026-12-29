import { agentRequest } from "./agent.js";
import { personalApi } from "./personal.js";
import { activeEvent } from "./events.js";
import { readFavorites } from "./circle.js";
import { resolveSpace } from "./layout.js";
import { fullCut, hasCompleteCut } from "./mapCuts.js";
import { officialId } from "./boothFields.js";
import { socialLinks } from "./social.js";

function spaceKey({ day, space, name }) {
  return [
    day,
    space.replace(/ab?$/i, "").replace(/b$/i, "b"),
    (name ?? "").normalize("NFKC").replace(/\s/g, ""),
  ].join("/");
}

// CSV contains the full set when offered by the signed-in website. Card
// images stay on device and are loaded only for the visible screen.
export async function refreshCircle({
  event = activeEvent(),
  signal,
  report = () => {},
  request = agentRequest,
  api = personalApi,
} = {}) {
  if (event !== "C109") throw Error("本届官方目录尚未开放");
  report("正在读取官方收藏…");
  const result = await request(
    "webcatalog",
    { action: "refreshFavorites" },
    signal,
  );
  signal?.throwIfAborted();
  if (result.status === "login") return { login: true };
  if (result.status === "wrongEvent") throw Error("官网当前届次与个人库不一致");
  const cards = (result.rows || []).filter((row) =>
    resolveSpace(row.space, row.day),
  );
  const byKey = new Map(cards.map((b) => [spaceKey(b), b]));
  const profiles = new Map(
    (result.profiles || []).map((p) => ["C109:" + p.updateId, p]),
  );
  const byId = new Map(
    cards.filter((b) => b.webId).map((b) => [String(b.webId), b]),
  );
  const imported = result.csv
    ? readFavorites(result.csv, { allowEmpty: true })
    : null;
  if (!imported && !cards.length)
    throw Error("未读取到本届收藏，请检查登录状态和官网收藏页");
  report("正在合并收藏、颜色和备注…");
  const changed = imported?.rows.map((row) => {
    const profile = profiles.get(row.sourceId);
    const card = profile
      ? byId.get(String(profile.webId))
      : byKey.get(spaceKey(row));
    const webId = profile?.webId || card?.webId;
    const urls = socialLinks({
      ...row,
      menuUrl: card?.menuUrl,
      socialUrls: [
        ...(profile?.links || []),
        card?.socialUrl,
        ...(card?.socialUrls || []),
      ].filter(Boolean),
    });
    const preferred = urls.find(
      ({ label }) => label === "X" || label === "Bluesky",
    );
    return {
      ...row,
      official: true,
      webId,
      ...(webId && {
        circleUrl: "https://webcatalog.circle.ms/circle/" + webId,
      }),
      socialUrls: urls.map(({ href }) => href),
      socialUrl: preferred?.href || row.socialUrl || urls[0]?.href,
      menuUrl: card?.menuUrl || "",
      imageUrl: card?.imageUrl || "",
      circleNote: row.note,
    };
  });
  const summary = changed
    ? await api(
        "favorites",
        "POST",
        {
          rows: changed,
          complete: result.status === "ready" && !imported.skipped.length,
        },
        event,
      )
    : { added: 0, updated: 0 };
  signal?.throwIfAborted();
  let count = 0;
  if (cards.length) {
    report("正在保存当前页社团资料和配图…");
    const cuts = await api("webcatalog", "POST", { rows: cards }, event);
    count = cuts.matched;
    summary.added += cuts.added;
    summary.updated += cuts.enriched;
  }
  return {
    ...summary,
    partial:
      !imported || result.status !== "ready" || !!imported.skipped.length,
    skipped: imported?.skipped.length || 0,
    matched: count,
    linked: (changed || cards).filter(
      (b) => b.socialUrl || b.socialUrls?.length,
    ).length,
  };
}

// Explicit detail opens only. The viewport and HD queues must not trigger
// profile lookups, even if hundreds of preview cards lack external links.
const profileReads = new Map();
export async function fetchBoothSocial({
  booth,
  profile,
  signal,
  onStart,
  onUnavailable,
  enrich,
  onDirect,
  force = false,
  request = agentRequest,
  api = personalApi,
}) {
  if (
    activeEvent() !== "C109" ||
    globalThis.document?.hidden ||
    !booth?.id ||
    !booth.webId ||
    booth.corporate
  )
    return false;
  signal?.throwIfAborted();
  const { day, webId, id } = booth;
  const desk = resolveSpace(booth.space, day);
  if (!desk || desk.corporate) return false;
  const key = JSON.stringify([id, webId, day, desk.code, desk.side]);
  const now = Date.now();
  for (const [k, read] of profileReads)
    if (read.expires <= now || read.signal?.aborted) profileReads.delete(k);
  if (force && profileReads.get(key)?.task === false) profileReads.delete(key);
  const existing = profileReads.get(key);
  if (existing?.task === false) return false;
  onStart?.();
  if (existing) return existing.task;
  let crossUnavailable = false;
  async function read() {
    const result = profile ?? await request(
      "webcatalog",
      {
        action: "mapCuts",
        day,
        block: desk.code.slice(0, -2),
        spaces: [desk.code],
        profileId: webId,
      },
      signal,
    );
    signal?.throwIfAborted();
    if (result.status !== "ready") {
      onUnavailable?.();
      return null;
    }
    const row = result.rows?.find((candidate) => {
      if (candidate.day !== day || String(candidate.webId) !== String(webId))
        return false;
      const point = resolveSpace(candidate.space, day);
      return (
        point?.code === desk.code && (!desk.side || desk.side === point.side)
      );
    });
    if (!row) {
      onUnavailable?.();
      return false;
    }
    const links = socialLinks(row).map(({ href }) => href);
    const fields = {};
    for (const key of [
      "name",
      "author",
      "genre",
      "description",
      "menuUrl",
      "imageUrl",
    ]) {
      const value = typeof row[key] === "string" && row[key].trim();
      if (!value || value === booth[key]) continue;
      if (key.endsWith("Url") && !/^https?:$/.test(URL.parse(value)?.protocol))
        continue;
      fields[key] = { previous: booth[key] || "", value };
    }
    const previousLinks = socialLinks(booth).map(({ href }) => href);
    function adds(previous, urls) {
      return (
        socialLinks({ socialUrls: [...previous, ...urls] }).length >
        previous.length
      );
    }
    let current = previousLinks;
    let changed = false;
    if (Object.keys(fields).length || adds(previousLinks, links)) {
      const saved = await api(
        "booth-social",
        "PATCH",
        {
          id,
          webId,
          day,
          space: booth.space,
          links,
          previousLinks,
          fields,
          ...(enrich ? { returnLinks: true } : {}),
        },
        "C109",
      );
      changed = saved.changed;
      if (!enrich || !saved.committedLinks || signal?.aborted) return changed;
      current = saved.committedLinks;
    }
    if (!enrich || !links.length) return changed;
    // Keep links in descriptions visible, but don't follow guest credits
    // or other mentions when looking up the circle's own profiles.
    const profiles = socialLinks({
      socialUrls: row.profileUrls ?? row.socialUrls,
      socialUrl: row.profileUrls ? undefined : row.socialUrl,
    }).map(({ href }) => href);
    if (!profiles.length) return changed;
    // Show the official links first. The second write must compare with
    // the committed snapshot, so it can't undo an edit made while waiting.
    if (changed && onDirect) {
      await onDirect();
      changed = false;
    }
    signal?.throwIfAborted();
    try {
      const extra = await enrich({
        links: profiles,
        current,
        request,
        signal,
        force,
      });
      signal?.throwIfAborted();
      if (!extra?.length || !adds(current, extra)) return changed;
      const saved = await api(
        "booth-social",
        "PATCH",
        {
          id,
          webId,
          day,
          space: booth.space,
          links: extra,
          previousLinks: current,
          fields: {},
        },
        "C109",
      );
      return saved.changed || changed;
    } catch (error) {
      signal?.throwIfAborted();
      crossUnavailable = true;
      onUnavailable?.(error?.name === "TimeoutError" ? "timeout" : "cross");
      return changed;
    }
  }
  const entry = { task: read(), signal, expires: Infinity };
  profileReads.set(key, entry);
  try {
    const changed = await entry.task;
    if (changed === null || crossUnavailable) {
      if (profileReads.get(key) === entry) profileReads.delete(key);
      return changed ?? false;
    }
    // Briefly coalesce double taps even if the official card has no profiles.
    entry.task = false;
    entry.signal = undefined;
    entry.expires = Date.now() + 60000;
    return changed;
  } catch (error) {
    if (profileReads.get(key) === entry) profileReads.delete(key);
    throw error;
  }
}

function byBlock(codes) {
  const groups = new Map();
  for (const code of codes) {
    const block = code.slice(0, -2);
    if (!groups.has(block)) groups.set(block, []);
    groups.get(block).push(code);
  }
  return [...groups.values()];
}

// A tile can contain both sides of a desk, or a namesake on the other side.
// A saved WCID is authoritative even when its owner renamed the booth locally.
function sameCut({ target, side }, row, rowSide) {
  if (side && rowSide && side !== rowSide) return false;
  if (target.webId) return String(target.webId) === String(row.webId);
  const name = (value) => value.normalize("NFKC").replace(/\s/g, "");
  return !target.name || name(target.name) === name(row.name);
}

// A moving map should neither wake a signed-out browser nor replace its
// current search. The connector additionally checks the active session.
const recent = new Map();
export async function fetchMapCuts({
  day,
  spaces,
  onBatch,
  force = false,
  retry = false,
  query = "",
  requirePair = false,
  visibleCuts = false,
  targets,
  isCurrent,
  cutRetry = false,
  signal,
  request = agentRequest,
  api = personalApi,
}) {
  const empty = { matched: 0, added: 0, enriched: 0 };
  if (
    activeEvent() !== "C109" ||
    ![1, 2, 3].includes(day) ||
    globalThis.document?.hidden
  )
    return empty;
  signal?.throwIfAborted();
  const wanted = new Set();
  const deskKey = (code) => JSON.stringify([day, query, requirePair, code]);
  for (const space of spaces || []) {
    const p = resolveSpace(
      typeof space === "string" ? space : space?.code || space?.space,
      day,
    );
    if (p && !p.corporate) wanted.add(p.code);
  }
  if (!visibleCuts && !wanted.size) return empty;
  // Visible cards track retry state per booth. A recent A must not mask B.
  if (!visibleCuts && !force) {
    for (const code of wanted) {
      const stamp = recent.get(deskKey(code));
      if (stamp && Date.now() - stamp < 30000) wanted.delete(code);
    }
  }
  const expected = new Map();
  if (visibleCuts) {
    for (const entry of targets ?? spaces ?? []) {
      const target = typeof entry === "string" ? { space: entry } : entry;
      if (target?.day != null && target.day !== day) continue;
      const p = resolveSpace(target?.space || target?.code, day);
      if (!p || !wanted.has(p.code)) continue;
      if (!expected.has(p.code)) expected.set(p.code, []);
      expected.get(p.code).push({ side: p.side, target });
    }
  }
  const total = { ...empty, status: "ready", missing: 0 };
  const gaps = [];
  const jobs = [];
  // The tile index can cover many printed blocks in one read. Bound each
  // request like the map viewport, and keep normal full cuts for one block.
  if (visibleCuts && !force && !query && !cutRetry) {
    const codes = [...wanted];
    for (let i = 0; i < codes.length; i += 80) {
      const desks = codes.slice(i, i + 80);
      jobs.push({ desks, tiles: byBlock(desks).length > 1, cold: true });
    }
  } else if (requirePair && !force && !query && wanted.size)
    jobs.push({ desks: [...wanted], tiles: true });
  else for (const desks of byBlock(wanted)) jobs.push({ desks });

  async function readBatch({ desks, tiles, cold }) {
    // An overlapping request can survive a scroll. Drop stale follow-up
    // blocks rather than keeping new cards behind a long list of old ones.
    if (visibleCuts && isCurrent) {
      desks = desks.filter((code) =>
        expected.get(code)?.some(({ target }) => isCurrent(target)),
      );
      if (!desks.length) return;
    }
    const block = desks[0].slice(0, -2);
    const result = await request(
      "webcatalog",
      {
        action: "mapCuts",
        day,
        block,
        spaces: desks,
        ...(tiles ? { tiles } : {}),
        ...(force ? { force: true } : {}),
        ...(retry && !visibleCuts ? { retry: true } : {}),
        ...(visibleCuts && !cutRetry ? { visibleCuts: true } : {}),
        ...(visibleCuts && cutRetry ? { repairCuts: true } : {}),
        ...(query ? { query } : {}),
      },
      signal,
    );
    retry = false;
    signal?.throwIfAborted();
    if (!["ready", "empty"].includes(result.status)) {
      total.status = result.status;
      total.message = result.message;
      if (result.retryAfter != null) total.retryAfter = result.retryAfter;
      return;
    }
    const selected = new Set(desks);
    const rows = [];
    const loaded = new Map();
    const complete = new Set();
    for (const b of result.rows || []) {
      if (b.day !== day || (visibleCuts && !b.name?.trim())) continue;
      if (
        query &&
        b.name.normalize("NFKC").replace(/\s/g, "") !==
          query.normalize("NFKC").replace(/\s/g, "")
      )
        continue;
      const p = resolveSpace(b.space, day);
      if (!selected.has(p?.code)) continue;
      if (visibleCuts) {
        const matches = expected
          .get(p.code)
          ?.filter((t) => sameCut(t, b, p.side));
        if (!matches?.length) continue;
        // Leave favorite synchronization and its change token to the list.
        const { favoriteColor, circleNote, revision, ...row } = b;
        rows.push(row);
        for (const t of matches) {
          if (
            hasCompleteCut(b) &&
            (t.side !== "ab" || b.secondThumbnailUrl || b.images?.[1])
          )
            complete.add(t);
        }
      } else {
        rows.push(b);
        // A successful A cut must not mask a failed B cut from the same desk.
        loaded.set(p.code, loaded.get(p.code) !== false && hasCompleteCut(b));
      }
    }
    // A single returned side is not evidence that the neighbouring cut is absent.
    if (requirePair && !query && !visibleCuts) {
      const sides = new Set(
        rows
          .map((b) => resolveSpace(b.space, day))
          .flatMap((p) =>
            p.side === "ab"
              ? [p.code + "a", p.code + "b"]
              : [p.code + (p.side || "a")],
          ),
      );
      for (const code of loaded.keys())
        if (!sides.has(code + "a") || !sides.has(code + "b"))
          loaded.set(code, false);
    }
    if (rows.length) {
      const saved = await api(
        "webcatalog",
        "POST",
        { rows, ...(visibleCuts ? { visibleCuts: true } : {}) },
        "C109",
      );
      for (const code of saved?.missingCuts || []) {
        loaded.set(code, false);
        for (const target of expected.get(code) || []) complete.delete(target);
      }
      for (const field of Object.keys(empty))
        total[field] += saved?.[field] || 0;
      if (saved?.matched || saved?.added || saved?.enriched)
        await onBatch?.(saved);
    }
    signal?.throwIfAborted();
    if (visibleCuts) {
      // Keep the missing half of a shared desk eligible for repair without
      // writing the successful half again when a fallback returns both.
      for (const code of desks) {
        const pending = expected.get(code)?.filter((t) => !complete.has(t));
        if (pending?.length === 0) wanted.delete(code);
        else if (pending) expected.set(code, pending);
      }
      if (tiles) {
        // A cold reader falls back to the first printed block only.
        // Never refetch that block immediately. A partial tile result, however,
        // can have holes in any block, so repair just those missing desks.
        const preview = result.rows?.some((row) => row.mapPreview);
        const pending = desks.filter(
          (code) =>
            wanted.has(code) && (preview || code.slice(0, -2) !== block),
        );
        const blocks = byBlock(pending);
        // Native readers need one successful list read to warm the tile
        // WebView. Make at most one more aggregated attempt after that.
        if (cold && !preview && result.status === "ready" && blocks.length > 1)
          jobs.unshift({ desks: pending, tiles: true });
        else jobs.unshift(...blocks.map((desks) => ({ desks })));
      }
      return;
    }
    for (const code of desks) {
      const key = deskKey(code);
      if (loaded.get(code)) recent.set(key, Date.now());
      else {
        recent.delete(key);
        if (requirePair && result.status === "ready") gaps.push(code);
        total.missing++;
      }
    }
    while (recent.size > 1500) recent.delete(recent.keys().next().value);
  }
  try {
    while (jobs.length && !globalThis.document?.hidden) {
      signal?.throwIfAborted();
      await readBatch(jobs.shift());
      if (total.status !== "ready") break;
    }
  } catch (error) {
    if (visibleCuts && !signal?.aborted && Object.isExtensible(error))
      error.missingSpaces = [...wanted];
    throw error;
  }
  if (visibleCuts) {
    total.missingSpaces = [...wanted];
    total.missing = wanted.size;
  }
  if (requirePair) total.gaps = gaps;
  return total;
}

// Share tile fetches across neighbouring blocks, bounding the work on large
// screens. Keep an active batch as long as some of it remains visible.
export function createCutQueue(read, setState) {
  let active,
    pending = [],
    visible = new Set(),
    partial = false;
  function stop() {
    active?.abort();
    active = undefined;
    pending = [];
  }
  async function drain() {
    while (pending.length && !active) {
      const { codes, force, retry } = pending.shift();
      const ctrl = new AbortController();
      active = { codes, abort: () => ctrl.abort() };
      setState("loading");
      try {
        const result = await read({ codes, force, retry, signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        active = undefined;
        if (result?.status !== "ready") {
          pending = [];
          setState(result?.status || "");
          return;
        }
        // A ready response may arrive before the last desks mount. Paint
        // fresh blocks first, then repair only visible gaps, at most once.
        const gaps = force ? [] : result.gaps || [];
        const repair = gaps.filter((code) => visible.has(code));
        if (repair.length) pending.push({ codes: repair, force: true });
        partial ||= result.missing > gaps.length;
        if (!pending.length) {
          const incomplete = partial;
          setState((prev) =>
            incomplete || prev === "partial" ? "partial" : "",
          );
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        stop();
        setState(err.message || "error");
        return;
      }
    }
  }
  function update(codes, force = false, retry = false) {
    visible = new Set(codes);
    if (force || !active?.codes.some((code) => visible.has(code))) stop();
    const busy = new Set(active?.codes);
    partial = false;
    pending = [];
    for (const code of visible) {
      if (busy.has(code)) continue;
      if (!pending.length || pending.at(-1).codes.length >= 80)
        pending.push({ codes: [], force, retry: retry && !pending.length });
      pending.at(-1).codes.push(code);
    }
    if (!active && !pending.length) setState("");
    else if (!active) return drain();
  }
  return { update, stop };
}

function matchesDetailCut(booth, target, row) {
  if (!/^\d+$/.test(row.webId)) return false;
  const side = resolveSpace(booth.space, booth.day)?.side;
  const incoming = resolveSpace(row.space, row.day)?.side;
  if (side && side !== incoming) return false;
  if (!side && booth.rawRow && incoming === "b") return false;
  const id = target.webId || officialId(booth);
  if (id) return String(row.webId) === id;
  const normalize = (name) => name?.normalize("NFKC").replace(/\s/g, "");
  return !!row.name && normalize(row.name) === normalize(booth.name);
}

// Avoid replacing blob URLs (and repainting the map) when the fresh
// catalog artwork is byte-for-byte identical to the displayed pair.
async function unchangedCut(booth, images, signal) {
  const cached = [booth.thumbnailUrl, booth.secondThumbnailUrl].filter(Boolean);
  if (cached.length !== images.length) return false;
  try {
    for (const [i, url] of cached.entries()) {
      if (url === images[i]) continue;
      if (!url.startsWith("blob:")) return false;
      const response = await fetch(url, { signal });
      if (!response.ok) return false;
      const bytes = new Uint8Array(await response.arrayBuffer());
      const incoming = atob(images[i].split(",")[1]);
      if (bytes.length !== incoming.length ||
          bytes.some((byte, j) => byte !== incoming.charCodeAt(j))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Request only the selected desks. A block list also contains unrelated
// favorites and notes, so keep those fields out of artwork refreshes.
export async function upgradeMapCuts({
  day,
  upgrades,
  detail,
  checkImage = fullCut,
  signal,
  onBatch,
  request = agentRequest,
  api = personalApi,
}) {
  if (activeEvent() !== "C109") return;
  const groups = new Map();
  for (const target of upgrades) {
    const block = target.code.slice(0, -2);
    if (!groups.has(block)) groups.set(block, []);
    groups.get(block).push(target);
  }
  for (const [block, targets] of groups) {
    signal?.throwIfAborted();
    if (globalThis.document?.hidden) return;
    const spaces = [...new Set(targets.map((t) => t.code))];
    const response = await request(
      "webcatalog",
      {
        action: "mapCuts", day, block, spaces,
        ...(detail && {
          detailCut: true, force: true, visibleCuts: true,
          cutId: targets[0].webId || officialId(detail.booth) || undefined,
        }),
      },
      signal,
    );
    signal?.throwIfAborted();
    if (response.status !== "ready") return;
    const selected = (response.rows || []).map(row =>
      detail && response.freshCut?.webId === row.webId && row.webId
        ? { ...row, images: response.freshCut.images }
        : row,
    ).filter(
      (row) =>
        row.webId &&
        row.day === day &&
        !row.mapPreview &&
        row.images?.length === (row.space.endsWith("ab") ? 2 : 1) &&
        targets.some(
          (t) =>
            t.code === resolveSpace(row.space, day)?.code &&
            (detail
              ? matchesDetailCut(detail.booth, t, row)
              : t.webId
                ? String(row.webId) === t.webId
                : t.name === row.name &&
                  resolveSpace(t.space, day)?.side ===
                    resolveSpace(row.space, day)?.side),
        ),
    );
    if (detail) {
      if (selected.length !== 1) return;
      if (targets[0].webId && await unchangedCut(detail.booth, selected[0].images, signal)) return true;
      signal?.throwIfAborted();
    }
    const verified = await Promise.all(
      selected.map(async (row) =>
        (await Promise.all(row.images.map(checkImage))).every(Boolean),
      ),
    );
    signal?.throwIfAborted();
    const rows = selected.filter((_, i) => verified[i]);
    if (!rows.length) continue;
    if (detail && !targets[0].webId) {
      // Resolve an unbound card even with social lookup off. Never import
      // other members' fields or the catalog's favorite and memo state.
      const { name, day, space, webId, images } = rows[0];
      const saved = await api("webcatalog", "POST", {
        ...(detail.isLocal && { bindId: detail.booth.id }),
        rows: [{ name, day, space, webId, images }],
        visibleCuts: true,
      }, "C109");
      if (saved.matched) await onBatch?.(saved);
      return !!saved.matched;
    }
    const result = await api(
      "cuts",
      "POST",
      { format: "cmcomp-cuts-C109", rows, upgrade: true, ...(detail && { visibleCuts: true }) },
      "C109",
    );
    if (result.matched) await onBatch?.(result);
    if (detail) return !!result.matched;
  }
}
