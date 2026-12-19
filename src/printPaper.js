// Millimetres. B sizes are the Japanese (JIS) paper sizes.
export const paperSizes = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  "B4 (JIS)": [257, 364],
  "B5 (JIS)": [182, 257],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
};
export const marginMM = 8;

export function paperBox(paper, wide) {
  const [short, long] = paperSizes[paper] ?? paperSizes.A4;
  const [width, height] = wide ? [long, short] : [short, long];
  return {
    width,
    height,
    innerWidth: width - 2 * marginMM,
    innerHeight: height - 2 * marginMM,
  };
}

// Center the same printable rectangle used by the PDF and print stylesheet.
export function paperStyle(paper, { w, h }) {
  const { width, height, innerWidth, innerHeight } = paperBox(paper, w > h);
  const k = Math.min(innerWidth / w, innerHeight / h);
  return {
    "--paper-aspect": width / height,
    "--content-width": (100 * w * k) / width + "%",
    "--content-height": (100 * h * k) / height + "%",
  };
}

export function printStyles(paper) {
  return (
    ["wide", "tall"]
      .map((name) => {
        const { width, height, innerWidth, innerHeight } = paperBox(
          paper,
          name === "wide",
        );
        // Leave a fraction of a millimetre for browser page rounding.
        return `@page ${name}{size:${width}mm ${height}mm;margin:${marginMM}mm}
      .${name}{page:${name};width:${innerWidth}mm;height:${innerHeight - 0.1}mm}`;
      })
      .join("\n") +
    "\nbody{margin:0}img{display:block;object-fit:contain;break-after:page}img:last-child{break-after:auto}"
  );
}
