import { CircleTimeoutSettings } from "./CircleTimeoutSettings.jsx";
import React from "react";
import { Users, CalendarDays } from "lucide-react";
import { tr } from "./i18n.js";
import { dayNumbers } from "./events.js";
import { MapSettings } from "./MapSettings.jsx";
import { BudgetSettings } from "./Shopping.jsx";
import { PersonalSyncSettings } from "./TeamRecovery.jsx";

export function TripSettings({ t, local, day, selectDay, onMap, layers }) {
  return (
    <>
      <section className="panel agent-box">
        <h3>
          <CalendarDays />
          {tr("地图与预算")}
        </h3>
        <label>
          {t.event} · {local ? tr("个人版") : t.name} · {t.me.name}
          <select
            className="model-choice"
            aria-label={tr("活动日期")}
            value={day}
            onChange={(e) => selectDay(Number(e.target.value))}
          >
            {dayNumbers(t.event).map((n) => (
              <option key={n} value={n}>
                Day {n}
              </option>
            ))}
          </select>
        </label>
        <small>
          {tr("修改会立即保存到本机。")}{" "}
          {tr("预算和路线按天保存，地图图层适用于所有日期。")}
        </small>
      </section>
      <BudgetSettings
        key={JSON.stringify([t.event, t.id, t.me.id, day])}
        t={t}
        day={day}
      />
      <MapSettings layers={layers} t={t} day={day} local={local} onMap={onMap} />
    </>
  );
}

export function AccountSettings({
  linkTitle,
  onCircle,
  onTeam,
  onSheet,
  backend,
  privateList,
}) {
  return (
    <section className="panel agent-box">
      <h3>
        <Users />
        {tr("账号与队伍")}
      </h3>
      <div className="agent-buttons">
        <button type="button" onClick={onCircle}>
          Circle.ms
        </button>
        <button type="button" onClick={onTeam}>
          {tr("我的队伍")}
        </button>
        {onSheet && (
          <button type="button" onClick={onSheet}>
            {tr(backend)}
          </button>
        )}
      </div>
      {linkTitle && <small>{linkTitle}</small>}
      <CircleTimeoutSettings />
      {privateList && <PersonalSyncSettings privateList={privateList} />}
    </section>
  );
}
