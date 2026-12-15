import corporate from "./companyHalls.json" with { type: "json" };
const booths = corporate.groups
  .flatMap((g) => g.booths)
  .sort((a, b) => Number(a.space) - Number(b.space));
const directory = new Map();
for (const day of [1, 2, 3])
  for (const { space, hall, name } of booths) {
    const id = "corp-" + day + "-" + space;
    directory.set(id, {
      id,
      name,
      hall,
      space,
      day,
      genre: "企业摊",
      corporate: true,
      catalog: true,
      marked: false,
      color: 0,
      note: "",
      menuUrl: "",
      socialUrl: "",
      circleUrl: "",
      imageUrl: "",
    });
  }
export function companyById(id) {
  const entry = directory.get(id);
  return entry && { ...entry };
}
export function missingCompanies(saved, day) {
  const existing = new Set(
    saved.flatMap((b) => [b.id, b.day + "-" + b.hall + "-" + b.space]),
  );
  return [...directory.values()].filter(
    (b) =>
      (!day || day === b.day) &&
      !existing.has(b.id) &&
      !existing.has(b.day + "-" + b.hall + "-" + b.space),
  );
}
