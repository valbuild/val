/**
 * Copy to the clipboard, in an insecure context too.
 *
 * `navigator.clipboard` is secure-context only, exactly like
 * `crypto.randomUUID` ({@link ./randomUUID.ts}) — so a Studio opened over plain
 * http on a LAN address (`http://172.23.135.172:3000` from a browser outside
 * WSL is the one that keeps happening) has no `navigator.clipboard` at all, and
 * reaching straight for `.writeText` throws rather than failing to copy.
 *
 * `document.execCommand("copy")` is deprecated and works everywhere, which is
 * the whole reason to keep it as the fallback. The textarea goes on
 * `document.body` rather than into the Studio's shadow root because the
 * selection APIs `execCommand` reads are the document's.
 *
 * Answers whether it was copied: a browser can refuse either way, and a
 * "Copied" said then is not true.
 */
export function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    return Promise.resolve(navigator.clipboard.writeText(text)).then(
      () => true,
      () => false,
    );
  }
  return Promise.resolve(copyBySelecting(text));
}

function copyBySelecting(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  // Off-screen rather than hidden: `execCommand` will not copy from an element
  // that is not rendered.
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-1000px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
}
