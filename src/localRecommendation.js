// Only enforce literal facets of explicit library-only recommendations.
// Comparisons, alternatives and loose preferences stay with the ranker.
const normalize = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "");
export function libraryFilter(question) {
  const q = normalize(question);
  if (
    !/(?:只查|只在|仅查|仅在|僅查|僅在)(?:我的?)?(?:个人库|個人庫|本地库|本地庫|本地收藏)/u.test(
      q,
    ) ||
    /或者?|类似|相似|類似|优先|優先|不限|比如|例如|不一定|也可以|别名|別名|\/|、/u.test(
      q,
    )
  )
    return;
  const required = [],
    rejected = [];
  let prefix;
  for (const part of q.split(/[,。;!?]/u)) {
    const name = part.match(
      /^(?:社[团團])?(?:名称|名稱|名字)以(.+?)(?:开头|開頭)$/u,
    );
    if (name) {
      prefix = name[1];
      continue;
    }
    const exclude = part.match(/^(?:不要|排除)(?:《([^》]+)》|([^《》]+))$/u);
    if (exclude) {
      if (!/收藏|已购|已購|已买|已買|天|日目/.test(part))
        rejected.push(exclude[1] || exclude[2]);
      continue;
    }
    if (/不|除外|以外|之外|別|别/.test(part)) continue;
    const title = part.match(/《([^》]+)》(?:的?([^《》]+?))?的?$/u);
    if (title) {
      required.push(title[1]);
      if (title[2] && !/^(?:相关|相關|周边|周邊|作品|同人|新刊)/.test(title[2]))
        required.push(title[2]);
      continue;
    }
    if (
      /^(?:只要|仅限|僅限|限)(?:第|[0-9一二三四五六七八九十两]|已|未|有|带|東|东|西|南|北|收藏)/.test(
        part,
      )
    )
      continue;
    const facet =
      part.match(/^(?:只要|仅限|僅限|限)(.+)$/u) ||
      part.match(
        /^(?:第?[一二12]天)?(?:专门|專門)?(?:做|出|画|畫)(.+?)(?:题材|題材|作品)?的$/u,
      );
    if (facet && !/^(?:同人|相关|相關|周边|周邊|作品|新刊)$/.test(facet[1]))
      required.push(facet[1]);
  }
  if (!prefix && !required.length && !rejected.length) return;
  return (b, genre) => {
    if (prefix && !normalize(b.name).startsWith(prefix)) return false;
    const fields = [
      b.name,
      genre,
      b.description,
      b.circleNote,
      b.note,
      b.author,
      b.opus,
      b.character,
    ]
      .filter(Boolean)
      .map(normalize);
    const contains = (term) => fields.some((field) => field.includes(term));
    return required.every(contains) && !rejected.some(contains);
  };
}
