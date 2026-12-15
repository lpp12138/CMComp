// Only the final answer and a single set of matching cards reach the dialog.
export function answerText(content) {
  if (typeof content !== "string") return "";
  const clean = content
    .replace(
      /<(think(?:ing)?|analysis|reasoning)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/^[\s\S]*<\/(?:think(?:ing)?|analysis|reasoning)\s*>/i, "")
    .trim();
  const chars = Array.from(clean);
  return chars.length > 900
    ? chars.slice(0, 899).join("").trimEnd() + "…"
    : clean;
}

export function finalCards(groups, answer, fresh) {
  const candidates = new Map();
  for (const { matches, catalogQuery } of groups) {
    for (const { id, name, marked, reasons } of matches) {
      if (fresh && marked) continue;
      const old = candidates.get(id);
      candidates.set(id, {
        id,
        name,
        reasons: reasons ?? old?.reasons,
        catalogQuery: catalogQuery ?? old?.catalogQuery,
        position: answer.indexOf(name),
      });
    }
  }
  const mentioned = [...candidates.values()]
    .filter((row) => row.position >= 0)
    .sort((a, b) => a.position - b.position || b.name.length - a.name.length);
  // Only show names selected in the final answer, never an intermediate search page.
  const rows = mentioned
    .filter(
      (row, i) =>
        !mentioned
          .slice(0, i)
          .some(
            (other) =>
              row.position >= other.position &&
              row.position + row.name.length <=
                other.position + other.name.length,
          ),
    )
    .slice(0, fresh ? 3 : 6);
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
