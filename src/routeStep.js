// Keep one undo snapshot in the current atlas only. Persist just settings.
export function routeStep(state, { patch, route, undo }) {
  const { settings, previous } = state;
  if (undo) return previous ? { settings: previous } : state;
  if (patch) return { settings: { ...settings, ...patch } };
  if (!route || route.failed || route.order.length <= 2) return state;

  const via = route.order.slice(2, -1).map((point) => point.id);
  const remaining = new Set([...via, settings.end]);
  return {
    previous: settings,
    settings: {
      ...settings,
      start: route.order[1].id,
      via,
      autoStops: (settings.autoStops || []).filter((id) => remaining.has(id)),
    },
  };
}
