import { walkingRoute } from "./mapScene.js";

self.onmessage = ({ data: { points, settings, detail, day } }) => {
  self.postMessage(walkingRoute(points, settings, detail, day));
};
