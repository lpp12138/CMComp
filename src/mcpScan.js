import { menuFinding, menuConflict } from "./menuFinding.js";
import { conflictingMenu, evidence } from "../agent/assess.js";
import { profile } from "./browserScan.js";
import { menuProvider } from "./menuSearch.js";
import { menuPatch } from "./menuDecision.js";
import { socialLinks } from "./social.js";

function link(value) {
  if (typeof value !== "string" || value.length > 2048) return;
  if (/\p{Cc}/u.test(value)) return;
  const url = URL.parse(value);
  if (url && /^https?:$/.test(url.protocol) && !url.username && !url.password)
    return value;
}

const excerpt = (value, length) =>
  typeof value === "string" ? value.slice(0, length) : undefined;

// A scan page usually contains just a handful of booths in a large catalog.
// Cache URL parsing, never ownership. Keep a value snapshot of every input
// used by socialLinks, including CSV fields and arrays editable in place.
const accounts = new WeakMap();
const noAccounts = [];
function sameLinks(values, start, saved) {
  const length = Math.max(0, (values?.length || 0) - start);
  if (length !== (saved?.length || 0)) return false;
  for (let i = 0; i < length; i++)
    if (values[start + i] !== saved[i]) return false;
  return true;
}

function accountKeys(booth) {
  const { socialUrl, description, menuUrl, imageUrl, circleUrl, rawRow } =
    booth;
  const links = Array.isArray(booth.socialUrls) ? booth.socialUrls : undefined;
  const profiles = Array.isArray(booth.profileUrls)
    ? booth.profileUrls
    : undefined;
  const csv = rawRow?.[14];
  // Most passive directory rows have no account data. Avoid retaining
  // per-booth snapshots for those rows.
  if (
    !socialUrl &&
    !links?.length &&
    !profiles?.length &&
    !csv &&
    !(rawRow?.length > 22) &&
    !description?.includes("://")
  )
    return noAccounts;
  const cached = accounts.get(booth);
  if (
    cached &&
    cached.socialUrl === socialUrl &&
    cached.description === description &&
    cached.menuUrl === menuUrl &&
    cached.imageUrl === imageUrl &&
    cached.circleUrl === circleUrl &&
    cached.csv === csv &&
    sameLinks(links, 0, cached.links) &&
    sameLinks(profiles, 0, cached.profiles) &&
    sameLinks(rawRow, 22, cached.extra)
  )
    return cached.keys;

  const keys = [];
  const sources = socialLinks(booth);
  if (profiles?.length) sources.push(...socialLinks({ socialUrls: profiles }));
  for (const { href, label } of sources) {
    if (label !== "X" && label !== "Bluesky") continue;
    const key = profile(href)?.join("/");
    if (key) keys.push(key);
  }
  accounts.set(booth, {
    socialUrl,
    description,
    menuUrl,
    imageUrl,
    circleUrl,
    csv,
    links: links?.slice(),
    profiles: profiles?.slice(),
    extra: rawRow?.length > 22 ? rawRow.slice(22) : undefined,
    keys,
  });
  return keys;
}

// Count owners across the roster, not just the current scan page. One
// creator may publish for several desks or days under the same account.
export function sharedAccounts(booths) {
  const owners = new Map();
  const shared = new Set();
  for (const booth of booths) {
    for (const key of accountKeys(booth)) {
      if (!owners.has(key)) owners.set(key, booth.id);
      else if (owners.get(key) !== booth.id) shared.add(key);
    }
  }
  return shared;
}

// Check the full caption and image transcript before clipping either for MCP.
// An image reading is separate evidence, not part of the author's caption.
export function compactCandidate(candidate, booth, event, shared) {
  const text = typeof candidate.text === "string" ? candidate.text : "";
  const transcript =
    typeof candidate.evidence === "string" ? candidate.evidence : "";
  const editions = [
    ...new Set(
      [
        ...evidence({ text }).labels,
        ...evidence({ text: transcript }).labels,
      ].map((n) => "C" + n),
    ),
  ];
  const edition = String(event).normalize("NFKC").trim().toUpperCase();
  const conflict =
    conflictingMenu({ text }, booth) ||
    conflictingMenu({ text: transcript }, booth) ||
    (/^C\d{2,3}$/.test(edition) && editions.some((n) => n !== edition));
  const menuUrl = link(candidate.menuUrl);
  const sharedAccount = shared?.size && shared.has(profile(menuUrl)?.join("/"));
  const images = Array.isArray(candidate.images)
    ? candidate.images.slice(0, 4).map(link).filter(Boolean)
    : [];
  const confident = !!(
    candidate.confident === true &&
    menuUrl &&
    candidate.verified !== false &&
    !conflict &&
    !sharedAccount &&
    !candidate.cachedAt &&
    Array.isArray(candidate.images) &&
    (!candidate.images.length ||
      (images[0] === candidate.images[0] && images.length))
  );
  return {
    menuUrl,
    images,
    text: text.slice(0, 300),
    date: excerpt(candidate.date, 48),
    handle: excerpt(candidate.handle, 64),
    verified:
      typeof candidate.verified === "boolean" ? candidate.verified : undefined,
    confident,
    conflict,
    editions,
    sharedAccount: sharedAccount || undefined,
    reason: conflict
      ? "届次、日期或摊位冲突，请核对原帖"
      : sharedAccount
        ? "同一账号关联多个摊位，请核对归属"
        : excerpt(candidate.reason, 160),
    classification: excerpt(candidate.classification, 24),
    evidence: excerpt(transcript, 240) || undefined,
    cachedAt: candidate.cachedAt,
  };
}

export function scanState(
  { candidates, status, errors, unread, fallback },
  preview = true,
) {
  const partial = fallback || errors?.length || unread?.length;
  if (!candidates.length)
    return status === "empty" && !partial ? "empty" : "incomplete";
  if (status !== "ready") return "review";
  // Finding a page is positive evidence even when a different account
  // failed. Auto-fill still needs a complete scan with one safe choice.
  if (preview && candidates.some((c) => c.finding)) {
    // Distinct pages can be shown together. The same attachment attributed
    // to different posts is still ambiguous, as is a fallback-only scan.
    const pages = new Map();
    for (const c of candidates) {
      if (!c.finding) continue;
      for (const url of c.images) {
        const key = URL.parse(url)?.pathname || url;
        if (pages.has(key) && pages.get(key) !== c.menuUrl) return "review";
        pages.set(key, c.menuUrl);
      }
    }
    return fallback ? "review" : "confident";
  }
  return !partial && candidates.filter((c) => c.confident).length === 1
    ? "confident"
    : "review";
}

// The two buckets preserve stable order without sorting or retaining a long
// timeline. Never skip a potential match before the top three are confident:
// even a late second match must veto automatic saving.
export function previewCandidates(
  posts,
  booth,
  event,
  shared,
  visual = false,
  applying = false,
) {
  const matches = [],
    others = [];
  let candidateCount = 0;
  for (const post of posts) {
    if (!post || typeof post !== "object") continue;
    candidateCount++;
    if (
      matches.length === 3 ||
      (others.length === 3 &&
        !visual &&
        post.confident !== true &&
        (applying || !post.verified || !post.images?.length))
    )
      continue;
    const item = compactCandidate(post, booth, event, shared);
    if (visual) item.confident = false;
    if (
      !applying &&
      (visual || (!item.confident && post.verified === true)) &&
      item.menuUrl &&
      item.images.length > 0
    ) {
      item.conflict = menuConflict(post, booth, event);
      item.finding = menuFinding(post, booth, event, shared);
      if (item.finding) {
        if (item.classification === "review") {
          item.modelClassification = item.classification;
          item.classification = "matches";
        }
        item.reason =
          item.finding === "image" ? "模型命中" : "作者已发布本届品书";
      }
    }
    if (item.confident || item.finding) matches.push(item);
    else if (others.length < 3) others.push(item);
  }
  return {
    candidates: matches.concat(others).slice(0, 3),
    candidateCount,
  };
}

// Include the public identity used to retrieve the post. An ID may survive
// a directory refresh even when the author, booth or social account changes.
export function identity(b) {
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

function scanMode(args, ctx) {
  const mode = args.mode ?? "auto";
  if (mode === "auto" || mode === "reader") return mode;
  if (args.apply) throw Error("该查找模式只支持预览，请设置 apply=false");
  if (mode !== "name" && new Set(args.ids).size !== 1)
    throw Error("此模式请用 ids 指定一个本地摊位");
  const provider = menuProvider(ctx.modelSettings?.());
  if (mode === "tools") {
    if (!ctx.capabilities?.menuAgent || !ctx.capabilities.scan || !provider)
      throw Error("视觉查找需要已配置模型的原生客户端，请改用 auto");
  } else {
    if (mode === "explore" && provider !== "xai")
      throw Error("自主查找需要 X Search，请改用 auto");
    if (!provider || provider === "reader")
      throw Error("按社团名查找需要支持品书联网搜索的接口，请改用 auto");
  }
  return mode;
}

export async function runMenuScan(args, ctx, signal, applyMenus) {
  signal?.throwIfAborted();
  const mode = scanMode(args, ctx);
  const { t, scan } = ctx;
  const { id, event } = t;
  const member = t.me?.id;
  const wanted = args.ids ? new Set(args.ids) : undefined;
  const roster = new Map();
  for (const b of t.booths)
    if (wanted ? wanted.has(b.id) : b.marked) roster.set(b.id, b);
  const ids = [...(wanted || roster.keys())];
  const targets = ids.map((key) => roster.get(key)).filter(Boolean);
  const before = new Map(targets.map((b) => [b.id, identity(b)]));
  const unchanged = (b) => before.has(b.id) && before.get(b.id) === identity(b);
  const shared = targets.length ? sharedAccounts(t.booths) : new Set();
  const rows = targets.length
    ? await scan(targets, signal, mode, undefined, ctx.menuRequest)
    : [];
  signal?.throwIfAborted();
  // Never fall back to array position. Deferred and failed lookups can
  // return sparse, reordered results. Duplicate replies are ambiguous.
  const replies = new Map();
  for (const row of rows)
    if (before.has(row?.id))
      replies.set(row.id, replies.has(row.id) ? null : row);

  const positions = new Map();
  if (targets.length) {
    const current = ctx.t;
    if (
      current.id !== id ||
      current.event !== event ||
      current.me?.id !== member
    )
      throw Error("清单已切换，请重新提问");
    roster.clear();
    for (let i = 0; i < current.booths.length; i++) {
      const b = current.booths[i];
      if (!before.has(b.id)) continue;
      roster.set(b.id, b);
      if (args.apply) positions.set(b.id, i);
    }
    if (rows.some((row) => row?.candidates?.length))
      for (const key of sharedAccounts(current.booths)) shared.add(key);
  }

  const summary = { confident: 0, review: 0, empty: 0, incomplete: 0 };
  const batch = [];
  const results = ids.map((key) => {
    const b = roster.get(key);
    const row = replies.get(key);
    const same = b && unchanged(b);
    if (!same || !Array.isArray(row?.candidates)) {
      summary.incomplete++;
      return {
        id: key,
        status: "incomplete",
        state: "incomplete",
        candidates: [],
        reason: !b
          ? "当前清单中没有此 ID，请重新查找"
          : !same
            ? "摊位资料已变化，请重新查找"
            : row === null
              ? "摊位返回多组结果，请单独重查"
              : "未收到此摊位的有效结果",
      };
    }
    const { candidates, candidateCount } = previewCandidates(
      row.candidates,
      b,
      event,
      shared,
      mode === "tools",
      args.apply,
    );
    const status = row.status || (candidates.length ? "ready" : "incomplete");
    const state = scanState({ ...row, candidates, status }, !args.apply);
    summary[state]++;
    if (args.apply && b.marked && state === "confident") {
      const patch = menuPatch(b, candidates);
      if (patch) batch.push(patch);
    }
    return {
      id: key,
      name: b.name,
      day: b.day,
      hall: b.hall,
      space: b.space,
      marked: !!b.marked,
      status,
      state,
      fallback: row.fallback || undefined,
      accounts: row.accounts?.filter(link).slice(0, 10),
      unread: row.unread?.filter(link).slice(0, 10),
      coverage: row.coverage,
      counts: row.counts,
      failedTools: row.errors?.length
        ? [...new Set(row.errors.map((e) => e.tool).filter(Boolean))]
        : undefined,
      reason: excerpt(row.reason, 200),
      candidateCount,
      candidates,
    };
  });
  let updated = 0;
  const updatedIds = [];
  if (batch.length) {
    if (ctx.approveMenus && (await ctx.approveMenus(batch)) === false)
      throw Error("用户已拒绝此次操作");
    signal?.throwIfAborted();
    const proposed = new Map(batch.map((patch) => [patch.id, patch.menuUrl]));
    const api = async (path, ...rest) => {
      if (!ctx.writable || ctx.viewGit) throw Error("当前 MCP 连接只读");
      // The user can switch workspaces while a previous PATCH is pending.
      const live = ctx.t;
      if (live.id !== id || live.event !== event || live.me?.id !== member)
        throw Error("清单已切换，请重新提问");
      if (path.startsWith("booths/") && rest[0] === "PATCH") {
        const key = path.slice("booths/".length);
        // Reuse offsets across immutable roster updates. Reindex on reorder.
        const booths = live.booths;
        if (booths[positions.get(key)]?.id !== key) {
          positions.clear();
          for (let i = 0; i < booths.length; i++)
            if (before.has(booths[i].id)) positions.set(booths[i].id, i);
        }
        const booth = booths[positions.get(key)];
        if (!booth || !unchanged(booth))
          throw Error("摊位资料已变化，请重新查找");
        const result = await ctx.api(path, ...rest);
        updatedIds.push(key);
        return result;
      }
      const result = await ctx.api(path, ...rest);
      if (path !== "team") return result;
      if (
        result.id !== id ||
        result.event !== event ||
        result.me?.id !== member
      )
        throw Error("清单已切换，请重新提问");
      const latestShared = sharedAccounts(result.booths);
      const booths = result.booths.filter(
        (b) =>
          unchanged(b) &&
          !latestShared.has(profile(proposed.get(b.id))?.join("/")),
      );
      return { ...result, booths };
    };
    updated = await applyMenus(batch, { ...ctx, api }, signal);
  }
  return {
    event,
    mode,
    total: ids.length,
    summary,
    updated,
    ...(args.apply && { updatedIds }),
    results,
  };
}
