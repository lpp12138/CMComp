// Populate the test process only, before loading the map and directory modules.
import catalog from "../src/companyHalls.json" with { type: "json" };
const [west, south] = catalog.groups;
function example(group, space, x, y) {
  group.booths.push({
    hall: group.name.replace(" ", ""),
    space,
    x,
    y,
    w: 40,
    h: 40,
    name: "Example " + space,
  });
}
example(west, "1111", 500, 740);
example(south, "111", 320, 600);
example(south, "2243", 320, 720);

import { receiveCompanies } from "../src/companies.js";
receiveCompanies([...west.booths, ...south.booths]);
