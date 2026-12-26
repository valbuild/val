/** The post a link is to, on x.com or the older twitter.com. */
export function postOf(link: string): { id: string; url: string } | null {
  const [, handle, id] =
    /(?:x|twitter)\.com\/(\w{1,20})\/status\/(\d+)/.exec(link) ?? [];
  return handle && id
    ? { id, url: `https://x.com/${handle}/status/${id}` }
    : null;
}

/** A post of the fake X's: see `../mock`. */
export const isDemo = (url: string) => url.includes("/fjordceramics_demo/");

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
};

/** What the post says, out of the markup X answers with. */
export function textOfPost(html: string): string {
  const [, body = ""] = /<p\b[^>]*>([\s\S]*?)<\/p>/.exec(html) ?? [];
  return withoutEntities(
    body.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, ""),
  ).trim();
}

/** X escapes `&`, `<` and `>` in a post's text, in both of its answers. */
export function withoutEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name] ?? whole;
    const hex = name[1]?.toLowerCase() === "x";
    const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
