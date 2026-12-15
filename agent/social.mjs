import { readProfile } from "./x.mjs";
import { profile, scan } from "../skills/cmcomp-sync/scripts/sync.mjs";

import { assessMenus } from "./assess.js";

export async function scanMenus(
  { booths, event },
  signal,
  readX = readProfile,
) {
  signal?.throwIfAborted();
  const results = await scan(
    {
      booths: booths.map(({ id, socialUrl }) => ({
        id,
        socialUrl,
        marked: true,
      })),
    },
    { signal, readX },
  );
  signal?.throwIfAborted();
  return assessMenus({ booths, event }, results, profile);
}
