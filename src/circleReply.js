// Presentation only. Never use a model-supplied name, URL or list number
// to grant a card its identity, links, map or favorite actions.
const fold = (s) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const clean = (s) => s.replace(/\*\*([^*\n]+)\*\*/g, "$1").trim();
const bullet = /^\s*(?:\d+[.．、)]\s*|[-*•+]\s+)/u;
const divider = /^[\s:：—–,，、·-]+/u;
const circleContext =
  /社[团團]|摊位|攤位|出展|品[书書]|新刊|本子|サークル|お品書き|서클|\bcircles?\b/i;

function findCard(title, rows) {
  const label = fold(title);
  // Keep exact names ahead of possible author aliases. Never guess between
  // two same-named circles, including different days of the same event.
  for (const field of ["name", "alias", "author"]) {
    const found = rows.filter((r) => r[field] && fold(r[field]) === label);
    if (found.length) return found.length === 1 ? found[0] : null;
  }
}

// Trim a redundant heading only when both day and desk match the card.
// Keep conflicting placements, dates, editions and other qualifiers intact.
function trimPlacement(text, booth) {
  if (!booth?.space || !booth.day) return text;
  const head = /^[（(]([^()（）]+)[）)]\s*/u.exec(text);
  if (!head) return text;
  const place = (s) =>
    s
      .normalize("NFKC")
      .replace(/[\s·・]/g, "")
      .replace("東", "东");
  const printed = place(head[1]);
  const desk = place((booth.hall || "") + booth.space);
  return [booth.day + "日目", "D" + booth.day, "第" + booth.day + "天"].some(
    (day) => printed === day + desk,
  )
    ? text.slice(head[0].length).replace(divider, "")
    : text;
}

function formatReply(answer, result, index, question) {
  const matches = result?.matches || [];
  const leads = result?.leads || [];
  const rows = [
    ...[...matches, ...(result?.moreMatches || [])].map((entry) => {
      const booth = entry.directory || index.get(entry.id);
      return {
        entry,
        booth,
        name: booth?.name,
        author: booth?.author,
        alias: entry.alias,
      };
    }),
    ...leads.map((entry) => ({ entry, name: entry.name })),
  ];
  if (!rows.length && !circleContext.test(question + " " + answer)) return;
  const labels = [
    ...new Set(
      rows.flatMap((r) => [r.name, r.alias, r.author]).filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length);
  const intro = [],
    sections = [],
    unmatched = [];
  let current;
  for (const raw of answer.split("\n")) {
    const marker = bullet.exec(raw)?.[0] || "";
    const numbered = !!marker;
    const text = raw.slice(marker.length).trim();
    if (!text) {
      current = undefined;
      continue;
    }
    const bold = /^\*\*([^*]+)\*\*(.*)$/u.exec(text);
    const label =
      bold?.[1]?.trim() ||
      labels.find(
        (name) =>
          text.startsWith(name) &&
          (!text[name.length] ||
            /[\s，、,：:（(。—–-]/u.test(text[name.length])),
      );
    let row = label ? findCard(label, rows) : undefined;
    let qualifier = "";
    // An ambiguous exact name (null) must not fall back to a shorter name.
    if (bold && row === undefined) {
      const suffix = /[（(][^()（）]+[）)]$/u.exec(label);
      if (suffix) {
        row = findCard(label.slice(0, suffix.index), rows);
        if (row) qualifier = suffix[0];
      }
    }
    if (row || (!result && bold && numbered && label && label.length <= 80)) {
      const rest = (bold ? bold[2] : text.slice(label.length)).replace(
        divider,
        "",
      );
      current = {
        row,
        name: label,
        parts: [qualifier + rest],
        indent: numbered ? marker.length : Infinity,
      };
      sections.push(current);
      continue;
    }
    // Only an indented continuation in the same paragraph can inherit a
    // card. An unknown heading or list item ends that association.
    const heading =
      numbered || bold || label || /^[#>]|^[^。！？]+[:：—–（(]/u.test(text);
    if (current && raw.search(/\S/u) >= current.indent && !heading) {
      current.parts.push(text);
      continue;
    }
    current = undefined;
    if (
      sections.length ||
      unmatched.length ||
      (heading && (numbered || bold || label || !/^结论[：:]/u.test(text)))
    ) {
      unmatched.push(raw);
    } else intro.push(raw);
  }
  if (
    !sections.length &&
    (!rows.length || (!unmatched.length && answer.length < 110))
  )
    return;
  if (!sections.length && !unmatched.length)
    return { ...result, original: answer };
  const notes = new Map(),
    pending = [];
  let original = unmatched.length ? answer : undefined;
  for (const { row, name, parts } of sections) {
    const note = trimPlacement(clean(parts.join("\n")), row?.booth);
    if (row) {
      if (note)
        notes.set(
          row.entry,
          [notes.get(row.entry), note].filter(Boolean).join("\n"),
        );
    } else if (!result) {
      pending.push({ name, note });
    }
  }
  const summary = clean(intro.join("\n"))
    .replace(/^结论[：:]\s*/, "")
    .replace(/^(?:候选|推荐|结果)如下[：:。]?$/, "");
  if (summary.length > 100) original = answer;
  const withNote = (entry) =>
    notes.has(entry) ? { ...entry, note: notes.get(entry) } : entry;
  return {
    ...result,
    matches: matches.map(withNote),
    moreMatches: result?.moreMatches?.map(withNote),
    leads: leads.map(withNote),
    pending,
    unmatched: clean(unmatched.join("\n")),
    original,
    intro: summary.length <= 100 ? summary : "",
  };
}

// Keep raw replies for memory and follow-ups. Restored text-only history can
// still show named entries, but has no authority to create live booth links.
export function circleTranscript(lines, index) {
  const output = [];
  let question = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.role === "user") question = line.content;
    if (line.role === "assistant") {
      const next = lines[i + 1];
      const result =
        next?.role === "step" && (next.matches?.length || next.leads?.length)
          ? next
          : undefined;
      const formatted = formatReply(line.content, result, index, question);
      if (formatted) {
        if (result) i++;
        if (formatted.intro) output.push({ ...line, content: formatted.intro });
        output.push({ ...formatted, role: "step", circleReply: true });
        continue;
      }
    }
    output.push(line);
  }
  return output;
}
