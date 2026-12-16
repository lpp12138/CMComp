// Only the final answer and a single set of matching cards reach the dialog.
function visibleText(content) {
  if (typeof content !== "string") return "";
  return content
    .replace(
      /<(think(?:ing)?|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/^[\s\S]*<\/(?:think(?:ing)?|analysis|reasoning)\s*>/i, "")
    .trim();
}

export function parseReply(content) {
  let selection;
  const text = visibleText(content)
    .replace(/\[\[cards?\s*[:：]([^\]\n]*)\]\]/gi, (_, refs) => {
      selection =
        refs.trim().toLowerCase() === "none"
          ? []
          : [
              ...new Set(
                refs
                  .normalize("NFKC")
                  .split(/[,、\s]+/)
                  .filter((v) => /^\d+$/.test(v))
                  .map(Number),
              ),
            ];
      if (!selection.length && refs.trim().toLowerCase() !== "none")
        selection = undefined;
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
    .replace(/[\s\u200b]+/gu, " ");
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

export function finalCards(groups, answer, fresh, selection) {
  const text = normalize(answer);
  const candidates = new Map();
  for (const { matches, catalogQuery } of groups) {
    for (const { id, name, marked, reasons, card } of matches) {
      if (!name || !id || (fresh && marked)) continue;
      const old = candidates.get(id);
      const key = normalize(name).trim();
      candidates.set(id, {
        id,
        name: key,
        reasons: reasons ?? old?.reasons,
        catalogQuery: catalogQuery ?? old?.catalogQuery,
        card,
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
  const rows = (
    selected?.length || selection?.length === 0 ? selected : fallback
  ).slice(0, fresh ? 3 : 6);
  if (!rows.length) return;
  const query = rows[0].catalogQuery;
  return {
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
