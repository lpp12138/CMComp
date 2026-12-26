// Only the final answer and a single set of matching cards reach the dialog.
export function visibleText(content) {
  if (typeof content !== "string") return "";
  return content
    .replace(
      /<(think(?:ing)?|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/^\s*\{(?:"query":.*?,)?"cards":\[.*\]\}\s*$/gm, "")
    .replace(/^[\s\S]*<\/(?:think(?:ing)?|analysis|reasoning)\s*>/i, "")
    .trim();
}

export function parseReply(content) {
  let selection;
  const text = visibleText(content)
    // Normalize only the hidden marker. Preserve Japanese names and booth
    // codes in the answer exactly as written.
    .replace(/[\[［]{2}([^\[［\]］\n]*)[\]］]{2}/gu, (tag, body) => {
      const marker = /^cards?\s*:(.*)$/i.exec(body.normalize("NFKC"));
      if (!marker) return tag;
      const refs = marker[1].trim().toLowerCase();
      const numbers = refs
        .split(/[,、\s]+/)
        .filter((v) => /^\d+$/.test(v))
        .map(Number);
      selection =
        refs === "none"
          ? []
          : numbers.length
            ? [...new Set(numbers)]
            : undefined;
      return "";
    })
    .trim();
  const chars = Array.from(text);
  return {
    selection,
    answer:
      chars.length > 900 ? chars.slice(0, 899).join("").trimEnd() + "…" : text,
  };
}

function normalize(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(?:[^\S\n]|\u200b)+/gu, " ");
}

function position(text, key) {
  if (!key) return -1;
  // Preserve word boundaries for short names like A or Art.
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1)) {
    const left = /[a-z0-9]/.test(text[i - 1] || "") && /^[a-z0-9]/.test(key);
    const right =
      /[a-z0-9]/.test(text[i + key.length] || "") && /[a-z0-9]$/.test(key);
    if (!left && !right) return i;
  }
  return -1;
}

// A missing marker allows name matching. Override an explicit "none" only
// for a clear endorsement in the answer, never for an incidental mention.
function endorsed(text, row, declined, mentioned, index) {
  // A comma-separated list of names shares the same introductory phrase.
  let start = row.position;
  for (let i = index - 1; i >= 0; i--) {
    const other = mentioned[i];
    const end = other.position + other.name.length;
    if (end <= start && /^\s*,\s*$/.test(text.slice(end, start)))
      start = other.position;
  }
  const before = text.slice(0, start);
  const after = text.slice(row.position + row.name.length);
  const boundary = /[。!?;,\n]|\.\s/;
  const left = before.split(boundary).at(-1);
  const right = after.split(boundary, 1)[0];
  const lines = before.split("\n");
  const bullet = /^\s*(?:[-*•]\s+|\d+[.)、]\s*)/;
  if (bullet.test(lines.pop())) {
    while (lines.length && bullet.test(lines.at(-1))) lines.pop();
  }
  const heading = lines.at(-1)?.trim();
  // Unconfirmed releases don't invalidate a creator recommendation.
  const context = [heading?.endsWith(":") ? heading : "", left, right]
    .join(" ")
    .replace(
      /(?:品书|品書|新刊|再版|发售|發售|頒布)未(?:核[实實]|确[认認]|確認)|\bno menu posted\b|\bno new (?:book|release)s?\b/gu,
      " ",
    );
  if (
    /不(?:太|能|会|會|作[为為]|列入)?(?:推|建議|建议|符合|合适|合適)|[未没沒](?:找到|有推)|未(?:核[实實]|确[认認]|確認)|[无無]法推|排除/u.test(
      context,
    ) ||
    /でき(?:ません|ない)|しません|しない|ではありません|対象外/u.test(
      context,
    ) ||
    /\b(?:no|not|never|cannot|unverified|excluded)\b|n['’]t\b/u.test(context)
  )
    return false;
  if (!declined) return true;
  if (["conflict", "unmatched", "partial", "local"].includes(row.status))
    return false;
  return /推[荐薦]|值得[看逛]|首[选選]|おすすめ|オススメ|推奨|\b(?:recommend(?:ed|ations?)?|top picks?|suggest)\b/u.test(
    context,
  );
}

export function finalCards(groups, answer, fresh, selection, checks, limit = 6) {
  const text = normalize(answer);
  const candidates = new Map();
  for (const { matches, catalogQuery } of groups) {
    for (const { id, name, marked, reasons, card, crossCheck } of matches) {
      if (!name || !id) continue;
      if (fresh && marked) {
        // A newer lookup may have discovered a favorite after a local read.
        candidates.delete(id);
        continue;
      }
      const old = candidates.get(id);
      const key = normalize(name).trim();
      candidates.set(id, {
        id,
        name: key,
        reasons: reasons ?? old?.reasons,
        catalogQuery: catalogQuery ?? old?.catalogQuery,
        card,
        status: checks?.get(id)?.status ?? crossCheck?.status ?? old?.status,
        position: position(text, key),
      });
    }
  }
  const mentioned = [...candidates.values()]
    .filter((row) => row.position >= 0)
    .sort((a, b) => a.position - b.position || b.name.length - a.name.length);
  // Only show names selected in the final answer, never an intermediate search page.
  const fallback = mentioned.filter(
    (row, i) =>
      !mentioned.some((other) => other !== row && other.name === row.name) &&
      endorsed(text, row, selection?.length === 0, mentioned, i) &&
      !mentioned
        .slice(0, i)
        .some(
          (other) =>
            row.position >= other.position &&
            row.position + row.name.length <=
              other.position + other.name.length,
        ),
  );
  // Only references issued for this turn can select cards. An explicit
  // selection separates a recommendation from nearby or rejected circles.
  const byCard = new Map(
    [...candidates.values()].map((row) => [row.card, row]),
  );
  const selected = selection?.map((n) => byCard.get(n)).filter(Boolean);
  // Stale references must not turn incidental prose into a different card.
  const rows = (selection?.length ? selected : fallback).slice(0, limit);
  if (!rows.length) return;
  const query = rows[0].catalogQuery;
  return {
    explicitSelection: !!selected?.length,
    matches: rows.map(({ id, reasons }) => ({ id, reasons })),
    catalogQuery: rows.every(
      (row) =>
        row.catalogQuery?.query === query?.query &&
        row.catalogQuery?.day === query?.day,
    )
      ? query
      : undefined,
  };
}

// A shared clock spaces live assistant searches across turns without delaying manual browsing.
export function catalogPacer(interval = 1200) {
  let next = 0;
  return async (signal) => {
    signal.throwIfAborted();
    const delay = next - Date.now();
    if (delay > 0)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", cancel);
          resolve();
        }, delay);
        function cancel() {
          clearTimeout(timer);
          reject(signal.reason);
        }
        signal.addEventListener("abort", cancel, { once: true });
      });
    signal.throwIfAborted();
    next = Date.now() + interval;
  };
}
