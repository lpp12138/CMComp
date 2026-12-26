import { menuProvider } from "./menuSearch.js";
import { menuFavorites } from "./chatMenuGroup.js";
import {
  previewCandidates,
  scanState,
  identity,
  sharedAccounts,
} from "./mcpScan.js";

// Keep only the latest selection for this roster. Recheck marked rows even
// on the same array: local edits can replace or mutate entries in place.
// Resolving every desk again on each page is expensive for bulk imports.
const selections = new WeakMap();
function selection(booths, args) {
  const key = JSON.stringify([
    args.day,
    args.color,
    args.source,
    args.priority,
    args.missing,
  ]);
  const cached = selections.get(booths);
  if (cached?.key === key) {
    let index = 0;
    for (const b of booths) {
      if (!b.marked) continue;
      const last = cached.marked[index];
      if (
        last?.row !== b ||
        last.id !== b.id ||
        last.corporate !== b.corporate ||
        last.space !== b.space ||
        last.day !== b.day ||
        last.color !== b.color ||
        last.priority !== b.priority ||
        last.webId !== b.webId ||
        last.sourceId !== b.sourceId ||
        last.hasImage !== !!b.imageUrl
      ) {
        index = -1;
        break;
      }
      index++;
    }
    if (index === cached.marked.length) return cached;
  }
  const marked = [];
  for (const b of booths) {
    if (!b.marked) continue;
    const { id, corporate, space, day, color, priority, webId, sourceId } = b;
    marked.push({
      row: b,
      id,
      corporate,
      space,
      day,
      color,
      priority,
      webId,
      sourceId,
      hasImage: !!b.imageUrl,
    });
  }
  const targets = menuFavorites(booths, args);
  const result = { key, marked, targets, ids: targets.map((b) => b.id) };
  selections.set(booths, result);
  return result;
}

function visionHit(c, event) {
  return (
    c.classification === "matches" &&
    /^menu\b/i.test(c.evidence?.replace(/^[*#\s]+/, "") || "") &&
    c.menuUrl &&
    c.images.length === 1 &&
    !c.cachedAt &&
    !c.sharedAccount &&
    !c.conflict &&
    c.verified !== false &&
    c.editions.includes(event)
  );
}

function preview(booth, row, event, vision, shared) {
  const { id, name, day, hall, space, author } = booth;
  const { candidates, candidateCount, unique } = previewCandidates(
    Array.isArray(row.candidates) ? row.candidates : [],
    booth,
    event,
    shared,
    vision ? visionHit : undefined,
  );
  const { status, reason, coverage, errors, unread, fallback } = row;
  let state = scanState({ status, candidates });
  if (vision && candidates.length) {
    state = status === "ready" && unique ? "hit" : "review";
  } else if (state === "confident") {
    state = "hit";
  }
  if (errors?.length || unread?.length || fallback)
    state = candidates.length ? "review" : "incomplete";
  return {
    id,
    name,
    day,
    hall,
    space,
    author,
    state,
    status,
    reason: typeof reason === "string" ? reason.slice(0, 240) : undefined,
    coverage,
    fallback,
    unread,
    ...(Array.isArray(errors) &&
      errors.length && {
        failedTools: [...new Set(errors.map((e) => e?.tool).filter(Boolean))],
      }),
    candidateCount,
    candidates,
  };
}

// The provider may defer targets beyond a single upstream batch. Only
// advance deferred IDs, and stop when the reader makes no progress.
async function collect(page, ctx, mode, signal) {
  const scanned = new Map();
  // Some upstream readers only check the signal between requests. A hung
  // call must not discard completed results at the bridge deadline.
  let cancel;
  const stopped = new Promise((resolve) => {
    cancel = () => resolve();
  });
  signal.addEventListener("abort", cancel, { once: true });
  async function batch(pending) {
    while (pending.length && !signal.aborted) {
      let rows;
      try {
        rows = await Promise.race([
          ctx.scan(pending, signal, mode, () => {}, ctx.menuRequest),
          stopped,
        ]);
        signal.throwIfAborted();
      } catch {
        for (const { id } of pending) {
          scanned.set(id, {
            status: signal.aborted ? "timeout" : "scan-error",
          });
        }
        return;
      }
      const deferred = [];
      const byId = new Map();
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row?.id) byId.set(row.id, byId.has(row.id) ? null : row);
        }
      }
      for (const booth of pending) {
        const row = byId.get(booth.id) ?? { status: "missing-result" };
        scanned.set(booth.id, row);
        if (row.status === "deferred" && !row.candidates?.length)
          deferred.push(booth);
      }
      if (pending.length === deferred.length) return;
      pending = deferred;
    }
  }
  if (mode === "tools") {
    // The vision worker accepts exactly one target per call.
    let index = 0;
    const workers = Math.min(page.length, 4, Math.max(1, ctx.menuWorkers || 1));
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (index < page.length && !signal.aborted)
          await batch([page[index++]]);
      }),
    );
  } else {
    await batch(page);
  }
  signal.removeEventListener("abort", cancel);
  return scanned;
}

export async function findGroupMenus(args, ctx, signal) {
  signal?.throwIfAborted();
  if (args.allMarked === false)
    throw Error("此工具只查星标社团，指定摊位请用 scan_menus");
  const { offset = 0, limit = 5, mode = "auto" } = args;
  const vision = mode === "tools";
  if (
    vision &&
    (!ctx.capabilities?.menuAgent ||
      !ctx.capabilities.scan ||
      !menuProvider(ctx.modelSettings?.()))
  )
    throw Error("视觉核对需要已配置模型的原生客户端，请改用 mode=auto");
  const { id, event, booths, me } = ctx.t;
  const member = me?.id;
  const selected = selection(booths, args);
  const targets = selected.targets;
  const page = targets.slice(offset, offset + limit);
  const before = page.map(identity);
  // Return finished rows before the 300s bridge deadline.
  let scanned;
  if (page.length) {
    const timeout = AbortSignal.timeout(270000);
    scanned = await collect(
      page,
      ctx,
      mode,
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
  }
  signal?.throwIfAborted();
  // Keep identities and pagination aligned if favorites change mid-call.
  const current = ctx.t;
  const active = selection(current.booths, args);
  if (
    current.id !== id ||
    current.event !== event ||
    current.me?.id !== member ||
    active.targets.length !== targets.length ||
    (active !== selected &&
      selected.ids.some((key, i) => key !== active.ids[i])) ||
    before.some(
      (snapshot, i) => snapshot !== identity(active.targets[offset + i]),
    )
  )
    throw Error("清单或收藏范围已变更，请重新查找");
  const shared = page.some((b) => scanned.get(b.id)?.candidates?.length)
    ? sharedAccounts(current.booths)
    : undefined;
  const totals = { hit: 0, review: 0, empty: 0, incomplete: 0 };
  const results = page.map((b) => {
    const row = scanned.get(b.id) ?? { status: "timeout" };
    const result = preview(b, row, event, vision, shared);
    totals[result.state]++;
    return result;
  });
  const end = offset + page.length;
  return {
    event,
    mode,
    total: targets.length,
    offset,
    nextOffset: end < targets.length ? end : null,
    totals,
    results,
  };
}
