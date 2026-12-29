import { useMemo } from "react";
import { boothMatcher } from "./layout.js";
import { orderLines } from "./shopping.js";

export function useOrderView(page, groups, orderQuery, remainingOnly) {
  return useMemo(() => {
    if (page !== 2) return { term: "", shownOrders: [] };
    const query = orderQuery.trim();
    const term = query.normalize("NFKC").toLowerCase();
    const matchesOrder = boothMatcher(query);
    const shownOrders = groups.flatMap(({ booth, phase, rows }) => {
      const lines = orderLines(
        rows,
        booth,
        term && !matchesOrder(booth) ? term : "",
        remainingOnly,
      );
      return lines.rows.length ? [{ booth, phase, ...lines }] : [];
    });
    return { term, shownOrders };
  }, [page, groups, orderQuery, remainingOnly]);
}
