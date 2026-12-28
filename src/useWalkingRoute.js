import { useEffect, useMemo, useRef, useState } from "react";
import { routeCacheKey, walkingRoute } from "./mapScene.js";
import { companyRouteTables } from "./venueData.js";

export function useWalkingRoute(pointsById, settings, detail, day) {
  const key = useMemo(
    () => routeCacheKey(pointsById, settings),
    [settings, pointsById],
  );
  // Only send selected stops. Changes to unrelated booths or the camera
  // should neither copy the directory nor restart an in-flight search.
  const points = useMemo(() => {
    if (!pointsById.has(settings.start) || !pointsById.has(settings.end))
      return null;
    const ids = [settings.start, settings.end, ...settings.via];
    return ids.map((id) => pointsById.get(id)).filter(Boolean);
  }, [key, settings]);
  // An unselected 4F booth can still change the path between two stops.
  const companies = detail && points?.some((point) => point.floor === 4)
    ? companyRouteTables : undefined;
  const request = useMemo(
    () => points && { points, settings, detail, day, companies },
    [points, settings, detail, day, companies],
  );
  const background = request && request.points.length >= 10 && typeof Worker !== "undefined";
  const immediate = useMemo(
    () => !request || background ? null : walkingRoute(request.points, settings, detail, day),
    [request, background, settings, detail, day],
  );
  const worker = useRef(null);
  const [answer, setAnswer] = useState(null);
  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  useEffect(() => {
    if (!background) return;
    let done = false;
    function finish(route) {
      done = true;
      setAnswer({ request, route });
    }
    function fallback() {
      worker.current?.terminate();
      worker.current = null;
      finish(walkingRoute(request.points, settings, detail, day));
    }
    try {
      worker.current ??= new Worker(new URL("./venueRouteWorker.js", import.meta.url), {
        type: "module",
      });
      worker.current.onmessage = ({ data }) => finish(data);
      worker.current.onerror = worker.current.onmessageerror = fallback;
      worker.current.postMessage(request);
    } catch {
      // Offline upgrades and embedded webviews can lack a loadable worker.
      fallback();
    }
    return () => {
      if (!worker.current) return;
      worker.current.onmessage = worker.current.onerror = worker.current.onmessageerror = null;
      // Reuse the warm grids after success, cancel obsolete work on edits.
      if (!done) {
        worker.current.terminate();
        worker.current = null;
      }
    };
  }, [background, request, settings, detail, day]);
  if (!background) return immediate;
  return answer?.request === request ? answer.route : undefined;
}
