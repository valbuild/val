/**
 * The host part may carry a `/_val` prefix: a ref served by the platform
 * loader names `https://www.acme.no/_val/file/…`, because a customer's site
 * can have a `/file/…` route of its own. The prefix is part of `remoteHost`,
 * so `createRemoteRef(remoteHost, …)` writes it back unchanged. See valbuild/home
 * `docs/remote-files-on-platform.md`, "The ref".
 */
const RegEx =
  /^(https?:\/\/[^/]+(?:\/_val)?)\/file\/p\/([^/]+)\/b\/([^/]+)\/v\/([^/]+)\/h\/([^/]+)\/f\/([^/]+)\/p\/(.+)$/;

export function splitRemoteRef(ref: string):
  | {
      status: "success";
      remoteHost: string;
      bucket: string;
      projectId: string;
      version: string;
      validationHash: string;
      fileHash: string;
      filePath: `public/${string}`;
    }
  | {
      status: "error";
      error: string;
    } {
  if (ref[0] === "/") {
    return {
      status: "error",
      error: "Not a remote ref: " + ref,
    };
  }
  const match = ref.match(RegEx);
  if (!match) {
    return {
      status: "error",
      error: "Invalid remote ref: " + ref,
    };
  }
  if (match[7].indexOf("public/") !== 0) {
    return {
      status: "error",
      error: "Invalid remote ref: " + ref,
    };
  }
  if (
    match[7].split("/").some((segment) => segment === "." || segment === "..")
  ) {
    return {
      status: "error",
      error: "Invalid remote ref: " + ref,
    };
  }

  return {
    status: "success",
    remoteHost: match[1],
    projectId: match[2],
    bucket: match[3],
    version: match[4],
    validationHash: match[5],
    fileHash: match[6],
    filePath: match[7] as `public/${string}`,
  };
}

/**
 * Where the bytes of a remote file are kept while they are still in a
 * pending patch: the file path the ref names (`/public/val/hero.png`), not the
 * ref itself.
 *
 * A remote ref is a URL that encodes a file path, and every patch file store
 * keys files by path -- the Studio's upload sends them there, and
 * `/api/val/files` and a publish read them back from there. So anything that
 * stores or reads a remote file's pending bytes asks for this, and a patch's
 * `file` op, which names the ref, is looked up by the ref and read by this.
 * Asking by the ref finds nothing: that was the Validate page reporting every
 * file a Fix had just uploaded as missing from its own change.
 *
 * `null` for something that is not a valid remote ref.
 */
export function pendingRemoteFilePath(ref: string): `/public/${string}` | null {
  const split = splitRemoteRef(ref);
  return split.status === "success" ? `/${split.filePath}` : null;
}
