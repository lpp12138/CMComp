import { webSources } from "./circleEvidence.js";
import { resolveSpace } from "./layout.js";

const numerals = [
  ["1", "一", "初", "首", "one", "first", "1st", "첫", "첫째", "한"],
  ["2", "二", "两", "兩", "two", "second", "2nd", "둘째", "두"],
  ["3", "三", "three", "third", "3rd", "셋째", "세"],
  ["4", "四", "four", "네"],
  ["5", "五", "five", "다섯"],
  ["6", "六", "six", "여섯"],
  ["7", "七", "seven", "일곱"],
  ["8", "八", "eight", "여덟"],
  ["9", "九", "nine", "아홉"],
  ["10", "十", "ten", "열"],
];
const number = (word) =>
  1 + numerals.findIndex((forms) => forms.includes(word.toLowerCase()));

// Share day recognition between the request and the final answer. Ignore
// "Sunday 2pm", booth D02a and identifiers such as "Day1Studio".
function dates(text) {
  return [
    ...text.matchAll(
      /(?<![a-z0-9])(?:day\s*#?\s*([123]|one|two|three)|d([123])|(first|second|third|1st|2nd|3rd)\s+day)(?![a-z0-9])|第\s*([一二三123])\s*[天日]|(?<!\d)([一二三123])\s*日目|([初首])日|(?<!\d)([123])\s*일\s*차|(첫째?|둘째|셋째)\s*날/gi,
    ),
  ].map((m) => ({
    day: number(m.slice(1).find(Boolean)),
    before: text.slice(0, m.index).trimEnd(),
    after: text.slice(m.index + m[0].length).trimStart(),
  }));
}

function requestedDay(text) {
  const mentions = dates(text);
  const excluded = new Set();
  const included = new Set();
  for (const { day, before, after } of mentions) {
    if (
      /(?:优先|優先|最好|尽量|盡量|不只看|不要只看|不要排除|\b(?:not only|prefer(?:ably)?)(?: the)?)$/i.test(
        before,
      ) ||
      /^(?:优先|優先|到|至|から|(?:은|는)?\s*우선|(?:preferred|preferably)\b)/i.test(
        after,
      ) ||
      /^(?:[-~〜–—、与和及或/]|or\b|and\b|to\b|through\b|,|&|と|또는)\s*(?:第\s*)?[一二三123](?!\d|\s*(?:个|個|家|本|部|位|件|サークル|곳|개|circles?\b))/i.test(
        after,
      )
    )
      return;
    if (
      /(?:排除|不要|除了?|不看|不想看|非|避开|避開|不含|除外|\b(?:except(?: for)?|not|avoid|skip|excluding|exclude|other than)(?: the)?)$/i.test(
        before,
      ) ||
      /^(?:以外|除外|之外|除く|を除|除去|(?:은|는|을|를)?\s*(?:제외|빼고)|excluded\b)/i.test(
        after,
      )
    )
      excluded.add(day);
    else included.add(day);
  }
  // An excluded list can share one verb ("exclude Day 1 and Day 2").
  if (
    excluded.size &&
    mentions.some(({ after }) =>
      /^(?:[-~〜–—、与和及或/比,]|or\b|and\b|to\b|through\b|versus\b|vs\b|&|と|또는)\s*(?:第|day|d\d|[一二三123]\s*(?:日目|일)|初日|首日|first|second|third)/i.test(
        after,
      ),
    )
  )
    return;
  const [day] = included;
  if (included.size === 1 && !excluded.has(day)) return day;
}

const cjkCount = String.raw`([1-9]\d*|[一二两兩三四五六七八九]?十[一二三四五六七八九]?|[一二两兩三四五六七八九])`;
const englishCount = String.raw`([1-9]\d*|one|two|three|four|five|six|seven|eight|nine|ten)`;
const koreanCount = String.raw`([1-9]\d*|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)`;
const requestVerb = /(?:推荐|推薦|找|只要|最多|列出|给我|給我|挑选|挑選|挑|选出|選出|前)/;
const englishVerb = /\b(?:recommend|show(?: me)?|find(?: me)?|give me|list|pick|only|top|up to|at most|no more than)/;
const trailingVerb = new RegExp(`(?:${requestVerb.source}|${englishVerb.source})$`, "i");
const resultCounts = [
  new RegExp(String.raw`(?<![\d一二两兩三四五六七八九十百])${cjkCount}\s*(?:[个個家]?\s*社[团團]|サークル|件|組)`),
  new RegExp(String.raw`\b${englishCount}\s+(?:circles?|booths?|recommendations?|results?)\b`, "i"),
  new RegExp(String.raw`서클\s*${koreanCount}\s*(?:곳|개|팀)`),
  new RegExp(String.raw`(?<![\d가-힣])${koreanCount}\s*(?:곳|팀|서클)`),
];
const genericCounts = [
  new RegExp(String.raw`${requestVerb.source}\s*${cjkCount}\s*(?:个|個|家|本|部|位|条|條)`),
  new RegExp(String.raw`(?<![\d가-힣])${koreanCount}\s*개`),
  new RegExp(String.raw`${englishVerb.source}\s+${englishCount}\b`, "i"),
];

function requestedCount(text) {
  // A quantity attached to a result outranks an earlier subject quantity.
  // Reject ambiguous results before considering any generic fallback.
  const firstMatch = (forms) => forms
    .map((form) => form.exec(text))
    .filter(Boolean)
    .sort((a, b) => a.index - b.index)[0];
  const count = firstMatch(resultCounts) || firstMatch(genericCounts);
  if (!count) return;
  const before = text.slice(0, count.index).trimEnd().replace(trailingVerb, "").trimEnd();
  const after = text.slice(count.index + count[0].length).trimStart();
  if (
    /(?:至少|不要|不只|不限|最少|超过|超過|[或到至]|\b(?:day|hall|at least|more than|not(?: only)?|or|to|through)|[\d一二两兩三四五六七八九十]\s*[-~〜–—])$/i.test(before) ||
    /^(?:角色|游戏|遊戲|题材|題材|以上|이상|(?:or|to|through)\b|[-~〜–—]\s*\d|(?:characters?|games?|themes?|days?|hours?|colors?)\b)/i.test(after)
  )
    return;
  const word = count[1];
  if (/^\d+$/.test(word)) return Number.isSafeInteger(+word) ? +word : undefined;
  if (!word.includes("十")) return number(word);
  const [tens, ones] = word.split("十");
  return (number(tens) || 1) * 10 + number(ones);
}

// Only unambiguous positive restrictions are suitable as directory filters.
// Leave comparisons, excluded days and ranges to the model.
export function discoveryLimits(question) {
  const q = question.normalize("NFKC");
  const requested = requestedCount(q);
  const day = requestedDay(q);
  if (requested > 6) return { day, limit: 6, requested };
  return { day, limit: requested || 6 };
}

// Only public profile fields for this exact catalog result. Never use local
// notes, purchase history or another circle at the same table for discovery.
export async function discoveryProfile(row, request, signal) {
  const desk = resolveSpace(row.space, row.day);
  if (!desk || !/^\d+$/.test(row.webId)) return {};
  const result = await request(
    "webcatalog",
    {
      action: "mapCuts",
      day: row.day,
      block: desk.code.slice(0, -2),
      spaces: [desk.code],
      profileId: String(row.webId),
    },
    signal,
  );
  if (result.status !== "ready")
    throw Error(result.message || result.status || "未能读取社团资料");
  const detail = result.rows?.find((b) => {
    const point = resolveSpace(b.space || "", b.day);
    return (
      String(b.webId) === String(row.webId) &&
      b.day === row.day &&
      point?.code === desk.code &&
      (!desk.side || desk.side === point.side)
    );
  });
  if (!detail) return {};
  return Object.fromEntries(
    Object.entries({
      author: detail.author?.slice(0, 100),
      genre: detail.genre?.slice(0, 100),
      description: detail.description?.slice(0, 600),
      socialUrls: detail.socialUrls
        ?.filter((url) => /^https?:$/.test(URL.parse(url)?.protocol))
        .slice(0, 8),
      menuUrl: detail.menuUrl,
    }).filter(([, v]) => v),
  );
}

// Count only the outer list. Indented sources belong to their parent result.
function recommendationStarts(lines) {
  const starts = new Set();
  let depth = Infinity;
  lines.forEach((line, index) => {
    const marker = /^(\s*)(?:\d+[.、)]|[-*+•]\s+)\s*\S/.exec(
      line.normalize("NFKC"),
    );
    if (!marker) return;
    const indent = marker[1].replace(/\t/g, "    ").length;
    if (indent < depth) {
      starts.clear();
      depth = indent;
    }
    if (indent === depth) starts.add(index);
  });
  return starts;
}

// Check the model's prose too. Filtering cards alone would still show
// additional recommendations and unrelated dates in the accompanying text.
export function reviewDiscovery(answer, { day, limit }, rows) {
  const text = answer.normalize("NFKC");
  const issues = [];
  if (day) {
    for (const date of dates(text)) {
      if (date.day !== day) {
        issues.push("只保留第" + day + "天的结果，删掉其他日期的说明及摊位。");
        break;
      }
    }
  }
  const lines = text.split("\n");
  const items = recommendationStarts(lines);
  if (
    items.size > limit ||
    (items.size >= limit && /备选|備選|另推荐|另推|alternatives?/i.test(text))
  )
    issues.push("最多列出" + limit + "个结果，不附备选。");
  for (const r of rows) {
    if (!r.space || !r.name) continue;
    const desks = rows.filter((x) => x.name === r.name);
    if (desks.length !== 1) continue;
    const code = r.space.normalize("NFKC");
    for (const line of lines) {
      if (!line.includes(r.name.normalize("NFKC")) || line.includes(code))
        continue;
      if (
        rows.some((other) => other.name !== r.name && line.includes(other.name))
      )
        continue;
      if (
        /(?:東|东|南|西|ホール|摊位|ブロック)[^。\n]{0,18}?[A-Za-zぁ-んァ-ヶ][-ー]?\d{2}[ab]/.test(
          line,
        )
      ) {
        issues.push(
          "按目录保留 " +
            r.name +
            " 的原始摊位号 " +
            code +
            "，不要转换片假名或大小写。",
        );
        break;
      }
    }
  }
  return issues.slice(0, 5);
}

// Keep the model's order. Do not append a second list after a user-specified cap.
export function capRecommendations(answer, limit) {
  if (!Number.isInteger(limit) || limit < 1) return answer;
  let seen = 0;
  const output = [];
  const lines = answer.split("\n");
  const starts = recommendationStarts(lines);
  for (const [index, line] of lines.entries()) {
    if (starts.has(index) && ++seen > limit) break;
    if (
      seen >= limit &&
      /(?:^|[；。;])\s*(?:另有|另推|另备选|备选[：:]|另推荐|其他可关注|alternatives?:)/i.test(
        line,
      )
    ) {
      output.push(
        line
          .split(
            /(?:另有|另推|另备选|备选[：:]|另推荐|其他可关注|alternatives?:)/i,
          )[0]
          .replace(/[；;]\s*$/, "。"),
      );
      break;
    }
    output.push(line);
  }
  return output.join("\n").trim() || answer;
}

// Keep the original fields separate. A title and snippet cannot jointly
// supply a verbatim quote. A clipped quote must not hide a cancellation.
const releaseText = (s) => (s || "").normalize("NFKC").trim();
const releaseName = (s) => releaseText(s).toLowerCase();
const uncertainRelease =
  /予定|未定|かも|できれば|ません|ではない|じゃない|延期|中止|取りやめ|見送り|落とし|未确认|未確認|不发售|未发售|预计|預計|赶稿|作業中|取消|[?？]/;

function namesCircle(text, name) {
  const value = releaseName(text);
  for (let i = value.indexOf(name); i >= 0; i = value.indexOf(name, i + 1)) {
    if (/^[a-z0-9]/.test(name) && /[a-z0-9]/.test(value[i - 1] || "")) continue;
    if (/[a-z0-9]$/.test(name) && /[a-z0-9]/.test(value[i + name.length] || ""))
      continue;
    return true;
  }
  return false;
}

export function releaseSupported(answer, evidence, event, proofs = new Map()) {
  if (!Array.isArray(evidence)) return false;
  const lines = answer.split("\n").filter((line) => line.trim());
  if (!lines.length) return false;
  for (const line of lines) {
    const item = line.match(
      /^\s*\d+[.、)]\s*(?:\*\*([^*]+)\*\*|([^【]+?)(?=\s*【))/u,
    );
    const name = releaseName(item?.[1] || item?.[2]);
    const quotes = [...line.matchAll(/【([^】]{6,150})】/gu)];
    if (!name || quotes.length !== 1) return false;
    const quote = releaseText(quotes[0][1]).replace(/\s+/g, "");
    if (
      !/頒布します|頒布いたします|頒布開始|発行します|販売します|持っていきます|新刊出ます|新刊あります|お品書き|おしながき|新刊.{0,28}(?:円|¥)|发售|販售|首发|首發|现场销售/.test(
        quote,
      )
    )
      return false;
    const urls = [...line.matchAll(/https?:\/\/[^\s)】>]+/gu)].map(
      ([url]) => URL.parse(url)?.href,
    );
    const matches = evidence.filter((record) => {
      const profile = !!record.id;
      const fields = profile
        ? [record.description]
        : [record.title, record.snippet];
      if (
        !fields.some((field) =>
          releaseText(field).replace(/\s+/g, "").includes(quote),
        )
      )
        return false;
      if (
        fields.some((field) =>
          uncertainRelease.test(releaseText(field).replace(/\s+/g, "")),
        )
      )
        return false;
      const [source] = webSources(
        [profile ? { title: record.description, url: record.url } : record],
        event,
      );
      if (urls.some((url) => !url || url !== source.url)) return false;
      if (
        event &&
        (source.editions.size > 1 ||
          (source.editions.size && !source.editions.has(event)))
      )
        return false;
      if (profile) return name === releaseName(record.name);
      if (!source.url || (event && !source.editions.has(event))) return false;
      return (
        namesCircle(record.title, name) ||
        releaseText(record.snippet)
          .split(/[。!！\n]/u)
          .some(
            (part) =>
              namesCircle(part, name) &&
              part.replace(/\s+/g, "").includes(quote),
          )
      );
    });
    if (!matches.length) return false;
    const ids = new Set(matches.map((m) => m.id).filter(Boolean));
    if (ids.size > 1) return false;
    proofs.set(name, { id: [...ids][0], url: matches.find((m) => !m.id)?.url });
  }
  return true;
}
