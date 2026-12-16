import React, { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { hallBoxes } from "./venueData.js";
import { tr } from "./i18n.js";
import { pointName } from "./Overview.jsx";
import { renderMap } from "./mapExport.js";

export function MapExport(props) {
  const { floor, rect, bounds, event, day, paper, detail } = props;
  const [area, setArea] = useState("view");
  const [edge, setEdge] = useState(4096);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef();
  const halls = Object.values(hallBoxes).filter((p) => p.floor === floor);
  const hall = halls.find((p) => p.group === area);
  const scope = hall?.group || (area === "floor" ? "floor" : "view");
  useEffect(() => {
    if (!preview) return;
    const url = URL.createObjectURL(preview.blob);
    const node = dialog.current;
    node.querySelector("img").src = url;
    node.querySelector("a").href = url;
    node.showModal();
    return () => URL.revokeObjectURL(url);
  }, [preview]);
  async function generate() {
    setBusy(true);
    setError(false);
    const box = hall
      ? { x: hall.x - 2, y: hall.y - 2, w: hall.w + 4, h: hall.h + 4 }
      : scope === "floor"
        ? bounds
        : rect;
    try {
      const result = await renderMap({ ...props, tr, pointName }, box, edge);
      setPreview({
        ...result,
        name:
          [event, "Day" + day, paper ? "local" : floor + "F", scope].join("-") +
          ".png",
      });
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="map-export">
      <div className="map-export-row">
        <select
          aria-label="导出范围"
          disabled={busy}
          value={scope}
          onChange={(e) => setArea(e.target.value)}
        >
          <option value="view">当前视野</option>
          <option value="floor">
            {paper ? "本地底图" : "当前整层"} {!paper && floor + "F"}
          </option>
          {halls.map((p) => (
            <option key={p.group} value={p.group}>
              {tr(p.name)}
            </option>
          ))}
        </select>
        <select
          aria-label="图片长边"
          disabled={busy}
          value={edge}
          onChange={(e) => setEdge(+e.target.value)}
        >
          <option value={2048}>2048 px</option>
          <option value={4096}>4096 px</option>
        </select>
        <button disabled={busy} onClick={generate}>
          <Download size={15} />
          {busy ? "生成中…" : "导出 PNG"}
        </button>
      </div>
      {!paper && (
        <small>
          按当前筛选和图层导出，不含迷你地图。放大后导出当前视野可查看更多细节。
        </small>
      )}
      {!paper && !detail && <small>场馆示意 · 本届配置待公布</small>}
      {error && (
        <small role="alert">生成失败，请尝试较小尺寸或关闭缩略图。</small>
      )}
      {preview && (
        <dialog
          className="map-preview"
          ref={dialog}
          onClose={() => setPreview(null)}
          aria-label="地图预览"
        >
          <div className="atlas-header">
            <strong>
              {preview.w} × {preview.h} px
            </strong>
            <button
              aria-label="关闭预览"
              onClick={() => dialog.current.close()}
            >
              <X />
            </button>
          </div>
          <img alt="地图预览" />
          {!!preview.missing && (
            <small>部分图片无法载入，已保留摊位信息。</small>
          )}
          <a download={preview.name}>
            <Download size={16} />
            保存 PNG
          </a>
        </dialog>
      )}
    </div>
  );
}
