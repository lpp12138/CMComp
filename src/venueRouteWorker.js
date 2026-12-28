import { walkingRoute } from "./mapScene.js";
import { updateCompanyMap } from "./venueData.js";

self.onmessage = ({ data: { points, settings, detail, day, companies } }) => {
  if (companies) updateCompanyMap(companies);
  self.postMessage(walkingRoute(points, settings, detail, day));
};
