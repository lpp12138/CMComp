// A bookmark points to an ordinal in the filtered list. The sub-position is
// zero for the main slot and 1..3 for a PR that can wrap onto a line alone.
export function gridLines(layout, top, pitch, gap) {
  const { starts, entries, lines } = layout;
  const count = starts.length - 1;
  function line(i) {
    if (i < 0 || i >= count) return;
    let entry = starts[i];
    while (entry < starts[i + 1] && entries[entry].index < 0) entry++;
    if (entry === starts[i + 1]) return;
    const { index, pr } = entries[entry];
    return {
      index,
      part: pr + 1,
      line: i + 1,
      top: top + i * pitch,
      height: pitch - gap,
    };
  }
  return {
    byNumber: n => line(n - 1),
    at: (y) =>
      line(Math.max(0, Math.min(count - 1, Math.floor((y - top) / pitch)))),
    locate({ index, part }) {
      let i = lines[index];
      if (i === undefined) return;
      // Clamp to the last visible part if PR display was reduced.
      while (i + 1 < count) {
        const next = entries[starts[i + 1]];
        if (next.index !== index || next.pr + 1 > part) break;
        i++;
      }
      return line(i);
    },
  };
}

export function directoryRows(root, layout) {
  const el = root?.querySelector(".cg-grid, .dir-rows");
  if (!el) return;
  const { left, width, top } = el.getBoundingClientRect();
  if (layout?.bookmarkLines)
    return { left, width, ...layout.bookmarkLines(top) };

  // Small lists use flex layout without a virtualizer. Measure real line
  // breaks so zoom, double-width cards and wrapping text need no estimates.
  const lines = [],
    slots = [];
  let index = -1,
    part = 0;
  for (const node of el.children) {
    if (node.classList.contains("cg-placeholder")) continue;
    if (node.classList.contains("cg-pr")) part++;
    else {
      index++;
      part = 0;
    }
    const rect = node.getBoundingClientRect();
    if (!rect.height) continue;
    if (lines.at(-1)?.top !== rect.top)
      lines.push({
        index,
        part,
        line: lines.length + 1,
        top: rect.top,
        height: rect.height,
      });
    (slots[index] ??= []).push(lines.at(-1));
  }
  return {
    left,
    width,
    byNumber: n => lines[n - 1],
    at: (y) => lines.find((row) => row.top + row.height > y) ?? lines.at(-1),
    locate: ({ index, part }) => slots[index]?.[part] ?? slots[index]?.at(-1),
  };
}
