// A single uninterrupted server branch for three-way merge tests.
export const historyFor = (revision) =>
  Array.from({ length: revision }, (_, i) => "version-" + (revision - i));
