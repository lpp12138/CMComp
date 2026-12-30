// Imported or merged requests may exceed the safe range even if each source
// was valid. Propagate an unavailable amount through subsequent additions.
export function safeAmount(value) {
  return Number.isSafeInteger(value) ? value : NaN;
}

export function purchasedQuantity(item, booth) {
  return Math.min(
    item.quantity,
    Math.max(
      0,
      item.purchased ?? (booth?.progress === "bought" ? item.quantity : 0),
    ),
  );
}
// An item override (including zero) takes precedence over the booth default.
// Never feed this derived phase back into purchasedQuantity or a booth write.
export function orderProgress(booth, rows) {
  const status = booth.progress || "pending";
  if (!rows?.length) return status;
  if (rows.every((item) => purchasedQuantity(item, booth) === item.quantity))
    return "bought";
  return status === "bought" ? "pending" : status;
}

export function purchaseAction(item, booth, previous) {
  const inherited = booth?.progress === "bought";
  const bought = purchasedQuantity(item, booth);
  if (bought < item.quantity) {
    const purchased = inherited ? null : item.quantity;
    return {
      purchased,
      previous: bought
        ? { id: item.id, boothId: item.boothId, quantity: item.quantity, purchased, bought }
        : null,
    };
  }
  const restore = !!previous &&
    previous.id === item.id &&
    previous.boothId === item.boothId &&
    previous.quantity === item.quantity &&
    previous.purchased === (item.purchased ?? null);
  return { purchased: restore ? previous.bought : inherited ? 0 : null, restore };
}

// A blank budget disables tracking. Zero is still an explicit spending limit.
export function dailyBudget(value, member) {
  if (!member || value === "" || value == null) return null;
  if (!Number.isSafeInteger(member.amount) || !Number.isSafeInteger(member.plan))
    return null;
  const budget = Number(value);
  if (!Number.isSafeInteger(budget) || budget < 0) return null;
  return {
    remaining: budget - member.amount,
    shortfall: Math.max(0, member.plan - budget),
  };
}
export function settlement(t, day, mine = false) {
  const booths = new Map(
    t.booths.filter((b) => b.day === day).map((b) => [b.id, b]),
  );
  const members = new Map(
    t.members
      .filter((m) => !mine || m.id === t.me.id)
      .map((m) => [m.id, { ...m, amount: 0, plan: 0, count: 0 }]),
  );
  const products = new Map();
  for (const item of t.items) {
    if (mine && item.requesterId !== t.me.id) continue;
    const booth = booths.get(item.boothId);
    if (!booth) continue;
    const owner = members.get(item.requesterId);
    const count = purchasedQuantity(item, booth);
    if (owner) {
      owner.amount = safeAmount(owner.amount + count * item.price);
      owner.plan = safeAmount(owner.plan + item.quantity * item.price);
      owner.count += count;
    }
    const key = JSON.stringify([
      booth.id,
      item.name,
      item.price,
      item.bundle || "",
    ]);
    const row = products.get(key) || {
      booth,
      name: item.name,
      bundle: item.bundle,
      price: item.price,
      total: 0,
      count: 0,
      limit: 0,
    };
    row.total += item.quantity;
    row.count += count;
    if (item.limit) row.limit = Math.min(row.limit || Infinity, item.limit);
    products.set(key, row);
  }
  return { members: [...members.values()], products: [...products.values()] };
}
function recognizedInteger(value, min, max) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= min && value <= max
    ? String(value)
    : "";
}

export function batchPrices(rows) {
  let total = 0;
  let missing = 0;
  for (const row of rows) {
    if (row.price === "") missing++;
    else total += row.quantity * row.price;
  }
  return { total: missing && missing === rows.length ? null : total, missing };
}

export function recognizedRows(text) {
  const json = text.match(/\[[\s\S]*\]/)?.[0];
  if (!json) throw Error("没有识别到商品，请换一张清晰的品书");
  let list;
  try {
    list = JSON.parse(json);
  } catch {
    throw Error("识别结果格式有误，请重试");
  }
  const rows = list
    .filter((row) => typeof row?.name === "string" && row.name.trim())
    .map((row) => ({
      name: row.name.trim(),
      quantity: "1",
      price: recognizedInteger(row.price, 0, 1e9),
      bundle: typeof row.bundle === "string" ? row.bundle : "",
      limit: recognizedInteger(row.limit, 1, 9999),
    }));
  if (!rows.length) throw Error("没有识别到商品，请换一张清晰的品书");
  return rows;
}

// Search and "still needed" operate on the same rows, not two different
// products at a matching booth. The per-day settlement keeps its own scope.
export function orderLines(rows, booth, term, remainingOnly) {
  const result = [];
  let missing = 0,
    outstanding = 0,
    units = 0;
  for (const item of rows) {
    const left = item.quantity - purchasedQuantity(item, booth);
    if (remainingOnly && !left) continue;
    if (
      term &&
      ![item.name, item.bundle]
        .join(" ")
        .normalize("NFKC")
        .toLowerCase()
        .includes(term)
    )
      continue;
    result.push(item);
    units += item.quantity;
    missing += left;
    outstanding = safeAmount(outstanding + left * item.price);
  }
  return { rows: result, units, missing, outstanding };
}
