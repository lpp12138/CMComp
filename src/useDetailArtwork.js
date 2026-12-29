import { useEffect, useRef, useState } from "react";
import { agentRequest } from "./agent.js";
import { officialId } from "./boothFields.js";
import { fullCut } from "./circleSync.js";
import { activeEvent } from "./events.js";
import { usePreviewCut } from "./ImagePreview.jsx";
import { resolveSpace } from "./layout.js";
import { personalApi } from "./personal.js";
import { personalProfiles } from "./teamSocial.js";

// Read the ordinary catalog card in the artwork window. Its DOM images
// already went through the catalog reader. Never download the URL again.
async function refreshArtwork(latest, signal) {
  const initial = latest.current.booth;
  const desk = resolveSpace(initial.space, initial.day);
  if (!desk || desk.corporate || activeEvent() !== "C109") return false;
  const result = await agentRequest("webcatalog", {
    action: "mapCuts", day: initial.day, block: desk.code.slice(0, -2),
    spaces: [desk.code], detailCut: true, force: true,
  }, signal);
  signal.throwIfAborted();
  const { booth, profile, local, publish } = latest.current;
  if (result.status !== "ready" || booth?.id !== initial.id ||
      booth.day !== initial.day || resolveSpace(booth.space, booth.day)?.code !== desk.code)
    return false;
  const webId = profile?.webId || officialId(booth);
  const row = personalProfiles(result.rows || [])({ ...booth, webId });
  if (!row || !/^\d+$/.test(row.webId) || row.mapPreview ||
      (!desk.side && booth.rawRow && resolveSpace(row.space, row.day)?.side === "b") ||
      row.images?.length !== (row.space.endsWith("ab") ? 2 : 1) ||
      !(await Promise.all(row.images.map(fullCut))).every(Boolean))
    return false;
  signal.throwIfAborted();
  // The existing upgrade path writes only cuts by WCID. An unbound
  // favorite needs the standard catalog import to establish that WCID.
  const saved = (local ? booth : profile)?.webId
    ? await personalApi("cuts", "POST", {
        format: "cmcomp-cuts-C109", rows: [row], upgrade: true, detailCut: true,
      }, "C109")
    : await personalApi("webcatalog", "POST", {
        detailCut: true,
        ...(local && { bindId: booth.id }),
        rows: [{ day: row.day, space: row.space, name: row.name, webId: row.webId,
          circleUrl: "https://webcatalog.circle.ms/circle/" + row.webId, images: row.images }],
      }, "C109");
  if (!saved.matched) return false;
  if (!signal.aborted) await publish(saved);
  return true;
}

export function useDetailArtwork({ booth, profile, local, workspace, resolving, publish }) {
  usePreviewCut(booth);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState(null);
  const latest = useRef();
  latest.current = { booth, profile, local, publish };
  // Binding an imported favorite may refine ケ54 to ケ54a. That is
  // still the same catalog page. Match the latest side after the read.
  const code = booth && resolveSpace(booth.space, booth.day)?.code;
  const key = code && JSON.stringify([workspace, local, booth.id, booth.day, code, attempt]);
  // Unknown identities share the profile lookup. Once resolved, artwork
  // runs independently even while the profile reader is following links.
  const waiting = !!booth && resolving && !(local ? booth : profile)?.webId;
  useEffect(() => {
    setFailure(null);
    if (!key || waiting) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function start() {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", start);
      const ok = await refreshArtwork(latest, signal).catch(() => false);
      if (!ok && !signal.aborted) setFailure(key);
    }
    if (document.hidden) document.addEventListener("visibilitychange", start);
    else start();
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", start);
    };
  }, [key, waiting]);
  return { failed: !!key && key === failure, retry: () => setAttempt(n => n + 1) };
}
