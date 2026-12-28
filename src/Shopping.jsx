import React, { useState } from "react";
import { Wallet, Pencil, Undo2 } from "lucide-react";
import { yen } from "./client";
import { dailyBudget, settlement } from "./shopping";
import { tr } from "./i18n";
import "./shopping.css";

function PurchaseLimit({ product: p }) {
  if (!p.limit) return null;
  const over = p.total > p.limit;
  return (
    <small className={over ? "danger" : ""}>
      {over ? tr("超过限购数量") : tr("限购")} {p.limit}
    </small>
  );
}

function useDailyBudget(t, day) {
  const key = "cmcomp.budget." + JSON.stringify([t.event, t.id, t.me.id, day]);
  const [budget, set] = useState(() => localStorage[key] || "");
  const [failed, setFailed] = useState(false);
  const input = (
    <label>
      我的当日预算（円）
      <input
        type="text"
        inputMode="numeric"
        placeholder="未设置"
        value={budget}
        onChange={(e) => {
          const v = e.target.value.normalize("NFKC").replace(/,/g, "");
          if (v === "" || (/^\d+$/.test(v) && Number.isSafeInteger(+v))) {
            try {
              if (v) localStorage[key] = v;
              else localStorage.removeItem(key);
              set(v);
              setFailed(false);
            } catch {
              setFailed(true);
            }
          }
        }}
      />
      {failed && (
        <small role="alert">
          {tr("预算未保存，请检查本机存储空间后重试。")}
        </small>
      )}
    </label>
  );
  return { budget, input };
}

export function BudgetSettings({ t, day }) {
  const { input } = useDailyBudget(t, day);
  return (
    <section className="panel agent-box">
      <h3>
        <Wallet />
        {tr("当日预算")} · Day {day}
      </h3>
      {input}
    </section>
  );
}

export function Totals({ t, day, locate, mine }) {
  const { budget, input } = useDailyBudget(t, day);
  const { members, products } = settlement(t, day, mine);
  const me = members.find((m) => m.id === t.me.id);
  const funds = dailyBudget(budget, me);
  return (
    <details className="totals">
      <summary>
        <Wallet size={15} /> 当日预算与结算{" "}
        {funds && (
          <b className={funds.remaining < 0 ? "danger" : ""}>
            {funds.remaining < 0 ? tr("已超出预算") : tr("剩余")}{" "}
            {yen(Math.abs(funds.remaining))}
          </b>
        )}
      </summary>
      {input}
      {funds?.shortfall > 0 && funds.remaining >= 0 && (
        <div className="danger budget-warning" role="status">
          {tr("全部买齐将超出预算")} {yen(funds.shortfall)}
        </div>
      )}
      <small>
        按需求人汇总已购买金额。部分购入数量优先，未填写时采用整摊进度。
      </small>
      {members.map((m) => (
        <div className="balance" key={m.id}>
          <strong>{m.name}</strong>
          <span>
            {tr("已购")} {m.count}
            {tr(" 件 · ")}
            {yen(m.amount)} · {tr("预计")} {yen(m.plan)}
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
              {yen(p.price)} × {p.total}
            </small>
            <PurchaseLimit product={p} />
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
  const note = b.note || "";
  const conflict =
    draft &&
    draft.base !== note &&
    draft.text !== draft.base &&
    draft.text !== note;
  function cancel() {
    fail("");
    change(null);
  }
  async function submit(value) {
    if (saving || value == null) return;
    fail("");
    if (value === note) return change(null);
    lock(true);
    try {
      await save(value);
      undo({ before: note, after: value });
      change(null);
    } catch (e) {
      fail(e.message);
      change({ base: note, text: value });
    } finally {
      lock(false);
    }
  }
  return (
    <div
      className="inline-note"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !draft || saving) return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }}
    >
      {draft == null ? (
        <button
          type="button"
          className="flat"
          disabled={saving}
          onClick={() => change({ base: note, text: note })}
        >
          <Pencil size={14} />
          <span>{b.note || tr("添加采购备注")}</span>
        </button>
      ) : (
        <textarea
          aria-label="采购备注"
          autoFocus
          rows={3}
          value={draft.text}
          disabled={saving}
          onChange={(e) => change({ ...draft, text: e.target.value })}
          onBlur={() => {
            if (saving || conflict) return;
            if (draft.text === draft.base) cancel();
            else submit(draft.text);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (!conflict) e.currentTarget.blur();
            }
          }}
        />
      )}
      {previous?.after === note && draft == null && (
        <button
          type="button"
          disabled={saving}
          onClick={() => submit(previous.before)}
        >
          <Undo2 size={13} />
          撤销
        </button>
      )}
      {conflict && !saving && (
        <span role="alert">
          {tr("采购备注")} · {tr("已更新")} {note}
          <button type="button" onClick={() => submit(draft.text)}>
            {tr("保存")}
          </button>
          <button type="button" onClick={cancel}>
            {tr("取消")}
          </button>
        </span>
      )}
      {error && !conflict && (
        <span role="alert">
          {tr(error)}{" "}
          <button type="button" onClick={() => submit(draft.text)}>
            重试
          </button>
        </span>
      )}
    </div>
  );
}

// Reuse settlement rules for the short checklist shown at the counter.
export function BoothOrder({ booth, rows, hasChecklist = false }) {
  if (!rows?.length) return null;
  const { products } = settlement(
    { booths: [booth], members: [], items: rows },
    booth.day,
  );
  const showProgress = (p) => p.count > 0 || booth.progress === "bought";
  const left = products.reduce((sum, p) => sum + p.total - p.count, 0);
  const remaining = products.reduce(
    (sum, p) => sum + (p.total - p.count) * p.price,
    0,
  );
  const total = products.reduce((sum, p) => sum + p.total * p.price, 0);
  // Keep merged quantities and shared limits when requests overlap.
  const lines = hasChecklist && products.length === rows.length ? [] : products;
  return (
    <section className="booth-order">
      <strong>
        {tr("整摊合计")} · {yen(total)}
      </strong>
      {products.some(showProgress) && (
        <small>
          {left
            ? tr("待购 {n} 件 · {amount}")
                .replace("{n}", left)
                .replace("{amount}", yen(remaining))
            : tr("已买齐")}
        </small>
      )}
      {lines.map((p, index) => (
        <div key={index}>
          <span>
            {p.name} {p.bundle}
            <PurchaseLimit product={p} />
          </span>
          <span>
            {yen(p.price)} × <b>{p.total}</b>
            {showProgress(p) && (
              <small>
                {tr("已购")} {p.count}/{p.total}
                {p.count < p.total && (
                  <strong>
                    {" "}
                    · {tr("待购")} {p.total - p.count}
                  </strong>
                )}
              </small>
            )}
          </span>
        </div>
      ))}
    </section>
  );
}
