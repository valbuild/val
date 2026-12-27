import type { PatchId } from "@valbuild/core";
import { problemOfBody, type ValClient } from "@valbuild/shared/internal";
import type { PublishOutcome, PublishPatches } from "../PublishSeam";

/**
 * `POST /save`, as the Studio sends it.
 *
 * Its own function, with {@link publishOutcomeOf} beside it, so a test can
 * drive the Studio's request and its reading of the answer through the real
 * client with only `fetch` faked.
 */
export function requestSave(
  client: ValClient,
  { patchIds, message, expectedHeadCommitSha }: Parameters<PublishPatches>[0],
) {
  return client("/save", "POST", {
    body: {
      message,
      patchIds,
      // The world this publish was decided against. A 409 comes back when
      // somebody else has published since.
      ...(expectedHeadCommitSha !== undefined ? { expectedHeadCommitSha } : {}),
    },
  });
}

export type SaveResponse = Awaited<ReturnType<typeof requestSave>>;

/**
 * What a `/save` answer means to the Studio.
 *
 * The failure shapes are kept apart because they demand different things. A
 * 409 is someone else committing first — retry once caught up. A 400 names the
 * patches that cannot be applied, and carrying them per id is the only way a
 * TS-AST-only failure ever reaches an editor: the client applies patches to
 * evaluated JSON and cannot see those at all. A 400 with a `problem` is none
 * of the changes' fault: Val Build explained what is wrong (it cannot read the
 * repository, say) and where that is fixed.
 */
export function publishOutcomeOf(res: SaveResponse): PublishOutcome {
  if (res.status === null) {
    return {
      status: "network-error",
      message: "message" in res.json ? res.json.message : "Network error",
    };
  }
  if (res.status === 200) {
    // `removed` is what the save threw away to be able to write anything at
    // all — fs mode only, and empty on the happy path.
    return {
      status: "published",
      commitSha: res.json.commitSha,
      ...(res.json.sourceFiles !== undefined
        ? { sourceFiles: res.json.sourceFiles }
        : {}),
      ...(res.json.binaryFiles !== undefined
        ? { binaryFiles: res.json.binaryFiles }
        : {}),
      ...(res.json.binaryFilesUnread !== undefined
        ? { binaryFilesUnread: res.json.binaryFilesUnread }
        : {}),
      ...(res.json.branch !== undefined ? { branch: res.json.branch } : {}),
      removed: res.json.removed,
      ...(res.json.externalPublished !== undefined
        ? { externalPublished: res.json.externalPublished }
        : {}),
      ...(res.json.kept !== undefined ? { kept: res.json.kept } : {}),
      ...(res.json.headVersion !== undefined
        ? { headVersion: res.json.headVersion }
        : {}),
    };
  }
  if (res.status === 409) {
    // Two different refusals share the status. `headMoved` is the server
    // saying somebody published while this was being decided; the bare one
    // is git refusing the commit itself.
    if ("headMoved" in res.json) {
      return { status: "head-moved", message: res.json.message };
    }
    return { status: "not-fast-forward", message: res.json.message };
  }
  // Parsed here rather than trusted from the union: `ValClient` validates
  // the body against the whole union and hands it on as sent, so a body
  // with a malformed `problem` (`null`, say) passes as the bare
  // `{ message }` arm with the bad field still on it.
  const problem = res.status === 400 ? problemOfBody(res.json) : null;
  if (problem !== null) {
    // Not a change's fault, so not `patch-errors`: recording it against
    // the patches would hold every one of them back for good, when what
    // is needed is the fix the problem names and then the same publish.
    return { status: "problem", problem };
  }
  if (res.status === 400) {
    const errors: Record<PatchId, string> = {};
    const details = "details" in res.json ? res.json.details : undefined;
    if (Array.isArray(details)) {
      for (const detail of details) {
        if (
          typeof detail === "object" &&
          detail !== null &&
          "patchId" in detail &&
          "message" in detail
        ) {
          errors[detail.patchId as PatchId] = String(detail.message);
        }
      }
    } else if (
      typeof details === "object" &&
      details !== null &&
      "unappliablePatches" in details &&
      details.unappliablePatches !== undefined
    ) {
      /*
       * The shape `prepare` actually reports, and the one that was being
       * dropped on the floor.
       *
       * This only read the array form, so every per-patch error from a
       * refused commit arrived as `{}` — the studio could say "Failed to
       * publish" and nothing else, and the gate that is supposed to stop
       * retrying a patch that can never apply never saw one.
       */
      for (const [patchId, failure] of Object.entries(
        details.unappliablePatches,
      )) {
        errors[patchId as PatchId] = failure.message;
      }
    }
    return { status: "patch-errors", message: res.json.message, errors };
  }
  return {
    status: "error",
    message:
      "message" in res.json
        ? res.json.message
        : `POST /save failed with status ${res.status}`,
  };
}
