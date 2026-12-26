/**
 * Pictures for the prototype's mock site, drawn as SVG so they travel with
 * the code and need no files.
 *
 * Each is 1200 × 630, and each is composed so that its diff has something to
 * show: the two heroes are different pictures, and the blog cover puts its
 * subject far to the left, so a square crop around the middle loses her and a
 * crop around her focal point keeps her.
 */

const W = 1200;
const H = 630;

function svg(body: string): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doc)}`;
}

function person(x: number, y: number, skin: string, shirt: string): string {
  return `
    <rect x="${x - 70}" y="${y + 70}" width="140" height="190" rx="60" fill="${shirt}"/>
    <circle cx="${x}" cy="${y}" r="56" fill="${skin}"/>
    <path d="M${x - 58} ${y - 8} q58 -86 116 0 q-10 -40 -58 -44 q-48 4 -58 44z" fill="#2b2230"/>`;
}

/** The published hero: an empty office. */
export const OFFICE = svg(`
  <rect width="${W}" height="${H}" fill="#cfd8e3"/>
  <rect x="120" y="70" width="380" height="260" rx="8" fill="#e9eff6"/>
  <path d="M120 250 l120 -90 l90 60 l80 -70 l90 80 v100 h-380z" fill="#b8c6d6"/>
  <rect x="0" y="430" width="${W}" height="200" fill="#a9b6c6"/>
  <rect x="560" y="360" width="520" height="24" rx="6" fill="#6d7c8f"/>
  <rect x="600" y="384" width="20" height="160" fill="#6d7c8f"/>
  <rect x="1020" y="384" width="20" height="160" fill="#6d7c8f"/>
  <rect x="700" y="250" width="200" height="120" rx="8" fill="#38424f"/>
  <rect x="716" y="266" width="168" height="88" rx="4" fill="#8fa1b5"/>
  <rect x="1080" y="270" width="56" height="90" rx="10" fill="#7f8c6a"/>
  <circle cx="1108" cy="250" r="44" fill="#93a37a"/>
`);

/** The new hero: two people reviewing a change together. */
export const TEAM = svg(`
  <rect width="${W}" height="${H}" fill="#9fe3d3"/>
  <circle cx="980" cy="120" r="80" fill="#f6e7a6"/>
  <rect x="0" y="470" width="${W}" height="160" fill="#5fbfa8"/>
  ${person(400, 230, "#e8b18f", "#1f6f8b")}
  ${person(800, 220, "#a8735a", "#f26b5b")}
  <rect x="300" y="420" width="600" height="26" rx="8" fill="#245c55"/>
  <rect x="470" y="300" width="260" height="130" rx="10" fill="#17312f"/>
  <rect x="490" y="320" width="150" height="12" rx="6" fill="#f26b5b"/>
  <rect x="490" y="344" width="200" height="12" rx="6" fill="#7fd3f0"/>
  <rect x="490" y="368" width="120" height="12" rx="6" fill="#7fd3f0"/>
  <rect x="490" y="392" width="170" height="12" rx="6" fill="#5c7f7b"/>
`);

/** The blog cover: its subject on the far left, a desk on the right. */
export const COVER = svg(`
  <rect width="${W}" height="${H}" fill="#f4d58d"/>
  <rect x="0" y="480" width="${W}" height="150" fill="#e3b95f"/>
  <rect x="700" y="80" width="420" height="250" rx="10" fill="#fbe7b5"/>
  <rect x="740" y="120" width="160" height="16" rx="8" fill="#d99a3c"/>
  <rect x="740" y="152" width="300" height="16" rx="8" fill="#e8c27a"/>
  <rect x="740" y="184" width="240" height="16" rx="8" fill="#e8c27a"/>
  ${person(230, 250, "#c98b6b", "#3d5a80")}
  <rect x="640" y="430" width="480" height="24" rx="6" fill="#8a5a2b"/>
  <rect x="820" y="330" width="180" height="104" rx="8" fill="#2f2a26"/>
  <rect x="836" y="346" width="148" height="72" rx="4" fill="#9cc5d6"/>
`);

/** The assistant feature: a short conversation. */
export const ASSISTANT = svg(`
  <rect width="${W}" height="${H}" fill="#2a2540"/>
  <rect x="180" y="110" width="520" height="110" rx="28" fill="#4b4470"/>
  <rect x="220" y="148" width="360" height="16" rx="8" fill="#b9b1e6"/>
  <rect x="220" y="178" width="260" height="16" rx="8" fill="#8e86c4"/>
  <rect x="480" y="260" width="540" height="150" rx="28" fill="#7fd3f0"/>
  <rect x="520" y="298" width="300" height="16" rx="8" fill="#17465a"/>
  <rect x="520" y="328" width="420" height="16" rx="8" fill="#2a6c86"/>
  <rect x="520" y="358" width="200" height="16" rx="8" fill="#2a6c86"/>
  <rect x="180" y="450" width="380" height="80" rx="24" fill="#4b4470"/>
  <rect x="220" y="482" width="240" height="16" rx="8" fill="#b9b1e6"/>
`);
