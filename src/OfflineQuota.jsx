import React, { useEffect, useMemo, useState } from "react";
import { locale, tr } from "./i18n.js";

function display(bytes) {
  const unit = bytes >= 1048576 ? "MB" : bytes >= 1024 ? "KB" : "B";
  const size = bytes / { MB: 1048576, KB: 1024, B: 1 }[unit];
  return size.toLocaleString(locale, { maximumFractionDigits: 1 }) + " " + unit;
}

// Use sizes already observed in this tab. Never probe remote URLs for metadata.
function budget(links, saved, failed) {
  if (!saved || !links.length) return;
  const refresh = !failed?.size && links.every((url) => saved.has(url));
  const pending = new Set(
    links.filter((url) => refresh || !saved.has(url) || failed?.has(url)),
  );
  if (!pending.size) return;
  const sizes = new Map();
  for (const {
    name,
    encodedBodySize,
  } of globalThis.performance?.getEntriesByType?.("resource") || []) {
    if (pending.has(name) && encodedBodySize > 0)
      sizes.set(name, encodedBodySize);
  }
  let download = 0,
    additional = 0;
  for (const url of pending) {
    const bytes = sizes.get(url) ?? 524288;
    download += bytes;
    if (!saved.has(url)) additional += bytes;
  }
  return { download, additional, guessed: sizes.size < pending.size };
}

export function OfflineQuota({
  links,
  saved,
  failed,
  running,
  exhausted,
  resume,
}) {
  const [free, setFree] = useState();
  const estimate = useMemo(
    () => budget(links, saved, failed),
    [links, saved, failed],
  );
  useEffect(() => {
    if (!saved || running) return;
    let live = true;
    async function read() {
      try {
        const { quota, usage } = await navigator.storage.estimate();
        if (live && Number.isFinite(quota) && Number.isFinite(usage))
          setFree(Math.max(0, quota - usage));
        else if (live) setFree(undefined);
      } catch {
        if (live) setFree(undefined);
      }
    }
    read();
    return () => {
      live = false;
    };
  }, [saved, running]);
  if (running || !estimate) return null;
  const low = free != null && estimate.additional > free;
  return (
    <div>
      <small>
        {tr("预计下载约 {size}").replace("{size}", display(estimate.download))}
        {free != null &&
          " · " + tr("可用空间约 {size}").replace("{size}", display(free))}
      </small>
      {estimate.guessed && (
        <small>{tr("未知大小的图片按每张 512 KB 估算。")}</small>
      )}
      {(low || exhausted) && (
        <>
          {!exhausted && (
            <small role="status">
              {tr("可用空间可能不足，请缩小范围或清理自动缓存。")}
            </small>
          )}
          <div className="agent-buttons">
            <button
              type="button"
              onClick={(event) =>
                event.currentTarget
                  .closest(".offline-pack")
                  ?.querySelector(".offline-scope-fields select")
                  ?.focus()
              }
            >
              {tr("缩小范围")}
            </button>
            <button
              type="button"
              onClick={() =>
                confirm(
                  tr("清理本届自动缓存并继续下载？已保存的资料和图片会保留。"),
                ) && resume()
              }
            >
              {tr("清理自动缓存并继续下载")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
