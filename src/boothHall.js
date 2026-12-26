import { tr } from "./i18n.js";
import { c109, normalize, resolveSpace } from "./layout.js";

export function boothHall(event, { space, day, hall }) {
  const mapped = c109(event) ? resolveSpace(space, +day)?.hall : undefined;
  const chosen = hall.trim();
  return {
    mapped,
    conflict: !!mapped && !!chosen && normalize(chosen) !== normalize(mapped),
    value: mapped || chosen,
  };
}

export function hallForSave(event, data, ask) {
  const { value, conflict } = boothHall(event, data);
  if (!value) throw Error("请填写必填信息");
  if (!conflict) return value;
  const message = [
    tr("所选展馆与地图不符，请核对展馆或摊位号。"),
    data.hall + " → " + value + " · " + data.space,
    tr("按地图展馆保存？取消可返回修改。"),
  ].join("\n");
  return ask(message) ? value : null;
}
