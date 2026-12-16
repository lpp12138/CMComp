// The signed-in browser supplies one viewport at a time. Entries live only in
// this app session. Only a user action materializes a personal record.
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

function companyKey(b) {
  if (b.boothId) return b.day + "-ms-" + b.boothId;
  if (!b.space) return b.id;
  const hall = String(b.hall)
    .normalize("NFKC")
    .replace(/[\s・·馆館]/g, "")
    .replace(/^([西南])[34]$/, "$134");
  return b.day + "-" + hall + "-" + b.space;
}
export function sameCompany(a, b) {
  if (a.boothId || b.boothId) return a.boothId === b.boothId;
  return !!a.space && a.hall === b.hall && a.space === b.space;
}
export function displayCompany(b) {
  if (!b.corporate || b.thumbnailUrl) return b;
  const row = directory.get(b.id);
  return row?.thumbnailUrl ? { ...b, thumbnailUrl: row.thumbnailUrl } : b;
}
export function missingCompanies(saved, day) {
  const existing = new Set(saved.flatMap((b) => [b.id, companyKey(b)]));
  return [...directory.values()].filter(
    (b) =>
      (!day || day === b.day) &&
      !existing.has(b.id) &&
      !existing.has(companyKey(b)),
  );
}
