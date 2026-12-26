export function validateAmounts(items) {
  let total = 0;
  for (const { price, quantity } of items) {
    const subtotal = price * quantity;
    total += subtotal;
    if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(total))
      throw Object.assign(Error("金额超限，请检查价格和数量"), { status: 400 });
  }
}

export function validateTable(table, event = "C109", sheets = true) {
  const invalid = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  const nonempty = (v) => typeof v === "string" && v.trim();
  for (const b of [...table.booths, ...(table.updates || [])]) {
    if (
      !Number.isInteger(b.day) ||
      b.day < 1 ||
      b.day > (event === "C110" ? 2 : 3) ||
      !nonempty(b.name) ||
      !nonempty(b.hall) ||
      (sheets && !nonempty(b.space))
    )
      invalid("请填写本届日期、馆、摊号和摊位名");
  }
  for (const i of table.items) {
    if (!nonempty(i.name)) invalid("请填写物品名");
    if (
      !Number.isSafeInteger(i.price) ||
      i.price < 0 ||
      !Number.isSafeInteger(i.quantity) ||
      i.quantity < 1
    )
      invalid("请检查价格和数量");
    if (i.limit != null && (!Number.isSafeInteger(i.limit) || i.limit < 1))
      invalid("请检查限购数量");
    if (
      i.purchased != null &&
      (!Number.isSafeInteger(i.purchased) ||
        i.purchased < 0 ||
        i.purchased > i.quantity)
    )
      invalid("请检查已购数量");
  }
  validateAmounts(table.items);
}
