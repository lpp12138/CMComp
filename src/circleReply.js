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
    if (found.length) return found.length === 1 ? found[0] : undefined;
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
    sections = [];
  for (const raw of answer.split("\n")) {
    const numbered = bullet.test(raw);
    const text = raw.replace(bullet, "").trim();
    if (!text) continue;
    const bold = /^\*\*([^*]+)\*\*(.*)$/u.exec(text);
    const label =
      bold?.[1]?.trim() ||
      labels.find(
        (name) =>
          text.startsWith(name) &&
          (!text[name.length] ||
            /[\s，、,：:（(。—–-]/u.test(text[name.length])),
      );
    const row =
      label &&
      (findCard(label, rows) ||
        findCard(label.replace(/[（(][^()（）]+[）)]$/u, ""), rows));
    if (row || (bold && numbered && label && label.length <= 80)) {
      const rest = (bold ? bold[2] : text.slice(label.length)).replace(
        divider,
        "",
      );
      sections.push({ row, name: label, parts: [rest] });
    } else if (sections.length && !numbered) {
      sections.at(-1).parts.push(text);
    } else intro.push(raw);
  }
  if (!sections.length) {
    if (!rows.length || answer.length < 110) return;
    // Keep long analyses accessible without pushing every card off screen.
    if (rows.length === 1) sections.push({ row: rows[0], parts: [answer] });
    else return { ...result, original: answer };
  }
  const notes = new Map(),
    pending = [];
  let original;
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
    } else original = answer;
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
