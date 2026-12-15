import React, { useState } from "react";
import { Wallet, Pencil, Undo2 } from "lucide-react";
import { yen } from "./client";
import { settlement } from "./shopping";
import { tr } from "./i18n";
export function Totals({ t, day, locate }) {
  const key = "cmcomp.budget." + JSON.stringify([t.event, t.id, t.me.id, day]);
  const [budget, set] = useState(() => localStorage[key] || "");
  const { members, products } = settlement(t, day);
  const me = members.find((m) => m.id === t.me.id);
  return (
    <details className="totals">
      <summary>
        <Wallet size={15} /> 当日预算与结算{" "}
        {budget && me && (
          <b className={budget < me.amount ? "danger" : ""}>
            {tr("剩余 ")}
            {yen(budget - me.amount)}
          </b>
        )}
      </summary>
      <label>
        我的当日预算（円）
        <input
          type="number"
          min="0"
          placeholder="未设置"
          value={budget}
          onChange={(e) => {
            const v = e.target.value;
            if (+v >= 0) {
              set(v);
              localStorage[key] = v;
            }
          }}
        />
      </label>
      <small>
        按需求人汇总已购买金额。部分购入数量优先，未填写时采用整摊进度。
      </small>
      {members.map((m) => (
        <div className="balance" key={m.id}>
          <strong>{m.name}</strong>
          <span>
            {m.count}
            {tr(" 件 · ")}
            {yen(m.amount)} / {yen(m.plan)}
          </span>
        </div>
      ))}
      <h4>商品合计</h4>
      {products.map((p, i) => (
        <button
          type="button"
          className="balance"
          key={i}
          onClick={() => locate(p.booth)}
        >
          <span>
            {p.booth.space} · {p.name} {p.bundle}
            <small>
              {yen(p.price)} × {p.total}{" "}
              {p.limit > 0 && (
                <b className={p.total > p.limit ? "danger" : ""}>
                  {tr("限购 ")}
                  {p.limit}
                </b>
              )}
            </small>
          </span>
          <strong>
            {p.count}/{p.total} · {yen(p.price * p.count)}
          </strong>
        </button>
      ))}
    </details>
  );
}
export function InlineNote({ b, save }) {
  const [draft, change] = useState(null),
    [saving, lock] = useState(false),
    [error, fail] = useState(""),
    [previous, undo] = useState(null);
  async function submit(value) {
    if (saving || value == null) return;
    if (value === (b.note || "")) return change(null);
    lock(true);
    fail("");
    try {
      await save(value);
      undo(b.note || "");
      change(null);
    } catch (e) {
      fail(e.message);
      change(value);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="inline-note">
      {draft == null ? (
        <button
          type="button"
          className="flat"
          onClick={() => change(b.note || "")}
        >
          <Pencil size={14} />
          <span>{b.note || tr("添加采购备注")}</span>
        </button>
      ) : (
        <textarea
          aria-label="采购备注"
          autoFocus
          rows={3}
          value={draft}
          disabled={saving}
          onChange={(e) => change(e.target.value)}
          onBlur={() => submit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              change(null);
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey))
              e.currentTarget.blur();
          }}
        />
      )}
      {previous != null && draft == null && (
        <button
          type="button"
          disabled={saving}
          onClick={() => submit(previous)}
        >
          <Undo2 size={13} />
          撤销
        </button>
      )}
      {error && (
        <span role="alert">
          {tr(error)}{" "}
          <button type="button" onClick={() => submit(draft)}>
            重试
          </button>
        </span>
      )}
    </div>
  );
}

// Reuse settlement rules for the short checklist shown at the counter.
export function BoothOrder({ booth, rows }) {
  if (!rows?.length) return null;
  const { products } = settlement(
    { booths: [booth], members: [], items: rows },
    booth.day,
  );
  const total = products.reduce((sum, p) => sum + p.total * p.price, 0);
  return (
    <section className="booth-order">
      <strong>
        {tr("整摊合计")} · {yen(total)}
      </strong>
      {products.map((p, index) => (
        <div key={index}>
          <span>
            {p.name} {p.bundle}
            {p.limit > 0 && (
              <small className={p.total > p.limit ? "danger" : ""}>
                {tr("限购")} {p.limit}
              </small>
            )}
          </span>
          <span>
            {yen(p.price)} × <b>{p.total}</b>
            {(p.count > 0 || booth.progress === "bought") && (
              <small>
                {tr("已购")} {p.count}/{p.total}
              </small>
            )}
          </span>
        </div>
      ))}
    </section>
  );
}
