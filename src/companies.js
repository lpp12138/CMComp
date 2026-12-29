// The signed-in browser supplies the directory followed by image batches.
// Only a user action materializes a personal record.
const directory = new Map();

export function receiveCompanies(rows, append = false) {
  if (!append) directory.clear();
  for (const row of rows) {
    const { name, hall = "", space = "", boothId, circleUrl = "" } = row;
    if (!name?.trim() || (!boothId && !space)) continue;
    for (const day of [1, 2, 3]) {
      const id = "corp-" + day + "-" + (boothId ? "ms-" + boothId : space);
      directory.set(id, {
        id,
        name,
        hall,
        space,
        day,
        boothId,
        circleUrl,
        thumbnailUrl: row.thumbnailUrl || directory.get(id)?.thumbnailUrl,
        genre: "企业摊",
        corporate: true,
        catalog: true,
        marked: false,
        color: 0,
        note: "",
        menuUrl: "",
        socialUrl: "",
        imageUrl: "",
      });
    }
  }
}

export function companyById(id) {
  const entry = directory.get(id);
  if (!entry) return;
  // An authenticated image is for display only. Do not persist it with an
  // order or turn it into a public link when sharing that order.
  const { thumbnailUrl, ...record } = entry;
  return record;
}

function companyKey(b, day = b.day) {
  if (!b.space) return b.id;
  const hall = String(b.hall)
    .normalize("NFKC")
    .replace(/[\s・·馆館]/g, "")
    .replace(/^([西南])[34]$/, "$134");
  return day + "-" + hall + "-" + b.space;
}
// A manually entered desk can bridge days only when it identifies one
// exhibitor. Never merge two different official IDs through a shared desk.
function companyIdentity(rows) {
  const byDesk = new Map();
  for (const row of rows) {
    if (!row.boothId || !row.space) continue;
    const desk = companyKey(row, "");
    const id = String(row.boothId);
    byDesk.set(desk, byDesk.has(desk) && byDesk.get(desk) !== id ? null : id);
  }
  return (row) => {
    const desk = row.space && companyKey(row, "");
    const id = row.boothId || byDesk.get(desk);
    return id ? "ms-" + id : desk || row;
  };
}

export function companyCards(rows, day) {
  const identity = companyIdentity(rows);
  const cards = new Map();
  for (const row of rows) {
    const key = identity(row);
    const card = cards.get(key);
    if (!card) {
      cards.set(key, { booth: row, purchase: row });
      continue;
    }
    if (row.day === day) card.purchase = row;
    if (row.marked && !card.booth.marked) card.booth = row;
  }
  return [...cards.values()];
}

export function sameCompany(a, b) {
  const identity = companyIdentity([a, b]);
  return identity(a) === identity(b);
}

export function companyPurchaseDays(rows, selected) {
  const companies = rows.filter((row) => row.corporate);
  const identity = companyIdentity(companies);
  const key = identity(selected);
  const days = new Map();
  for (const row of companies)
    if (identity(row) === key) days.set(row.day, row.id);
  return days;
}

export function missingCompanyPlacement(saved, row) {
  if (!row?.space || !row.hall || (saved.space && saved.hall)) return;
  if (saved.space && saved.space !== row.space) return;
  if (saved.hall && saved.hall[0] !== row.hall[0]) return;
  return { space: saved.space || row.space, hall: saved.hall || row.hall };
}
export function displayCompany(b) {
  if (!b.corporate) return b;
  const row = directory.get(b.id) || directory.get("corp-" + b.day + "-ms-" + b.boothId);
  if (!row) return b;
  // Sheet templates require nonempty placeholders for an unplaced ID.
  const placeholder = b.hall === "企業" && b.space === "Circle.ms #" + row.boothId;
  return {
    ...b,
    ...missingCompanyPlacement(placeholder ? {} : b, row),
    thumbnailUrl: b.thumbnailUrl || row.thumbnailUrl,
  };
}
export function missingCompanies(saved, day) {
  if (!directory.size) return [];
  const existing = new Set();
  for (const booth of saved) {
    existing.add(booth.id);
    if (booth.corporate && booth.boothId)
      existing.add("corp-" + booth.day + "-ms-" + booth.boothId);
    existing.add(companyKey(booth));
  }
  return [...directory.values()].filter(
    (b) =>
      (!day || day === b.day) &&
      !existing.has(b.id) &&
      !existing.has(companyKey(b)),
  );
}
