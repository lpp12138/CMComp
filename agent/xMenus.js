import { modelBase, interactiveGrok } from "./model.js";

export function statusLink(value) {
  const url = URL.parse(value);
  if (
    !/^https?:$/.test(url?.protocol) ||
    !/^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(url.hostname)
  )
    return;
  const match =
    /^\/(?:i\/web|([a-z0-9_]{1,15}))\/status\/(\d+)(?:\/photo\/\d+)?\/?$/i.exec(
      url.pathname,
    );
  if (!match) return;
  return { handle: match[1]?.toLowerCase() || "i", id: match[2] };
}

// Grok often cites x.com/i/status/ID. Require the author link and a cited ID
// to agree. These are leads only; neither author nor text is verified here.
function menuLeads(data, handles, resolveIds) {
  const cited = new Map();
  function cite(value) {
    const ref = statusLink(value);
    if (!ref) return;
    if (!cited.has(ref.id)) cited.set(ref.id, new Set());
    if (ref.handle !== "i") cited.get(ref.id).add(ref.handle);
  }
  for (const link of data.citations || []) cite(link);
  const lines = [],
    inline = [];
  for (const item of data.output) {
    if (item.type !== "message") continue;
    for (const part of item.content || []) {
      if (part.type !== "output_text") continue;
      for (const note of part.annotations || [])
        if (note.type === "url_citation") {
          cite(note.url);
          inline.push(note.url);
        }
      lines.push(...part.text.split("\n"));
    }
  }
  lines.push(...inline);
  const posts = new Map();
  for (const line of lines) {
    for (const link of line.match(/https?:\/\/[^\s)\]>]+/gi) || []) {
      const ref = statusLink(link.replace(/[。、.,"”]+$/u, ""));
      if (
        !ref ||
        ref.handle === "i" ||
        (handles.length && !handles.includes(ref.handle))
      )
        continue;
      const authors = cited.get(ref.id);
      if (
        !authors ||
        (authors.size && (!authors.has(ref.handle) || authors.size > 1))
      )
        continue;
      const { handle, id } = ref;
      if (posts.has(id) && posts.get(id)?.handle !== handle)
        posts.set(id, null);
      if (!posts.has(id))
        posts.set(id, {
          handle,
          menuUrl: "https://x.com/" + handle + "/status/" + id,
          text: line
            .replace(/\[\[\d+\]\]\([^)]+\)|https?:\/\/\S+/gi, "")
            .trim()
            .slice(0, 450),
          date: "",
          images: [],
        });
    }
  }
  // Do not attach ambiguous posts to an arbitrary member of a batch.
  // Some responses contain only x.com/i/status/<id> citations. Resolve
  // the author from the original, never from the position in the batch.
  if (resolveIds && !posts.size) {
    return [...cited]
      .filter(([, authors]) => !authors.size)
      .slice(0, 5)
      .map(([id]) => ({
        menuUrl: "https://x.com/i/status/" + id,
        images: [],
        text: "",
        date: "",
      }));
  }
  if (!handles.length) return [...posts.values()].filter(Boolean).slice(0, 3);
  return handles.flatMap((handle) =>
    [...posts.values()].filter((post) => post?.handle === handle).slice(0, 2),
  );
}

export async function searchXMenus(
  { base, key, model, event, handles = [], circle },
  signal,
  resolveIds = false,
) {
  const names = [
    ...new Set(
      handles
        .map((h) => h.trim().replace(/^@/, "").toLowerCase())
        .filter((h) => /^[a-z0-9_]{1,15}$/.test(h) && h !== "i"),
    ),
  ];
  if (!names.length && !circle?.trim()) return [];
  if (names.length > 5) throw Error("Grok X Search: maximum 5 handles");
  const url = modelBase(base);
  url.pathname = url.pathname.replace(/(?:responses\/)?$/, "responses");
  const timeout = AbortSignal.timeout(90000);
  const pending = signal ? AbortSignal.any([signal, timeout]) : timeout;
  pending.throwIfAborted();
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: pending,
    headers: {
      "Content-Type": "application/json",
      ...(key?.trim() ? { Authorization: "Bearer " + key.trim() } : {}),
    },
    body: JSON.stringify({
      model,
      store: false,
      max_turns: 2,
      ...(interactiveGrok(url, model) ? { reasoning: { effort: "low" } } : {}),
      tools: [
        {
          type: "x_search",
          ...(names.length ? { allowed_x_handles: names } : {}),
        },
      ],
      instructions:
        "Use X Search for original Japanese Comic Market menu posts (お品書き, おしながき, 価格表) by the listed authors or the named circle for the requested edition. Exclude reposts, previews, other events and standalone product announcements. Return up to two latest menu posts per author, one per line, in the form https://x.com/AUTHOR/status/ID followed by a short original Japanese excerpt and inline source citation. Use the actual author handle in the URL, never i. Omit authors without matches. No image links, commentary or guesses.",
      input:
        event +
        " " +
        (names.length
          ? names.map((h) => "@" + h).join(" ")
          : "circle: " + circle.trim().slice(0, 120)),
    }),
  });
  if (!response.ok) throw Error("Grok X Search HTTP " + response.status);
  const data = await response.json();
  if (data.error || data.status === "failed" || !Array.isArray(data.output))
    throw Error("Grok X Search unavailable");
  const posts = menuLeads(data, names, resolveIds);
  const searched =
    data.usage?.server_side_tool_usage_details?.x_search_calls > 0 ||
    data.output.some(
      (item) =>
        item.status !== "failed" &&
        (item.type === "x_search_call" ||
          (item.type === "custom_tool_call" && item.name?.startsWith("x_"))),
    );
  if (data.status === "incomplete" && !posts.length)
    throw Error("Grok X 搜索未完成，请缩小范围重试");
  if (!posts.length && !searched) throw Error("Grok X Search unavailable");
  return posts;
}
