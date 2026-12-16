import { clearMenuCache, storedMenuImages } from "./menuCache.js";
import { tr } from "./i18n";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { CloudDownload, Download, Trash2 } from "lucide-react";
import {
  tripImages,
  tripCache,
  storedImages,
  updateTrip,
  packReferences,
  packIndex,
} from "./offline.js";

async function availableImages() {
  const [images, menus] = await Promise.all([
    tripCache()
      .then(storedImages)
      .catch(() => new Set()),
    storedMenuImages(),
  ]);
  return new Set([...images, ...menus]);
}
export function OfflinePack({ t }) {
  const [stars, onlyStars] = useState(() => t.booths.some((b) => b.marked));
  const [running, setRunning] = useState(false);
  const [notice, say] = useState("");
  const [progress, report] = useState(null);
  const [saved, setSaved] = useState(null);
  const active = useRef();
  const { remote, local } = useMemo(() => tripImages(t, stars), [t, stars]);
  const hasSaved = saved?.size > 0;
  const available = useMemo(
    () => remote.reduce((n, url) => n + Number(saved?.has(url) || false), 0),
    [remote, saved],
  );
  const complete = available === remote.length;
  const ready = !!navigator.serviceWorker?.controller && !!globalThis.caches;
  useEffect(() => {
    let ignore = false;
    function refresh() {
      availableImages()
        .then((items) => {
          if (!ignore) setSaved(items);
        })
        .catch(() => {
          if (!ignore) setSaved(null);
        });
    }
    refresh();
    navigator.serviceWorker?.addEventListener("controllerchange", refresh);
    return () => {
      ignore = true;
      active.current?.abort();
      navigator.serviceWorker?.removeEventListener("controllerchange", refresh);
    };
  }, [t.id]);

  async function run(clear = false) {
    if (active.current) return;
    const controller = (active.current = new AbortController());
    setRunning(true);
    say("");
    report(null);
    try {
      if (clear) {
        await clearMenuCache();
        if (!ready) {
          say("已清除下载的图片。个人库和上传的图片仍保留。");
          return;
        }
      }
      const cache = await tripCache();
      const index = await packIndex();
      if (clear) {
        for (const key of await index.keys()) await index.delete(key);
        for (const request of await cache.keys()) {
          controller.signal.throwIfAborted();
          await cache.delete(request, { ignoreVary: true });
        }
        say("已清除下载的图片。个人库和上传的图片仍保留。");
      } else {
        const count = await updateTrip({
          cache,
          urls: remote,
          keep: await packReferences(
            index,
            new URL("./pack/" + encodeURIComponent(t.id), location.href).href,
            tripImages(t).remote,
          ),
          signal: controller.signal,
          refresh: complete,
          progress: (value) => {
            if (
              value.done === value.total ||
              value.done % Math.max(1, Math.floor(value.total / 100)) === 0
            )
              report(value);
          },
        });
        say(
          count.failed
            ? tr("有 ") +
                count.failed +
                tr(" 张未能更新，已保留原有图片，可联网后重试。")
            : "所选图片已备妥，可切换到飞行模式检查。",
        );
      }
    } catch (err) {
      say(
        controller.signal.aborted
          ? "已停止，已保存的图片下次可继续使用。"
          : err.message,
      );
      controller.abort();
    } finally {
      await availableImages()
        .then(setSaved)
        .catch(() => setSaved(null));
      active.current = null;
      setRunning(false);
    }
  }
  return (
    <section className="panel agent-box">
      <h3>
        <CloudDownload />
        离线出行包
      </h3>
      <small>
        {ready
          ? "应用和场馆地图已就绪。个人清单和本地图片保存在这台设备上。"
          : "请用 HTTPS 或本机地址联网打开正式版，等待离线服务就绪。"}{" "}
        品书原帖和社交主页仍需要网络。
      </small>
      <label className="check">
        <input
          type="checkbox"
          checked={stars}
          disabled={running}
          onChange={(e) => {
            onlyStars(e.target.checked);
            say("");
            report(null);
          }}
        />
        仅下载星标社团
      </label>
      <div>
        <strong>
          本地图片 {local} 张 · 外链图片 {available} / {remote.length} 张
        </strong>
        {running && progress && (
          <progress
            aria-label="下载进度"
            value={progress.done}
            max={progress.total}
            style={{ width: "100%" }}
          />
        )}
      </div>
      <small>
        包含社团图、品书配图和自定义底图。更新完成后移除不在当前清单中的下载缓存。
      </small>
      <div className="agent-buttons">
        {running ? (
          <button type="button" onClick={() => active.current?.abort()}>
            停止
          </button>
        ) : (
          <>
            <button
              type="button"
              className="primary"
              disabled={!ready || !remote.length}
              onClick={() => run()}
            >
              <Download />
              {complete && remote.length ? "更新图片" : "下载缺少的图片"}
            </button>
            {hasSaved && (
              <button type="button" onClick={() => run(true)}>
                <Trash2 />
                清除图片缓存
              </button>
            )}
          </>
        )}
      </div>
      {(running || notice) && (
        <small role="status">
          {running
            ? progress
              ? "正在下载 " +
                progress.done +
                " / " +
                progress.total +
                " · 失败 " +
                progress.failed
              : "正在整理图片…"
            : tr(notice)}
        </small>
      )}
    </section>
  );
}
