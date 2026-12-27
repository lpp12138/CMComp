import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { nativeExport, exportFile } from "./nativeExport.js";
import { Download, Share2, X } from "lucide-react";
import { tr } from "./i18n.js";
import "./print-output.css";

function download(file) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = file.name;
  try {
    link.click();
    return "requested";
  } catch {
    return "error";
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export function requestDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  return { file, status: nativeExport ? "ready" : download(file) };
}

function NativeOutput({ file, close, notice }) {
  const dialog = useRef(null);
  const transfer = useRef(null);
  const [progress, setProgress] = useState(null);
  const [feedback, setFeedback] = useState(tr("文件已生成"));
  const busy = progress !== null;

  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => {
      transfer.current?.abort();
      node.close();
    };
  }, []);

  async function send(action) {
    if (transfer.current) return;
    const controller = new AbortController();
    transfer.current = controller;
    const save = action === "save";
    setProgress(0);
    setFeedback(tr("正在准备文件…"));
    try {
      const status = await exportFile(
        file,
        action,
        (sent, size) => {
          setProgress(sent / size);
          if (sent === size)
            setFeedback(save ? tr("请选择保存位置") : tr("请选择分享方式"));
        },
        controller.signal,
      );
      setFeedback(
        {
          saved: tr("已保存文件"),
          shared: tr("已完成分享"),
          presented: tr("已打开分享面板"),
          cancelled: save ? tr("已取消保存") : tr("已取消分享"),
        }[status],
      );
    } catch {
      if (controller.signal.aborted)
        setFeedback(save ? tr("已取消保存") : tr("已取消分享"));
      else
        setFeedback(save ? tr("保存失败，请重试。") : tr("分享失败，请重试。"));
    } finally {
      transfer.current = null;
      setProgress(null);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="native-output"
      aria-label={file.name}
      onCancel={(event) => {
        // A favorites export can be opened from another dialog.
        event.stopPropagation();
        event.preventDefault();
        if (!busy) close();
        else if (progress < 1) transfer.current?.abort();
      }}
    >
      <div className="dialogtitle">
        <h2 role="status">{feedback}</h2>
        <button type="button" aria-label="关闭" onClick={close} disabled={busy}>
          <X />
        </button>
      </div>
      <div className="native-file">
        <strong>{file.name}</strong>
        <small>{fileSize(file)}</small>
      </div>
      {notice && <p>{notice}</p>}
      {busy && progress < 1 && (
        <div className="native-transfer">
          <progress value={progress} max={1} aria-label="正在准备文件…" />
          <button type="button" onClick={() => transfer.current?.abort()}>
            取消
          </button>
        </div>
      )}
      <div className="native-actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => send("save")}
        >
          <Download />
          保存文件
        </button>
        <button type="button" disabled={busy} onClick={() => send("share")}>
          <Share2 />
          分享文件
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

function fileSize(file) {
  return file.size < 1048576
    ? Math.ceil(file.size / 1024) + " KB"
    : (file.size / 1048576).toFixed(1) + " MB";
}

export function PrintOutput({ result, close, notice }) {
  if (nativeExport)
    return <NativeOutput file={result.file} close={close} notice={notice} />;
  return <WebOutput result={result} close={close} />;
}

function WebOutput({ result, close }) {
  const { file, status } = result;
  const [feedback, setFeedback] = useState(status);
  const files = [file];
  async function share() {
    try {
      await navigator.share({ files });
    } catch (error) {
      if (error.name !== "AbortError") setFeedback("shareError");
    }
  }
  return (
    <>
      <span role="status">
        {feedback === "requested"
          ? tr("已请求下载")
          : feedback === "shareError"
            ? tr("无法分享，请尝试下载。")
            : tr("无法下载，请重试。")}{" "}
        · <b>{file.name}</b> · {fileSize(file)}
      </span>
      <button type="button" onClick={() => setFeedback(download(file))}>
        <Download />
        重新下载
      </button>
      {navigator.share && navigator.canShare?.({ files }) && (
        <button type="button" onClick={share}>
          <Share2 />
          分享文件
        </button>
      )}
      <button type="button" aria-label="关闭" onClick={close}>
        <X />
      </button>
    </>
  );
}
