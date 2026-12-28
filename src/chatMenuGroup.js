import { resolveSpace } from "./layout.js";
import { applyMenus, linked } from "./agent.js";
import { menuPatch } from "./menuDecision.js";
import { menuConflict, menuFinding } from "./menuFinding.js";
export { menuConflict };
import { statusLink } from "../agent/xMenus.js";
import { sharedAccounts } from "./mcpScan.js";
import { evidence, menuRank } from "../agent/assess.js";
import { socialLinks } from "./social.js";
import { tr } from "./i18n.js";

// Linked favorites are mirrored by personal.js, including unsynced edits.
// A canceled favorite may still have a note, a catalog row or a menu.
function isCircle(b) {
  if (b.corporate) return false;
  // A printed kana/Latin block cannot be a numeric corporate placement.
  if (/^[ァ-ヺぁ-ゖA-Za-z]\d{1,2}(?:ab|[ab])?$/i.test(b.space)) return true;
  return !resolveSpace(b.space || "", b.day)?.corporate;
}
export function menuFavorites(booths, filter = {}) {
  return booths.filter((b) => {
    if (!b.marked || !isCircle(b)) return false;
    if (filter.source === "circle" && !linked(b)) return false;
    if (filter.source === "local" && linked(b)) return false;
    return (
      (!filter.day || b.day === filter.day) &&
      (!filter.color || b.color === filter.color) &&
      (!filter.priority || b.priority === filter.priority) &&
      (!filter.missing || !b.imageUrl)
    );
  });
}
export function menuScope(booths) {
  const colors = {};
  let total = 0,
    circle = 0,
    priority = 0,
    missing = 0;
  for (const b of booths) {
    if (!b.marked || !isCircle(b)) continue;
    total++;
    if (linked(b)) circle++;
    if (b.color) colors[b.color] = (colors[b.color] || 0) + 1;
    if (b.priority === 1) priority++;
    if (!b.imageUrl) missing++;
  }
  return { total, circle, colors, priority, missing };
}
// A vision transcript may disagree with the original caption. Keep the
// model's selection visible but never propose a conflicting desk for saving.
function editions(c) {
  return [...evidence(c).labels, ...evidence({ text: c.evidence }).labels];
}
// A long batch may outlive a roster refresh. Snapshot the values, not just
// the row reference, so in-place edits cannot redirect a proposed menu.
function identity(b) {
  return JSON.stringify([
    b.id,
    b.webId,
    b.sourceId,
    b.name,
    b.author,
    b.day,
    b.hall,
    b.space,
    b.marked,
    b.menuUrl,
    b.imageUrl,
    socialLinks(b),
    b.profileUrls,
  ]);
}
export function menuState(r) {
  if (r.candidates?.some((c) => c.classification === "matches")) return "hit";
  if (r.candidates?.length) return "review";
  return r.status === "empty" ? "empty" : "incomplete";
}
export function menuTotals(results) {
  const totals = { hit: 0, review: 0, empty: 0, incomplete: 0 };
  for (const r of results) totals[menuState(r)]++;
  return totals;
}
export async function runMenuGroup(
  args,
  { current, approve, onPhase, signal, onMenus },
) {
  const ctx = current();
  if (
    !args.allMarked &&
    !args.priority &&
    !args.color &&
    !args.day &&
    !args.missing &&
    !args.source &&
    !args.ids?.length
  )
    throw Error("请指定收藏范围");
  if (args.ids && !args.ids.length) throw Error("请选择社团");
  const ids = args.ids ? new Set(args.ids) : null;
  const targets = ids
    ? ctx.t.booths.filter((b) => ids.has(b.id) && isCircle(b))
    : menuFavorites(ctx.t.booths, args);
  const shared = sharedAccounts(ctx.t.booths);
  const identities = new Map(targets.map((b) => [b.id, identity(b)]));
  const unchanged = (b) =>
    b &&
    identities.has(b.id) &&
    isCircle(b) &&
    identity(b) === identities.get(b.id) &&
    (!!ids || menuFavorites([b], args).length > 0);
  const accountById = new Map();
  const results = [],
    pending = [];
  const group = {
    workspace: ctx.t.id,
    event: ctx.t.event,
    member: ctx.t.me?.id,
    filter: args,
    total: targets.length,
    updated: 0,
    results,
  };
  function checkWorkspace(t) {
    signal.throwIfAborted();
    if (
      t.id !== group.workspace ||
      t.event !== group.event ||
      t.me?.id !== group.member
    )
      throw Error("清单已切换，请重新提问");
  }
  function activeContext() {
    const active = current();
    checkWorkspace(active.t);
    return active;
  }
  const publish = () =>
    onMenus?.({ ...group, results: results.filter(Boolean) });
  if (!targets.length) {
    publish();
    return group;
  }
  publish();
  // Web/model work can overlap. The Mac bridge serializes each WKWebView slot.
  const workers = Math.min(
    targets.length,
    4,
    Math.max(1, ctx.menuWorkers || 1),
  );
  let next = 0,
    finished = 0;
  async function lookup(index) {
    const target = targets[index];
    const active = activeContext();
    const latest = active.t.booths.find((row) => row.id === target.id);
    const b = latest || target;
    const progress = (phase = "") =>
      onPhase(`已查 ${finished}/${targets.length} · ${b.name} ${phase}`);
    progress();
    try {
      if (!unchanged(latest)) throw Error("收藏范围已变化");
      const [row] = await active.scan(
        [b],
        signal,
        "tools",
        progress,
        active.menuRequest,
      );
      if (
        !unchanged(
          activeContext().t.booths.find((entry) => entry.id === target.id),
        )
      )
        throw Error("收藏范围已变化");
      if (row.id !== undefined && row.id !== b.id) throw Error("摊位不匹配");
      const findings = row.candidates.map((c) =>
        menuFinding(c, b, group.event, shared),
      );
      const matches = row.candidates.filter(
        (c, i) => c.classification === "matches" || findings[i],
      );
      const candidate = matches.length === 1 ? matches[0] : null;
      if (
        args.apply &&
        b.marked &&
        candidate?.classification === "matches" &&
        findings[row.candidates.indexOf(candidate)] === "image" &&
        !candidate.cachedAt &&
        /^menu\b/i.test(candidate.evidence?.replace(/^[*#\s]+/, "") || "") &&
        candidate.images?.length === 1 &&
        !!candidate.images[0] &&
        editions(candidate).length > 0 &&
        editions(candidate).every((n) => "C" + n === group.event) &&
        menuRank(candidate, b, group.event) > 0 &&
        !menuConflict(candidate, b, group.event)
      ) {
        const patch = menuPatch(b, [{ ...candidate, confident: true }]);
        if (patch) {
          // The stored link may be an /i/status alias. Check the author
          // of the retrieved original, even when only adding an image.
          accountById.set(b.id, "x/" + statusLink(candidate.menuUrl).handle);
          pending[index] = {
            ...patch,
            name: [b.name, b.day && "D" + b.day, b.hall, b.space]
              .filter(Boolean)
              .join(" · "),
          };
        }
      }
      results[index] = {
        id: b.id,
        day: b.day,
        hall: b.hall,
        color: b.color,
        accounts: row.accounts,
        unread: row.unread,
        counts: row.counts,
        coverage: row.coverage,
        name: b.name,
        space: b.space,
        status: row.status,
        errors: row.errors?.map((e) => e.error),
        reason: row.reason?.slice(0, 600),
        candidates: row.candidates.flatMap((c, i) =>
          (c.images?.length ? c.images : [undefined]).map((image) => ({
            conflict: menuConflict(c, b, group.event),
            sharedAccount: shared.has("x/" + statusLink(c.menuUrl)?.handle),
            url: c.menuUrl,
            image,
            evidence: c.evidence,
            text: c.text?.slice(0, 400),
            classification: findings[i] ? "matches" : "review",
            modelClassification: c.classification,
          })),
        ),
      };
    } catch (e) {
      activeContext();
      delete pending[index];
      results[index] = {
        id: b.id,
        space: b.space,
        day: b.day,
        name: b.name,
        status: "incomplete",
        error: e.message,
      };
    }
    finished++;
    publish();
  }
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < targets.length) await lookup(next++);
    }),
  );

  // Ownership is roster-wide, including unmarked and out-of-scope days.
  function eligible(booths) {
    const owners = sharedAccounts(booths);
    // Keep the final results consistent if another booth acquired the
    // account while the request or the approval dialog was open.
    for (const owner of owners) shared.add(owner);
    return (b) =>
      accountById.has(b.id) &&
      b.marked &&
      unchanged(b) &&
      !shared.has(accountById.get(b.id));
  }
  function validChanges(rows) {
    if (!rows.length) return [];
    const booths = activeContext().t.booths;
    const live = new Set(booths.filter(eligible(booths)).map((b) => b.id));
    return rows.filter((change) => change && live.has(change.id));
  }
  const changes = validChanges(pending);
  if (changes.length) {
    if (
      await approve(
        {
          title: tr("更新品书"),
          target: changes.length + " 个社团，保留已有图片",
          args: { changes },
        },
        signal,
      )
    ) {
      // Check the authoritative roster too. React may still show an earlier
      // revision when a sync completes while confirmation is open.
      const approved = validChanges(changes);
      const api = async (path, method, data) => {
        const active = activeContext();
        if (path === "team") {
          const t = await active.api(path);
          checkWorkspace(t);
          return { ...t, booths: t.booths.filter(eligible(t.booths)) };
        }
        const booth = active.t.booths.find((b) => path === "booths/" + b.id);
        if (!booth || !eligible(active.t.booths)(booth))
          throw Error("收藏范围已变化");
        return active.api(path, method, data);
      };
      group.updated = await applyMenus(approved, { ...ctx, api }, signal);
    } else group.declined = true;
  }
  activeContext();
  for (const row of results) {
    if (!row?.candidates || !shared.has(accountById.get(row.id))) continue;
    row.candidates = row.candidates.map((c) =>
      shared.has("x/" + statusLink(c.url)?.handle)
        ? { ...c, classification: "review", sharedAccount: true }
        : c,
    );
  }
  publish();
  return group;
}
export function groupSummary(group) {
  if (group.error) return tr(group.error);
  const { total, results, updated, declined } = group;
  const hits = results.filter((r) =>
    r.candidates?.some((c) => c.classification === "matches"),
  );
  const review = results.filter(
    (r) => r.candidates?.length && !hits.includes(r),
  );
  const incomplete = results.filter(
    (r) => !r.candidates?.length && r.status !== "empty",
  );
  const empty = total - hits.length - review.length - incomplete.length;
  return [
    `共 ${total} 个社团，命中 ${hits.length} 个，待核实 ${review.length} 个，未找到 ${empty} 个，未完成 ${incomplete.length} 个。`,
    declined
      ? "已取消写入。"
      : updated
        ? `已更新 ${updated} 个社团。`
        : "未写入。",
    hits.length && hits.length <= 8
      ? "命中：" + hits.map((r) => r.name).join("、")
      : "",
    review.length && review.length <= 8
      ? "待核实：" + review.map((r) => r.name).join("、")
      : "",
    incomplete.length && incomplete.length <= 8
      ? "未完成：" + incomplete.map((r) => r.name).join("、")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
