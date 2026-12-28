import { useState, useEffect, useCallback, useRef } from "react";
import {
  currentTag,
  releaseNumber,
  hasUpdate,
  latestRelease,
  checkInterval,
} from "./release.js";

const key = "cmcomp.releaseCheck";
function read() {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

export function useRelease() {
  const [data, setData] = useState(read);
  const [status, setStatus] = useState("idle");
  const busy = useRef(false);
  const retryAfter = useRef(0);
  const auto = data.auto ?? !!releaseNumber(currentTag);
  const latest = releaseNumber(data.latest) ? data.latest : null;
  const checked = latest ? data.checked : 0;
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch {
      // Checks still work for this session when storage is unavailable.
    }
  }, [data]);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus("checking");
    try {
      const tag = await latestRelease();
      retryAfter.current = 0;
      setData((old) => ({ ...old, latest: tag, checked: Date.now() }));
      setStatus("idle");
    } catch {
      retryAfter.current = Date.now() + 60 * 60 * 1000;
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!auto) return;
    let timer;
    function schedule() {
      clearTimeout(timer);
      if (document.hidden || !navigator.onLine) return;
      const remaining =
        Math.max(checked + checkInterval, retryAfter.current) - Date.now();
      if (remaining > 0 && remaining <= checkInterval) {
        timer = setTimeout(schedule, remaining);
      } else {
        check();
        timer = setTimeout(schedule, 60 * 60 * 1000);
      }
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    };
  }, [auto, checked, check]);

  return {
    auto,
    latest,
    checked,
    status,
    check,
    available: hasUpdate(currentTag, latest),
    toggle: (enabled) => setData((old) => ({ ...old, auto: enabled })),
  };
}
