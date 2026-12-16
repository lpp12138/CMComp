import { progressLabels } from "./progress.js";

export const labelsByLanguage = {
  zh: progressLabels,
  tw: { pending: "未購買", queued: "在排", bought: "已購買", other: "其他" },
  ja: {
    pending: "未購入",
    queued: "並び中",
    bought: "購入済み",
    other: "その他",
  },
  ko: {
    pending: "미구매",
    queued: "대기 중",
    bought: "구매 완료",
    other: "기타",
  },
  en: {
    pending: "Pending",
    queued: "In line",
    bought: "Purchased",
    other: "Other",
  },
};
// Only tabs with our sheet-level DOCUMENT metadata belong to this workspace.
export const summaryTitle = "CMComp 总表";
export const personalHeaders = [
  "天数",
  "展馆",
  "摊位号",
  "社团 / 企业",
  "品名",
  "单价 ¥",
  "数量",
  "摊位进度",
  "成员 ID",
  "品书原帖",
  "品书图片",
  "社交主页",
  "官网",
  "备注",
  "摊位 ID",
  "物品 ID",
  "来源 ID",
  "进度备注",
  "进度更新时间",
  "限购",
  "套装说明",
  "已购数量",
  "其他社交链接",
  "摊位缩略图",
  "双摊第二张缩略图",
  "进度修改人",
];
export const memberColumns = personalHeaders.length;
export const summaryHeaders = [
  "天数",
  "展馆",
  "摊位号",
  "社团 / 企业",
  "品名",
  "单价 ¥",
  "合计数量",
  "合计 ¥",
  "摊位进度",
  "成员 × 数量",
  "进度备注（分页归属）",
];

const translatedHeaders = {
  tw: [
    "天數|展館|攤位號|社團 / 企業|品名|單價 ¥|數量|攤位進度|成員 ID|品書原文|品書圖片|社群首頁|官網|備註|攤位 ID|商品 ID|來源 ID|進度備註|進度更新時間|限購|套裝說明|已購數量|其他社群連結|攤位縮圖|雙攤第二張縮圖|進度修改人",
    "總數量|合計 ¥|攤位進度|成員 × 數量|進度備註（分頁擁有者）",
  ],
  ja: [
    "日程|ホール|スペース番号|サークル / 企業|品名|単価 ¥|数量|購入状況|メンバー ID|お品書きの投稿|お品書き画像|SNS|公式サイト|メモ|スペース ID|商品 ID|出典 ID|進捗メモ|進捗更新日時|購入制限|セット内容|購入済み数量|その他の SNS|カット|2 枠目のカット|進捗更新者",
    "合計数量|合計 ¥|購入状況|メンバー × 数量|進捗メモ（シート所有者）",
  ],
  ko: [
    "참가일|전시관|부스 번호|서클 / 기업|상품명|단가 ¥|수량|부스 상태|팀원 ID|메뉴판 원문|메뉴판 이미지|SNS 프로필|공식 사이트|메모|부스 ID|상품 ID|출처 ID|진행 메모|상태 변경 시각|구매 제한|세트 구성|구매 수량|기타 SNS 링크|부스 썸네일|두 번째 부스 썸네일|상태 변경자",
    "총수량|합계 ¥|부스 상태|팀원 × 수량|진행 메모(시트 소유자)",
  ],
  en: [
    "Day|Hall|Booth|Circle / company|Item|Unit price ¥|Quantity|Booth status|Member ID|Menu post|Menu image|Social profile|Website|Notes|Booth ID|Item ID|Source ID|Status note|Status updated|Limit|Bundle|Purchased quantity|Other profiles|Booth thumbnail|Second thumbnail|Status updated by",
    "Total quantity|Total ¥|Booth status|Member × quantity|Status note (tab owner)",
  ],
};

export function sheetHeaders(lang) {
  const labels = translatedHeaders[lang];
  if (!labels) return { personalHeaders, summaryHeaders };
  const personal = labels[0].split("|");
  return {
    personalHeaders: personal,
    summaryHeaders: personal.slice(0, 6).concat(labels[1].split("|")),
  };
}

export function headerLanguage(day) {
  return { 天数: "zh", 天數: "tw", 日程: "ja", 참가일: "ko", Day: "en" }[day];
}

const tagKey = (event) => (event === "C109" ? "cmcomp" : "cmcomp:" + event);
const eventSummary = (event) =>
  event === "C109" ? summaryTitle : summaryTitle + " " + event;
export function memberTitle(id, event = "C109") {
  const name = String(id ?? "")
    .normalize("NFKC")
    .trim();
  if (!/^[\p{L}\p{N}_.-]{1,32}$/u.test(name))
    throw Error(
      "请给自己起一个 1–32 字的 ID，可用文字、数字、下划线、点和短横线",
    );
  return (event === "C109" ? "CM·" : "CM·" + event + "·") + name;
}

function tag(sheet, event) {
  const markers = (sheet.developerMetadata || []).filter(
    (m) => m.metadataKey === tagKey(event),
  );
  if (markers.length > 1)
    throw Error(sheet.properties.title + " 有重复的 CMComp 标记，请先核对分页");
  return markers[0]?.metadataValue;
}

export function memberId(sheet, event = "C109") {
  const value = tag(sheet, event);
  if (value?.startsWith("member:")) return value.slice(7);
}

export function validatedSheets(sheets, event = "C109") {
  let summary;
  const members = [];
  const ids = new Set();
  for (const sheet of sheets) {
    const title = sheet.properties.title;
    if (tag(sheet, event) === "summary") {
      if (summary || title !== eventSummary(event))
        throw Error(
          "请保留唯一的「" + summaryTitle + "」分页，检查是否有副本或改名",
        );
      summary = sheet;
    } else if (memberId(sheet, event) !== undefined) {
      const id = memberId(sheet, event);
      if (title !== memberTitle(id, event) || ids.has(id.toLowerCase()))
        throw Error("成员 " + id + " 的分页已改名或重复，请核对后重试");
      ids.add(id.toLowerCase());
      members.push(sheet);
    }
  }
  return { summary, members };
}

// Standalone function also embedded verbatim into the optional bound script.
// Each member tab supplies its own ID even if a hand-entered row omits col I.
// Keep array construction independent of the spreadsheet's decimal separator.
export function summaryFormula(members, separator = ",", language = "zh") {
  const labels = {
    zh: ["未购买", "在排", "已购买", "其他", "完售："],
    tw: ["未購買", "在排", "已購買", "其他", "完售："],
    ja: ["未購入", "並び中", "購入済み", "その他", "完売："],
    ko: ["미구매", "대기 중", "구매 완료", "기타", "품절: "],
    en: ["Pending", "In line", "Purchased", "Other", "Sold out: "],
  };
  const [pending, queued, bought, other, sold] = labels[language] || labels.zh;
  const aliases = Object.values(labels).flatMap((words) =>
    words
      .slice(0, 4)
      .flatMap((word, i) =>
        word === labels.zh[i]
          ? []
          : ['"' + word + '"', '"' + labels.zh[i] + '"'],
      ),
  );
  const sources = members.map(({ title, id, oldGrid, noTime, noBundle }) => {
    const ref = "'" + title.replaceAll("'", "''") + "'!";
    // Other members may not have reconnected to expand their old A:Q grid.
    const notes = oldGrid
      ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
      : ref + "R2:R";
    const time =
      noTime || oldGrid
        ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
        : ref + "S2:S";
    const bundle =
      noBundle || noTime || oldGrid
        ? "ARRAYFORMULA(IF(" + ref + 'A2:A<>"","",""))'
        : ref + "U2:U";
    return `HSTACK(${ref}A2:H,ARRAYFORMULA(IF(${ref}A2:A<>"","${id}","")),${ref}O2:O,${notes},${time},${bundle})`;
  });
  if (!sources.length) return '=""';
  const source =
    sources.length === 1 ? sources[0] : "VSTACK(" + sources.join(",") + ")";
  // Exact keys distinguish different items even when the names differ only
  // in case, and treat * and ? literally. A blank item denotes a booth only.
  const formula = `=IFNA(LET(
    incoming,${source},
    listed,FILTER(incoming,INDEX(incoming,0,1)<>""),
    colText,LAMBDA(pos,ARRAYFORMULA(TRIM(INDEX(listed,0,pos)&""))),
    hasItem,ARRAYFORMULA(LEN(colText(5))>0),
    entries,FILTER(listed,hasItem),
    compact,LAMBDA(col,ARRAYFORMULA(REGEXREPLACE(SUBSTITUTE(col,"東","东"),"[ 「」『』‐ー–—−·・-]",""))),
    boothKeys,ARRAYFORMULA(colText(1)&CHAR(29)&compact(colText(2))&CHAR(29)&compact(colText(3))),
    itemKeys,FILTER(boothKeys,hasItem),
    phases,MAP(colText(8),LAMBDA(phase,SWITCH(phase,${aliases.join(",")},phase))),
    current,ARRAYFORMULA(REGEXMATCH(phases,"^(未购买|在排|已购买|其他)$")),
    missing,ARRAYFORMULA(REGEXMATCH(phases,"^(缺货|完售|soldout)$")),
    purchased,ARRAYFORMULA(REGEXMATCH(phases,"^(已购|bought)$")),
    claimed,ARRAYFORMULA(REGEXMATCH(phases,"^(已认领|claimed)$")),
    sameBooth,LAMBDA(booth,ARRAYFORMULA(EXACT(boothKeys,booth))),
    lastEdit,LAMBDA(matching,IFNA(INDEX(SORT(FILTER(HSTACK(SEQUENCE(ROWS(listed)),colText(12),ARRAYFORMULA(phases<>"未购买"),colText(9)),matching,current),2,FALSE,3,FALSE,4,FALSE),1,1),0)),
    statuses,MAP(itemKeys,LAMBDA(booth,LET(
      matching,sameBooth(booth),
      position,lastEdit(matching),
      latest,IF(position>0,INDEX(phases,position),""),
      IF(latest<>"",SWITCH(latest,"未购买","${pending}","在排","${queued}","已购买","${bought}","${other}"),IFS(
        OR(FILTER(missing,matching,hasItem)),"${other}",
        AND(FILTER(purchased,matching,hasItem)),"${bought}",
        OR(FILTER(claimed,matching,hasItem)),"${queued}",
        TRUE,"${pending}"))
    ))),
    progressNotes,MAP(itemKeys,LAMBDA(booth,LET(
      matching,sameBooth(booth),
      position,lastEdit(matching),
      explicitNote,IF(position>0,INDEX(colText(11),position),""),
      IF(OR(explicitNote<>"",OR(FILTER(current,matching))),explicitNote,
        IFNA("${sold}"&TEXTJOIN("、",TRUE,FILTER(colText(5),matching,missing,hasItem)),""))
    ))),
    editors,MAP(itemKeys,LAMBDA(booth,LET(pos,lastEdit(sameBooth(booth)),IF(pos>0,INDEX(colText(9),pos),"")))),
    cleaned,LAMBDA(pos,ARRAYFORMULA(REGEXREPLACE(INDEX(entries,0,pos)&"","^\\s+|\\s+$",""))),
    prices,ARRAYFORMULA(IF(cleaned(6)="",0,IFERROR(VALUE(cleaned(6)),0))),
    amounts,ARRAYFORMULA(IF(cleaned(7)="",1,IFERROR(VALUE(cleaned(7)),0))),
    people,INDEX(entries,0,9),
    fields,HSTACK(cleaned(1),cleaned(2),cleaned(3),cleaned(5),prices,statuses,cleaned(13)),
    distinctRows,UNIQUE(fields),
    allKeys,BYROW(fields,LAMBDA(oneRow,TEXTJOIN(CHAR(29),FALSE,oneRow))),
    uniqueKeys,BYROW(distinctRows,LAMBDA(oneRow,TEXTJOIN(CHAR(29),FALSE,oneRow))),
    sameGroup,LAMBDA(keyText,ARRAYFORMULA(EXACT(allKeys,keyText))),
    names,MAP(uniqueKeys,LAMBDA(keyText,TEXTJOIN("、",TRUE,UNIQUE(FILTER(cleaned(4),sameGroup(keyText)))))),
    counts,MAP(uniqueKeys,LAMBDA(keyText,SUM(FILTER(amounts,sameGroup(keyText))))),
    allocation,MAP(uniqueKeys,LAMBDA(keyText,LET(
      owners,FILTER(people,sameGroup(keyText)),
      units,FILTER(amounts,sameGroup(keyText)),
      TEXTJOIN("、",TRUE,MAP(UNIQUE(owners),LAMBDA(person,person&" × "&SUM(FILTER(units,owners=person)))))
    ))),
    comments,MAP(uniqueKeys,LAMBDA(keyText,IFNA(TEXTJOIN("、",TRUE,UNIQUE(
      FILTER(ARRAYFORMULA(editors&"："&progressNotes),sameGroup(keyText),progressNotes<>""))),""))),
    unitPrices,INDEX(distinctRows,0,5),
    bundles,INDEX(distinctRows,0,7),
    productNames,ARRAYFORMULA(INDEX(distinctRows,0,4)&IF(bundles="","","【"&bundles&"】")),
    SORT(HSTACK(INDEX(distinctRows,0,1),INDEX(distinctRows,0,2),INDEX(distinctRows,0,3),names,
      productNames,unitPrices,counts,ARRAYFORMULA(unitPrices*counts),
      INDEX(distinctRows,0,6),allocation,comments),1,TRUE,2,TRUE,3,TRUE,5,TRUE)
  ),"")`.replace(/\n\s*/g, "");
  return separator === ";" ? formula.replaceAll(",", ";") : formula;
}

function localeSeparator(locale) {
  return new Intl.NumberFormat(locale.replaceAll("_", "-"))
    .format(1.1)
    .includes(",")
    ? ";"
    : ",";
}

export function initRequests(
  sheets,
  id,
  locale = "en_US",
  capacity = 1000,
  event = "C109",
  language = "zh",
) {
  const { summaryHeaders, personalHeaders } = sheetHeaders(language);
  const title = memberTitle(id, event);
  const name = title.split("·").at(-1);
  const { summary, members } = validatedSheets(sheets, event);
  const owner = members.find((s) => memberId(s, event) === name);
  const requests = [];
  const used = new Set(sheets.map((s) => s.properties.sheetId));
  let nextId = 1;

  function prepare(existing, title, metadataValue, headers, size, widths) {
    let sheetId = existing?.properties.sheetId;
    if (!existing) {
      if (
        sheets.some(
          (s) => s.properties.title.toLowerCase() === title.toLowerCase(),
        )
      )
        throw Error(
          "「" +
            title +
            "」已被占用。请换一个 ID 或先核对原分页，现有内容未修改",
        );
      while (used.has(nextId)) nextId++;
      sheetId = nextId++;
      requests.push({
        addSheet: {
          properties: {
            title,
            sheetId,
            gridProperties: {
              rowCount: size,
              columnCount: headers.length,
              frozenRowCount: 1,
            },
            ...(metadataValue === "summary" ? { index: 0 } : {}),
          },
        },
      });
      requests.push({
        createDeveloperMetadata: {
          developerMetadata: {
            metadataKey: tagKey(event),
            metadataValue,
            visibility: "DOCUMENT",
            location: { sheetId },
          },
        },
      });
      widths.forEach(([startIndex, endIndex, pixelSize]) =>
        requests.push({
          updateDimensionProperties: {
            range: { sheetId, dimension: "COLUMNS", startIndex, endIndex },
            properties: { pixelSize },
            fields: "pixelSize",
          },
        }),
      );
    } else {
      const grid = existing.properties.gridProperties || {};
      for (const [dimension, required, actual] of [
        ["ROWS", size, grid.rowCount],
        ["COLUMNS", headers.length, grid.columnCount],
      ]) {
        if (required > actual)
          requests.push({
            appendDimension: { sheetId, dimension, length: required - actual },
          });
      }
    }
    const format = {
      backgroundColorStyle: {
        rgbColor:
          metadataValue === "summary"
            ? { red: 0.13, green: 0.23, blue: 0.35 }
            : { red: 0.28, green: 0.28, blue: 0.74 },
      },
      textFormat: {
        bold: true,
        foregroundColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } },
      },
      horizontalAlignment: "CENTER",
    };
    requests.push({
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows: [
          {
            values: headers.map((stringValue) => ({
              userEnteredValue: { stringValue },
              userEnteredFormat: format,
            })),
          },
        ],
        fields: "userEnteredValue,userEnteredFormat",
      },
    });
    return sheetId;
  }
  const sources = members.map((s) => ({
    title: s.properties.title,
    id: memberId(s, event),
    noBundle: s !== owner && s.properties.gridProperties?.columnCount < 21,
    noTime: s !== owner && s.properties.gridProperties?.columnCount < 19,
    oldGrid: s !== owner && s.properties.gridProperties?.columnCount < 18,
  }));
  if (!owner) sources.push({ title, id: name });
  const rows = Math.max(2, Math.ceil(capacity));
  const summaryRows = members.reduce(
    (n, m) =>
      n +
      (m === owner ? 0 : (m.properties.gridProperties?.rowCount || 1000) - 1),
    Math.max(rows, owner?.properties.gridProperties?.rowCount || 0),
  );
  const summaryId = prepare(
    summary,
    eventSummary(event),
    "summary",
    summaryHeaders,
    summaryRows,
    [
      [3, 5, 210],
      [6, 8, 105],
      [9, 11, 290],
    ],
  );
  const memberSheetId = prepare(
    owner,
    title,
    "member:" + name,
    personalHeaders,
    rows,
    [
      [3, 5, 210],
      [9, 14, 155],
      [17, 19, 210],
      [25, 26, 170],
    ],
  );
  requests.push({
    setDataValidation: {
      range: {
        sheetId: memberSheetId,
        startRowIndex: 1,
        startColumnIndex: 7,
        endColumnIndex: 8,
      },
      rule: {
        condition: {
          type: "ONE_OF_LIST",
          values: Object.values(
            labelsByLanguage[language] || progressLabels,
          ).map((userEnteredValue) => ({ userEnteredValue })),
        },
        strict: false,
        showCustomUi: true,
      },
    },
  });
  requests.push({
    updateCells: {
      start: { sheetId: summaryId, rowIndex: 1, columnIndex: 0 },
      rows: [
        {
          values: [
            {
              userEnteredValue: {
                formulaValue: summaryFormula(
                  sources,
                  localeSeparator(locale),
                  language,
                ),
              },
            },
          ],
        },
      ],
      fields: "userEnteredValue",
    },
  });
  return requests;
}

// Optional bound Apps Script. The summary itself uses a native spill formula
// and stays live even when the owner has not installed a menu.
export const macroScript = `/** @OnlyCurrentDoc */
function onOpen() {
  SpreadsheetApp.getUi().createMenu("CMComp")
    .addItem("刷新总表", "CMCompRefresh").addToUi();
}

function CMCompRefresh() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const formula = ${summaryFormula.toString()};
  const language = ${headerLanguage.toString()};
  const separator = ${localeSeparator.toString()};
  const groups = new Map()
  for (const page of book.getSheets()) {
    for(const mark of page.getDeveloperMetadata()){
      const tag=mark.getKey()
      if(!/^cmcomp(:C[0-9]+)?$/.test(tag)) continue;
      const event=tag.split(":")[1]
      if(!groups.has(tag))groups.set(tag,{members:[]})
      const group=groups.get(tag)
      const value=mark.getValue()
      if (value==="summary") {
        if(group.summary||page.getName()!=="${summaryTitle}"+(event?" "+event:"")) throw Error("总表重复或改名");
        group.summary=page;
      }else if(value&&value.startsWith("member:")){
        const id=value.slice(7)
        if(page.getName()!=="CM·"+(event?event+"·":"")+id||/["',;]/.test(id)) throw Error("个人分页已改名或 ID 无效");
        group.members.push({title:page.getName(),id:id,oldGrid:page.getMaxColumns()<18,noTime:page.getMaxColumns()<19,noBundle:page.getMaxColumns()<21})
      }
    }
  }
  if(!groups.size) throw Error("请先在 CMComp 初始化表格");
  for(const group of groups.values()){
    const {summary,members}=group
    if(!summary||!members.length)continue
    const size = members.reduce((n,m) => n + book.getSheetByName(m.title).getMaxRows() - 1, 1);
    const rows = summary.getMaxRows();
    if (rows < size) summary.insertRowsAfter(rows, size - rows);
    const lang = language(summary.getRange("A1").getValue());
    summary.getRange("A2").setFormula(formula(members, separator(book.getSpreadsheetLocale()), lang));
  }
  SpreadsheetApp.flush();
}`;
