import { receiveMuxChunk } from "./services";

/** What `/mock/...` answers: pictures, map tiles, and Mux's upload address. */
export async function mockServices(request: Request): Promise<Response> {
  const [, , kind, ...rest] = new URL(request.url).pathname.split("/");
  if (kind === "mux" && request.method === "PUT") {
    return receiveMuxChunk(rest[0] ?? "", request);
  }
  const svg =
    kind === "art"
      ? art(rest.join("/"))
      : kind === "tiles"
        ? tile(
            parseInt(rest[0] ?? ""),
            parseInt(rest[1] ?? ""),
            parseInt(rest[2] ?? ""),
          )
        : null;
  return svg === null
    ? new Response(null, { status: 404 })
    : new Response(svg, {
        headers: {
          "Content-Type": "image/svg+xml",
          "Cache-Control": "public, max-age=3600",
        },
      });
}

function hash(text: string): number {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

/** A still life in a colour of its own for every name. */
function art(name: string): string {
  const h = hash(name);
  const hue = h % 360;
  const x = 520 + (h % 500);
  const size = 170 + ((h >> 4) % 90);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000">
<defs>
<linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 34% 80%)"/><stop offset="1" stop-color="hsl(${hue} 28% 58%)"/></linearGradient>
<linearGradient id="pot" x1="0" x2="1"><stop offset="0" stop-color="hsl(${(hue + 190) % 360} 26% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 190) % 360} 34% 30%)"/></linearGradient>
</defs>
<rect width="1600" height="1000" fill="url(#wall)"/>
<path d="M0 0H620L980 700H260Z" fill="#fff" opacity=".22"/>
<rect y="700" width="1600" height="300" fill="hsl(${hue} 24% 38%)"/>
<ellipse cx="${x + 90}" cy="800" rx="${size * 1.6}" ry="34" fill="#000" opacity=".22"/>
<path d="M${x - size} ${790 - size * 1.7}h${size * 2}c0 ${size} -20 ${size * 1.7} -${size * 0.45} ${size * 1.7}h-${size * 1.1}c-${size * 0.45} 0 -${size * 0.45} -${size * 0.7} -${size * 0.45} -${size * 1.7}Z" fill="url(#pot)"/>
<ellipse cx="${x}" cy="${790 - size * 1.7}" rx="${size}" ry="${size * 0.2}" fill="hsl(${(hue + 190) % 360} 30% 22%)"/>
</svg>`;
}

/**
 * A map tile of a town that does not exist: blocks, parks, main roads and a
 * river, worked out from where on the map the tile is, so that tiles fit
 * together and a street stays a street when you zoom.
 */
function tile(z: number, x: number, y: number): string | null {
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19) return null;
  // Pixels at zoom 15, which is what the town is drawn in
  const scale = 2 ** (z - 15);
  const [left, top, size] = [(x * 256) / scale, (y * 256) / scale, 256 / scale];
  let block = 80;
  while (block * scale < 40) block *= 2;
  const bendX = (py: number) => 26 * Math.sin(py / 410);
  const bendY = (px: number) => 34 * Math.sin(px / 530);
  const at = (px: number, py: number) =>
    `${((px + bendX(py) - left) * scale).toFixed(1)} ${((py + bendY(px) - top) * scale).toFixed(1)}`;
  const from = (start: number) => Math.floor((start - 80) / block) - 1;
  const count = Math.ceil((size + 160) / block) + 3;
  let areas = "";
  let small = "";
  let large = "";
  for (let i = from(left); i < from(left) + count; i++) {
    for (let j = from(top); j < from(top) + count; j++) {
      const [px, py] = [i * block, j * block];
      const kind = hash(`${i}:${j}:${block}`) % 11;
      if (kind < 2) {
        areas += `<path d="M${at(px, py)}L${at(px + block, py)}L${at(px + block, py + block)}L${at(px, py + block)}Z" fill="${kind === 0 ? "#cfe5c3" : "#e6e1d6"}"/>`;
      }
      const right = `M${at(px, py)}L${at(px + block, py)}`;
      const down = `M${at(px, py)}L${at(px, py + block)}`;
      if (((j % 5) + 5) % 5 === 0) large += right;
      else small += right;
      if (((i % 6) + 6) % 6 === 0) large += down;
      else small += down;
    }
  }
  let river = "";
  for (let k = -1; k <= 9; k++) {
    const px = left + (k * size) / 8;
    const py =
      Math.round((top + size / 2) / 1900) * 1900 +
      620 +
      90 * Math.sin(px / 700);
    river += `${k === -1 ? "M" : "L"}${at(px, py)}`;
  }
  const road = Math.max(2, 7 * Math.min(scale, 3));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#f1eee8"/>${areas}<path d="${river}" fill="none" stroke="#a9cfe4" stroke-width="${(120 * scale).toFixed(1)}"/><path d="${small}" stroke="#fff" stroke-width="${road}" stroke-linecap="round"/><path d="${large}" stroke="#e8b86a" stroke-width="${road * 1.7 + 2}" stroke-linecap="round"/><path d="${large}" stroke="#fbdf9d" stroke-width="${road * 1.7}" stroke-linecap="round"/></svg>`;
}
