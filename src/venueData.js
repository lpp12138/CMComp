// A planimetric schematic in approximate metres. Survey sources and limits
// are documented in docs/venue.md. +x points from the East 3 to East 1 hall.
import floorPaths from "./venuePaths.json" with { type: "json" };
import { mapPlans, locate, available, corporatePlans, replaceCompanyTables } from "./layout.js";

// Page 4 of the circle guide faces the other way from the site plan.
const buildings = {
  e123: [218, 269, 278, 1, "东 1·2·3", "#b6e1cb"],
  e7: [24, 385.4, 131.8, 1, "东 7", "#9edfd9"],
  w12: [621.5, 192, 198, 1, "西 1·2", "#ffdf96"],
  s12: [737, 23, 87, 1, "南 1·2", "#d2c6f7"],
  w34: [616, 191, 162.5, 4, "西 3·4", "#ffcd95"],
  s34: [735, 20, 92, 4, "南 3·4", "#b9c4ff"],
};
// The three hand-offs between separately printed wings are traced from
// the C109 orientation map (p.2). None is an at-grade east–west shortcut.
const passages = [
  { floor: 1, key: "eastJoint", base: "M145 374L191 374L191 395L145 395Z" },
  {
    floor: 2,
    key: "eastBridge",
    base: "M477 397L565 448L607 406L618 417L565 474L462 417Z",
  },
  {
    floor: 2,
    key: "southBridge",
    base: "M774 331L821 331L821 183L815 178L831 163L837 171L837 345L827 355L775 355Z",
  },
];
export const basemap = [...passages, ...floorPaths];
const buildingColors = {
  east: "#b6e1cb",
  eastAnnex: "#9edfd9",
  west: "#ffdf96",
  south: "#d2c6f7",
  westRoof: "#ffcd95",
  southRoof: "#b9c4ff",
};
export const miniPlans = basemap
  .filter((p) => p.base && p.key !== "queue")
  .map((p) => ({
    floor: p.floor,
    key: p.key,
    d: p.base,
    color: buildingColors[p.key] || "#c6d6e6",
  }));
export const floors = [1, 2, 3, 4];
export const ground = [0, 0, 870, 560];
export const hallBoxes = Object.fromEntries(
  Object.entries(buildings).map(([group, [x, y, w, floor, name, color]]) => {
    const [, , width, height] = mapPlans[group].bounds;
    return [
      group,
      {
        group,
        name,
        color,
        x,
        y,
        w,
        h: (w * height) / width,
        floor,
        ratio: w / width,
      },
    ];
  }),
);
export function toSite(group, x, y) {
  const [x0, y0, w, h] = mapPlans[group].bounds;
  const box = hallBoxes[group],
    flip = group === "e7";
  return {
    group,
    floor: box.floor,
    x: box.x + (flip ? w - x + x0 : x - x0) * box.ratio,
    y: box.y + (flip ? h - y + y0 : y - y0) * box.ratio,
  };
}
export function contains(box, x, y) {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}
export function intersects(a, b) {
  return (
    a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
  );
}
function tablePoint(cell) {
  const { group, code } = cell,
    plan = mapPlans[group],
    ratio = hallBoxes[group].ratio;
  return {
    ...toSite(group, cell.x, cell.y),
    id: "t:" + code,
    code,
    cell,
    w: (cell.w || plan.size) * ratio,
    h: (cell.h || plan.size) * ratio,
    name: cell.hall + " " + code + (cell.name ? " · " + cell.name : ""),
  };
}
export function boothPoint(b) {
  const c = locate(b);
  return c
    ? {
        ...desks.get(c.code),
        name: b.hall + " " + b.space + " · " + b.name,
        priority: b.priority,
        id: "b:" + b.id,
      }
    : null;
}
export const desks = new Map(
  Object.values(mapPlans).flatMap((p) =>
    p.tables.map((t) => [t.code, tablePoint(t)]),
  ),
);

// Keep panning and tapping local to the affected cartographic tiles.
const bins = new Map(),
  tile = 16;
const bounds = new Map();
const bin = (f, x, y) => f * 1000000 + y * 1000 + x;
for (const t of desks.values()) indexDesk(t);
function indexDesk(t) {
  const x = Math.floor(t.x / tile),
    y = Math.floor(t.y / tile);
  const box = bounds.get(t.floor) || { left: x, right: x, top: y, bottom: y };
  box.left = Math.min(box.left, x);
  box.right = Math.max(box.right, x);
  box.top = Math.min(box.top, y);
  box.bottom = Math.max(box.bottom, y);
  bounds.set(t.floor, box);
  const id = bin(t.floor, x, y);
  if (!bins.has(id)) bins.set(id, []);
  bins.get(id).push(t);
}
// Corporate coordinates arrive after the signed-in reader or cache opens.
// Replace only 4F, including the search, hit-test and route indexes.
let companySignature = "";
// Stable between map updates. Workers need the obstacles, not exhibitor content.
export let companyRouteTables = [];
export function updateCompanyMap(rows) {
  const positioned = rows.filter((r) => r.rect);
  const signature = JSON.stringify(positioned.map(({ hall, space, rect, name }) =>
    [hall, space, rect, name]));
  if (signature === companySignature) return;
  companySignature = signature;
  companyRouteTables = positioned.map(({ hall, space, rect }) => ({ hall, space, rect }));
  for (const plan of Object.values(corporatePlans))
    for (const t of plan.tables) desks.delete(t.code);
  for (const [id, list] of bins) if (list[0].floor === 4) bins.delete(id);
  bounds.delete(4);
  replaceCompanyTables(positioned);
  for (const plan of Object.values(corporatePlans))
    for (const cell of plan.tables) {
      const point = tablePoint(cell);
      desks.set(cell.code, point);
      indexDesk(point);
    }
}
export function visibleTables(floor, rect, day) {
  const output = [];
  const box = bounds.get(floor);
  if (!box) return output;
  for (
    let x = Math.max(box.left, Math.floor((rect.x - 16) / tile));
    x <= Math.min(box.right, Math.ceil((rect.x + rect.w + 16) / tile));
    x++
  )
    for (
      let y = Math.max(box.top, Math.floor((rect.y - 16) / tile));
      y <= Math.min(box.bottom, Math.ceil((rect.y + rect.h + 16) / tile));
      y++
    ) {
      const list = bins.get(bin(floor, x, y));
      if (!list) continue;
      for (const table of list) {
        if (
          intersects(
            {
              x: table.x - table.w / 2,
              y: table.y - table.h / 2,
              w: table.w,
              h: table.h,
            },
            rect,
          ) &&
          available(table.cell, day)
        )
          output.push(table);
      }
    }
  return output;
}
// Positions transcribed against the hall doors and concourse nodes. A node on
// another level is always explicit, including elevator stops. Avoid a rooftop
// shortcut that the official wheelchair map says may be closed during events.
export const stops = {};
function stop(id, name, floor, x, y, kind, group) {
  const p = { id, name, floor, x, y, kind, group };
  stops[id] = p;
}
const hall = (id, name, group, x, y, kind) => {
  const pt = toSite(group, x, y);
  stop(id, name, pt.floor, pt.x, pt.y, kind, group);
};
hall("e3", "东 3 出入口", "e123", 238, 383, "gate");
hall("e2", "东 2 出入口", "e123", 539, 383, "gate");
hall("e1", "东 1 出入口", "e123", 859, 383, "gate");
hall("e7", "东 7 出入口", "e7", 226, 828, "gate");
hall("w1", "西 1 出入口", "w12", 302, 914, "gate");
hall("w2", "西 2 出入口", "w12", 557, 914, "gate");
hall("s1", "南 1 出入口", "s12", 724, 391, "gate");
hall("s2", "南 2 出入口", "s12", 724, 156, "gate");
hall("w3", "西 3 出入口", "w34", 482, 923, "gate");
hall("w4", "西 4 出入口", "w34", 1009, 422, "gate");
hall("s3", "南 3 出入口", "s34", 582, 932, "gate");
hall("s4", "南 4 出入口", "s34", 582, 381, "gate");

stop("link", "东 7·8 连廊", 1, 120, 384, "corridor");
stop("gallery3", "东 3 中廊", 1, 282, 398, "aisle");
stop("gallery2", "东 2 中廊", 1, 369, 398, "aisle");
stop("gallery1", "东 1 中廊", 1, 461, 398, "aisle");
for (const [id, x, f] of [
  ["east3", 235, 1],
  ["east2", 301, 1],
  ["east1", 397, 1],
  ["east3u", 235, 2],
  ["east2u", 301, 2],
  ["east1u", 397, 2],
]) {
  stop(id, "东 " + id[4] + " 电梯", f, x, 389, "lift");
}
stop("eastStairs", "东馆扶梯", 1, 441, 398, "escalator");
stop("eastStairsU", "东馆扶梯", 2, 441, 398, "escalator");
stop("eastHelp", "东馆问讯处", 2, 464, 397, "accessible");
stop("bridge", "东西连接桥", 2, 559, 448, "corridor");
stop("main", "入口大厅", 2, 653, 351, "gate");
stop("mainInfo", "综合问讯处 · 轮椅借用", 2, 670, 353, "accessible");
stop("plaza", "入口广场", 2, 764, 345, "gate");
stop("restaurant", "东馆 Royal Cafeteria", 2, 358, 396, "food");
stop("cafe", "东馆 Royal Cafeteria · 休息", 2, 366, 396, "rest");
stop("wcMain", "入口大厅无障碍卫生间", 2, 641, 328, "accessible");
stop("westLift", "西馆电梯", 1, 684, 315, "lift", "w12");
stop("westLift2", "西馆电梯", 2, 684, 315, "lift");
stop("westLift4", "西馆电梯", 4, 680, 328, "lift");
stop("atrium", "西馆中庭", 1, 714, 296, "aisle", "w12");
stop("westEsc", "西馆扶梯", 1, 702, 315, "escalator", "w12");
stop("westEsc2", "西馆扶梯", 2, 702, 315, "escalator");
stop("westEsc4", "西馆扶梯", 4, 697, 333, "escalator");
stop("westSteps", "西馆中庭楼梯", 1, 727, 288, "stairs", "w12");
stop("westSteps2", "西馆中庭楼梯", 2, 727, 288, "stairs");
stop("westRoof", "西馆屋顶展示场", 4, 789, 298, "aisle");
stop("westRoofCorner", "西馆屋顶通道", 4, 789, 258, "corridor");
stop("wcWest", "西馆中庭无障碍卫生间", 1, 686, 261, "accessible", "w12");
stop("southPass", "南馆连廊", 2, 829, 345, "corridor");
stop("southHall", "南馆问讯处", 2, 815, 177, "accessible");
for (const floor of floors) {
  stop("sl" + floor, "南 1·3 电梯", floor, 820, 121, "lift");
  stop("su" + floor, "南 2·4 电梯", floor, 820, 54, "lift");
}
stop("southEsc1", "南 1 扶梯", 1, 811, 118, "escalator");
stop("southEsc4", "南 3 扶梯", 4, 811, 118, "escalator");
stop("southEsc2", "南馆扶梯", 2, 811, 163, "escalator");
stop("southEsc3", "南馆扶梯", 3, 811, 163, "escalator");
stop("wcSouth", "南馆无障碍卫生间", 2, 791, 157, "accessible");
stop("foodSouth", "南馆餐饮区", 3, 782, 158, "food");
stop("lockerE", "东 1 中廊储物柜", 1, 421, 392, "locker");
stop("lockerW", "西馆中庭储物柜", 1, 703, 264, "locker", "w12");
stop("lockerM", "入口大厅储物柜", 2, 695, 366, "locker");
stop("wcLink", "东 7·8 无障碍卫生间", 1, 140, 372, "accessible");
stop("wcGallery", "东 1·2 无障碍卫生间", 1, 394, 376, "accessible");
stop("toiletSouth4", "南 4 无障碍卫生间", 4, 817, 44, "accessible");
stop("toiletWest4", "西 4 无障碍卫生间", 4, 702, 253, "accessible");
for (const [group, points] of Object.entries({
  e123: [
    [79, 65],
    [415, 65],
    [728, 65],
    [302, 400],
    [618, 400],
    [935, 400],
  ],
  e7: [
    [65, 235],
    [65, 283],
  ],
  w12: [
    [141, 949],
    [141, 1021],
    [725, 949],
    [725, 1021],
    [249, 685],
    [603, 685],
  ],
  s12: [
    [497, 129],
    [497, 360],
  ],
  w34: [
    [464, 39],
    [79, 748],
    [546, 485],
  ],
  s34: [
    [65, 155],
    [65, 468],
    [65, 710],
    [65, 1005],
    [634, 152],
    [634, 708],
  ],
})) {
  points.forEach(([x, y], i) =>
    hall(
      "wc-" + group + i,
      hallBoxes[group].name + " 卫生间 " + (i + 1),
      group,
      x,
      y,
      "wc",
    ),
  );
}
export const eventNodes = [
  {
    id: "q-east",
    name: "东侧一般参加者待机区",
    floor: 1,
    x: 51,
    y: 333,
    kind: "queue",
  },
  {
    id: "q-front",
    name: "伊斯特长廊待机区",
    floor: 1,
    x: 724,
    y: 536,
    kind: "queue",
  },
  {
    id: "helpE",
    name: "东 1 救护室",
    floor: 1,
    x: 420,
    y: 370,
    kind: "firstAid",
    group: "e123",
  },
  {
    id: "helpW",
    name: "西馆问讯处",
    floor: 1,
    x: 700,
    y: 273,
    kind: "firstAid",
    group: "w12",
  },
];
export const links = [];
function path(kind, ...ids) {
  for (let i = 1; i < ids.length; i++) {
    const a = stops[ids[i - 1]],
      b = stops[ids[i]];
    links.push({ id: a.id + "-" + b.id, kind, a, b });
  }
}
path(
  "corridor",
  "e7",
  "link",
  "east3",
  "gallery3",
  "east2",
  "gallery2",
  "east1",
  "lockerE",
  "eastStairs",
  "gallery1",
);
path("aisle", "link", "wcLink");
path("aisle", "gallery3", "e3");
path("aisle", "gallery2", "e2");
path("aisle", "gallery1", "e1");
path("aisle", "east1", "wcGallery");
for (const n of [1, 2, 3]) path("lift", "east" + n, "east" + n + "u");
path("escalator", "eastStairs", "eastStairsU");
path(
  "aisle",
  "east3u",
  "east2u",
  "restaurant",
  "cafe",
  "east1u",
  "eastStairsU",
  "eastHelp",
);
path(
  "corridor",
  "eastHelp",
  "bridge",
  "main",
  "mainInfo",
  "lockerM",
  "plaza",
  "southPass",
  "southHall",
);
path("aisle", "main", "wcMain");
path("aisle", "main", "westLift2", "westEsc2", "westSteps2");
path("lift", "westLift", "westLift2", "westLift4");
path("escalator", "westEsc", "westEsc2", "westEsc4");
path("stairs", "westSteps", "westSteps2");
path(
  "aisle",
  "w3",
  "westLift4",
  "westEsc4",
  "westRoof",
  "westRoofCorner",
  "w4",
  "toiletWest4",
  "wc-w342",
);
path("aisle", "w1", "westLift", "westEsc", "atrium", "westSteps", "w2");
path("aisle", "atrium", "lockerW", "wcWest");
path("aisle", "southHall", "wcSouth");
path("aisle", "s1", "southEsc1", "sl1");
path("aisle", "s2", "su1");
path("aisle", "s3", "southEsc4", "sl4");
path("aisle", "s4", "su4", "toiletSouth4");
path("aisle", "foodSouth", "southEsc3", "sl3");
path("aisle", "southEsc2", "southHall", "sl2");
for (const id of ["sl", "su"])
  path("lift", id + "1", id + "2", id + "3", id + "4");
path("escalator", "southEsc1", "southEsc2", "southEsc3", "southEsc4");
for (const f of [1, 2, 3, 4]) path("corridor", "sl" + f, "su" + f);

// Project corridor bends, so walking lines stay on the measured deck.
const turns = {
  "link-east3": [
    [177, 384],
    [194, 391],
  ],
  "eastHelp-bridge": [[474, 408]],
  "bridge-main": [
    [566, 455],
    [601, 410],
    [609, 374],
  ],
  "main-westLift2": [
    [660, 343],
    [677, 328],
  ],
  "plaza-southPass": [[817, 345]],
  "southPass-southHall": [
    [829, 337],
    [829, 180],
  ],
  "southHall-sl2": [[820, 154]],
  "westEsc4-westRoof": [
    [720, 330],
    [786, 330],
  ],
};
for (const edge of links) {
  const bends = turns[edge.id];
  if (!bends) continue;
  const { a, b } = edge;
  edge.path = [a, ...bends.map(([x, y]) => ({ x, y, floor: a.floor })), b];
  edge.metres = edge.path
    .slice(1)
    .reduce(
      (n, p, i) => n + Math.hypot(p.x - edge.path[i].x, p.y - edge.path[i].y),
      0,
    );
}

export const layersList = [
  [
    "场馆结构",
    {
      outline: "场馆轮廓",
      halls: "展馆名称",
      floors: "楼层",
      zones: "区域边界",
    },
  ],
  [
    "摊位",
    {
      numbers: "摊位号",
      markedNumbers: "仅标记显示摊位号",
      names: "社团名称",
      thumbnails: "摊位缩略图",
      ab: "双摊标识",
      genre: "题材区域",
    },
  ],
  [
    "企业区",
    {
      companies: "企业摊",
      companyNames: "企业名称",
      companyMenus: "企业头图与品书",
    },
  ],
  [
    "个人收藏",
    { colors: "收藏色", star: "星标", note: "个人备注", seen: "已看状态" },
  ],
  [
    "队伍协作",
    {
      team: "队伍摊位",
      progress: "购买进度",
      editor: "修改人",
      qty: "需求数量",
      purchases: "购买内容",
      todo: "仅看待购",
    },
  ],
  [
    "交通",
    {
      aisle: "主通道",
      corridor: "连接廊",
      stairs: "楼梯",
      escalator: "扶梯",
      lift: "电梯",
    },
  ],
  [
    "设施",
    {
      wc: "卫生间",
      accessible: "无障碍设施",
      rest: "休息区",
      food: "餐饮",
      locker: "储物柜",
      firstAid: "救护与问讯",
    },
  ],
  [
    "活动信息",
    { gate: "出入口", queue: "待机区", oneway: "单向通行", closed: "临时封闭" },
  ],
  [
    "路线",
    {
      route: "步行路线",
      stops: "途经摊位",
      next: "下一目的地",
      distances: "分段距离",
    },
  ],
  [
    "辅助",
    { mini: "迷你地图", scale: "比例尺", directions: "方向", legend: "图例" },
  ],
];
export const allKeys = layersList.flatMap(([, group]) => Object.keys(group));
const base = "outline halls floors zones numbers colors",
  browse =
    base +
    " names thumbnails ab companies companyNames companyMenus star progress mini";
export const presets = {
  browse: ["浏览模式", browse],
  shopping: ["采购模式", browse + " qty purchases todo route stops next distances"],
  team: ["队伍模式", browse + " team editor qty purchases route stops next"],
  walk: [
    "找路模式",
    base +
      " gate queue closed oneway aisle corridor stairs escalator lift wc accessible rest food locker firstAid route stops next distances scale directions legend",
  ],
  basic: ["极简模式", "outline halls numbers colors"],
  custom: ["自定义", ""],
};
export function preset(key) {
  const enabled = new Set(presets[key][1].split(" "));
  return Object.fromEntries(allKeys.map((k) => [k, enabled.has(k)]));
}
