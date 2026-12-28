import React, { useState } from "react";
import { menuState, menuTotals } from "./chatMenuGroup.js";
import { tr } from "./i18n.js";

const states = {
  hit: "命中",
  review: "待核实",
  incomplete: "未完成",
  empty: "未找到",
};
const errors = {
  "x-login": "请先在 CMComp 登录 X",
  "x-unavailable": "X 账号或帖子不可用",
  blocked: "X 页面加载失败或暂时受限",
};
export function ChatMenuResults({ group }) {
  const [filter, select] = useState("");
  const totals = menuTotals(group.results);
  const active = totals[filter]
    ? filter
    : Object.keys(states).find((key) => totals[key]);
  if (!active) return null;
  return (
    <section className="ac-menus" aria-label={tr("品书查找结果")}>
      <div className="ac-menu-filters">
        {Object.entries(states).map(
          ([key, label]) =>
            !!totals[key] && (
              <button
                type="button"
                key={key}
                aria-pressed={active === key}
                onClick={() => select(key)}
              >
                {tr(label)} {totals[key]}
              </button>
            ),
        )}
      </div>
      <div className="ac-menu-list">
        {group.results
          .filter((row) => menuState(row) === active)
          .map((row) => (
            <article key={row.id}>
              <strong>{row.name}</strong>{" "}
              <small>
                {[
                  row.day && tr("{day}日目").replace("{day}", row.day),
                  row.hall,
                  row.space,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </small>
              {row.candidates?.map((c, i) => (
                <div key={i} className="ac-menu-links">
                  {row.candidates.length > 1 && (
                    <small>
                      {i + 1} / {row.candidates.length}
                    </small>
                  )}
                  <span>
                    {tr(c.classification === "matches" ? "命中" : "待核实")}
                  </span>
                  {c.sharedAccount && (
                    <strong>{tr("同一账号关联多个摊位")}</strong>
                  )}
                  {c.conflict && (
                    <strong>{tr("日期或摊位冲突，需核实")}</strong>
                  )}
                  <a target="_blank" rel="noreferrer" href={c.url}>
                    {tr("查看原帖")}
                  </a>
                  {c.image && (
                    <a target="_blank" rel="noreferrer" href={c.image}>
                      {row.candidates.length > 1 &&
                        /^https:\/\/pbs\.twimg\.com\/media\//.test(c.image) && (
                          <img
                            src={c.image}
                            width="64"
                            height="80"
                            loading="lazy"
                            style={{
                              objectFit: "contain",
                              verticalAlign: "middle",
                              marginRight: 6,
                            }}
                            alt={row.name + " " + (i + 1)}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.hidden = true;
                            }}
                          />
                        )}
                      {tr("查看配图")}
                    </a>
                  )}
                </div>
              ))}
              {row.error && <small>{row.error}</small>}
              {row.errors?.length > 0 && (
                <small>
                  {[...new Set(row.errors.map((e) => tr(errors[e] || e)))].join(
                    " · ",
                  )}
                </small>
              )}
              {(row.reason || row.accounts?.length > 0 || row.coverage) && (
                <details>
                  <summary>
                    {row.coverage
                      ? tr("{posts} 帖 · 看图 {inspected}/{images}")
                          .replace("{posts}", row.coverage.posts)
                          .replace("{inspected}", row.coverage.inspected)
                          .replace("{images}", row.coverage.images)
                      : tr("查找依据")}
                  </summary>
                  {row.accounts?.map((url) => (
                    <a key={url} target="_blank" rel="noreferrer" href={url}>
                      @{url.split("/").at(-1)}{" "}
                    </a>
                  ))}
                  {row.unread?.map((url) => (
                    <a key={url} target="_blank" rel="noreferrer" href={url}>
                      {tr("未读到原帖")} @{url.split("/").at(-1)}{" "}
                    </a>
                  ))}
                  <p>{row.reason}</p>
                  {row.candidates?.map((c, i) => (
                    <p key={i}>{c.evidence}</p>
                  ))}
                </details>
              )}
            </article>
          ))}
      </div>
    </section>
  );
}
