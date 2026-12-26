import React, { useEffect, useEffectEvent, useRef, useState } from "react";
import { ExternalLink, RotateCw, X } from "lucide-react";
import "./link-preview.css";

function frameSource(url) {
  if (/(^|\.)(twitter|x)\.com$/i.test(url.hostname)) {
    const post = url.pathname.match(/^\/(?:\w+|i\/web)\/status\/(\d+)(?:\/|$)/);
    return (
      post && "https://platform.twitter.com/embed/Tweet.html?id=" + post[1]
    );
  }
  // These sites refuse framing. Open the actual page in a compact window.
  if (
    /(^|\.)(pixiv\.net|booth\.pm|fanbox\.cc|bsky\.app|instagram\.com|youtube\.com|youtu\.be)$/.test(
      url.hostname,
    )
  )
    return null;
  return url.href;
}

function openWindow(url) {
  const width = Math.min(760, screen.availWidth);
  const height = Math.min(860, screen.availHeight);
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const reader = window.open(
    "about:blank",
    "_blank",
    `popup,width=${width},height=${height},left=${left},top=${top}`,
  );
  if (!reader) return false;
  reader.opener = null;
  reader.location.replace(url.href);
  return true;
}

export function LinkPreview({ notify }) {
  const [view, show] = useState(null);
  const onError = useEffectEvent(notify);
  useEffect(() => {
    // Desktop shells handle new windows in their navigation delegates.
    if (import.meta.env.MODE === "windows" || window.cmcompNativeLinks) return;
    const native = import.meta.env.MODE === "mobile";
    function openLink(event) {
      if (
        event.defaultPrevented ||
        (!native &&
          (event.button ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey))
      )
        return;
      const link = event.target.closest?.(
        native ? "a[href]" : 'a[target="_blank"][href]',
      );
      if (
        !link ||
        link.hasAttribute("download") ||
        link.closest(".link-preview")
      )
        return;
      const url = URL.parse(link.href);
      if (
        !url ||
        !/^https?:$/.test(url.protocol) ||
        url.origin === location.origin ||
        (!native &&
          /(^|\.)(circle\.ms|google\.com|sheets\.new|github\.com)$/i.test(
            url.hostname,
          ))
      )
        return;
      event.preventDefault();
      if (native) {
        import("./nativeSession.js")
          .then(({ openSocial }) => openSocial(url.href))
          .catch(() => onError());
        return;
      }
      const src = frameSource(url);
      if (!src && openWindow(url)) return;
      show({ url, src });
    }
    document.addEventListener("click", openLink);
    return () => document.removeEventListener("click", openLink);
  }, []);
  return view && <Reader {...view} dismiss={() => show(null)} />;
}

function Reader({ url, src, dismiss }) {
  const dialog = useRef(null);
  const [revision, reload] = useState(0);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="link-preview"
      ref={dialog}
      aria-label={url.host}
      onClose={dismiss}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current.close();
      }}
    >
      <div className="link-toolbar">
        <strong title={url.href}>{url.host}</strong>
        {src && (
          <button
            aria-label="重新加载"
            title="重新加载"
            onClick={() => reload(revision + 1)}
          >
            <RotateCw size={17} />
          </button>
        )}
        <a href={url.href} target="_blank" rel="noreferrer">
          打开原网页
          <ExternalLink size={15} />
        </a>
        <button
          aria-label="关闭"
          autoFocus
          onClick={() => dialog.current.close()}
        >
          <X size={20} />
        </button>
      </div>
      {src ? (
        <iframe
          key={revision}
          src={src}
          title={url.host}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        />
      ) : (
        <p>此网站限制嵌入，请点击「打开原网页」。</p>
      )}
    </dialog>
  );
}
