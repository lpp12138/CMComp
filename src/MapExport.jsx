import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X, Map as MapIcon, ListChecks } from "lucide-react";
import { hallBoxes } from "./venueData.js";
import { tr } from "./i18n.js";
import { pointName } from "./Overview.jsx";
import { renderMap } from "./mapExport.js";
import { mapPdf } from "./mapPdf.js";
import { purchaseCsv, purchasePages } from "./purchaseExport.js";
import "./map-export.css";

function PageImage({ blob, alt }) {
  const img = useRef();
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    img.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={img} alt={alt} />;
}

function download(blob, name) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function MapExport(props) {
  // Keep the preview and download on the same snapshot during background sync.
  const [snapshot] = useState(() => props);
  const { rows, event, day, paper, floor, bounds, rect, detail, close } =
    snapshot;
  const [list, setList] = useState(false);
  const [area, setArea] = useState("view");
  const [edge, setEdge] = useState(4096);
  const [layers, setLayers] = useState(snapshot.layers);
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const dialog = useRef();
  const empty = list && !rows.length;
  const halls = Object.values(hallBoxes).filter((p) => p.floor === floor);
  const name = [
    event,
    "Day" + day,
    list ? "purchases" : (paper ? "local" : floor + "F") + "-" + area,
  ].join("-");
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  useEffect(() => {
    let active = true;
    setResult(null);
    setFailed(false);
    setZoom(false);
    if (empty) return;
    async function preview() {
      if (list) return { pages: await purchasePages(rows, { event, day, tr }) };
      const hall = hallBoxes[area];
      const box = hall
        ? { x: hall.x - 2, y: hall.y - 2, w: hall.w + 4, h: hall.h + 4 }
        : area === "floor"
          ? bounds
          : rect;
      const map = await renderMap(
        { ...snapshot, layers, tr, pointName },
        box,
        edge,
      );
      return { ...map, pages: [map.blob] };
    }
    const timer = setTimeout(() => {
      preview()
        .then((value) => {
          if (active) setResult(value);
        })
        .catch((err) => {
          console.error(err);
          if (active) setFailed(true);
        });
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [area, list, edge, layers]);
  async function savePdf() {
    setSaving(true);
    setFailed(false);
    try {
      const file = await mapPdf(result.pages);
      if (dialog.current?.open) download(file, name + ".pdf");
    } catch (err) {
      console.error(err);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="export-sheet"
      aria-label="导出"
      onClose={close}
    >
      <header>
        <strong>
          {tr("导出")} · {event} · Day {day}
        </strong>
        <button onClick={() => dialog.current.close()} aria-label="关闭预览">
          <X size={18} />
        </button>
      </header>
      <div className="export-tabs">
        <button
          disabled={saving}
          aria-pressed={!list}
          onClick={() => setList(false)}
        >
          <MapIcon size={16} />
          摊位地图
        </button>
        <button
          disabled={saving}
          aria-pressed={list}
          onClick={() => setList(true)}
        >
          <ListChecks size={16} />
          购买列表
        </button>
      </div>
      {list ? (
        <small>包含当天全部购买需求，不受地图筛选限制。</small>
      ) : (
        <>
          <div className="export-options">
            <select
              aria-label="导出范围"
              disabled={saving}
              value={area}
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
              disabled={saving}
              value={edge}
              onChange={(e) => setEdge(+e.target.value)}
            >
              <option value={2048}>2048 px</option>
              <option value={4096}>4096 px</option>
            </select>
            {(paper || detail) &&
              Object.entries(
                paper
                  ? { purchases: "购买内容" }
                  : {
                      purchases: "购买内容",
                      numbers: "摊位号",
                      names: "社团名称",
                      thumbnails: "摊位缩略图",
                      note: "个人备注",
                      qty: "需求数量",
                    },
              ).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    disabled={saving}
                    checked={!!layers[key]}
                    onChange={() =>
                      setLayers({ ...layers, [key]: !layers[key] })
                    }
                  />
                  {tr(label)}
                </label>
              ))}
          </div>
          {!paper && (
            <small>
              {detail
                ? "按当前筛选和图层导出，不含迷你地图。放大后导出当前视野可查看更多细节。"
                : "场馆示意 · 本届配置待公布"}
            </small>
          )}
        </>
      )}
      <div
        key={name}
        className={
          "export-pages" + (zoom ? " zoom" : "") + (list ? " list" : "")
        }
        aria-busy={!empty && !result && !failed}
      >
        {empty ? (
          <p>当天暂无购买需求</p>
        ) : result ? (
          result.pages.map((blob, i) => (
            <PageImage
              key={i}
              blob={blob}
              alt={tr(list ? "购买列表" : "地图预览") + " " + (i + 1)}
            />
          ))
        ) : (
          !failed && <p>生成中…</p>
        )}
      </div>
      {failed && (
        <small role="alert">生成失败，请尝试较小尺寸或关闭缩略图。</small>
      )}
      {!!result?.missing && <small>部分图片无法载入，已保留摊位信息。</small>}
      {!!result?.omitted && (
        <small role="status">
          {result.omitted} {tr("处标注空间不足，请查看购买列表。")}
        </small>
      )}
      {!list &&
        layers.purchases &&
        result &&
        !result.placed &&
        !result.omitted && <small>此范围内没有可标注的购买需求。</small>}
      <div className="export-save">
        <button
          disabled={!result}
          aria-pressed={zoom}
          onClick={() => setZoom(!zoom)}
        >
          {zoom ? "适应窗口" : "放大预览"}
        </button>
        {list ? (
          <button
            disabled={empty || saving}
            onClick={() => download(purchaseCsv(rows, tr), name + ".csv")}
          >
            保存 CSV
          </button>
        ) : (
          <button
            disabled={!result || saving}
            onClick={() => download(result.blob, name + ".png")}
          >
            保存 PNG
          </button>
        )}
        <button
          className="primary"
          disabled={!result || saving}
          onClick={savePdf}
        >
          <Download size={15} />
          {saving ? "生成中…" : "保存 PDF"}
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
