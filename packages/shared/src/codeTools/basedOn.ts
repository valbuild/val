import { Internal } from "@valbuild/core";

/*
 * What a staging was made from, for content to check under its lock
 * (valbuild/home `FilesBody.basedOn`): a path someone else staged or saved
 * since is refused (`file-moved`), not overwritten. One implementation: the
 * Studio's snapshot (`projectSnapshot.ts` in `@valbuild/ui`) and the app's
 * MCP code tools (`@valbuild/mcp`) both send it.
 */

/**
 * What a staging of `paths` was made from, as content checks it
 * (valbuild/home `FilesBody.basedOn`): each path's own text, by
 * {@link stagedTextSha}, or `null` where the proposal has none of its own --
 * a delete included, which content holds without a text.
 */
export function basedOnOf(
  own: Record<string, string | null>,
  paths: string[],
): Record<string, string | null> {
  return Object.fromEntries(
    paths.map((path) => {
      const text = own[path];
      return [path, typeof text === "string" ? stagedTextSha(text) : null];
    }),
  );
}

/**
 * How content names a file's text (valbuild/home `blobSha`): sha256 of its
 * JSON. Computed here in JavaScript, not with `crypto.subtle`, which an
 * insecure context does not have.
 */
export function stagedTextSha(text: string): string {
  return Internal.getSHA256Hash(new TextEncoder().encode(JSON.stringify(text)));
}
