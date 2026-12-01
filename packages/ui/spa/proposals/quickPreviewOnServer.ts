import type { QuickPreviewFiles } from "@valbuild/shared/internal";
import { ProposalsApiError, type ProposalsClient } from "./proposalsClient";
import type { ServerOff } from "./serverOff";

/** What a quick preview on Val Build came to, short of it being off. */
export type QuickPreviewOutcome =
  | {
      status: "built";
      files: QuickPreviewFiles;
      /** What the proposal's files were staged as: the build is of these. */
      inputs: string | null;
    }
  | {
      status: "failed";
      message: string;
      /**
       * What it failed on, when that was a refused or unanswered request:
       * for whoever tells causes apart, as the assistant's tools do.
       */
      cause?: unknown;
    };

/**
 * A quick preview made by Val Build (valbuild/home
 * `docs/plans/server-builds.md`, "Quick preview on Val Build"): the
 * proposal's staged files built there exactly as its Build builds them, and
 * the browser half of that build handed back for the page's worker. Nothing
 * is bundled here, so the page needs no cross-origin isolation and opens no
 * builder tab, and a Build of the same files afterwards is the same build.
 *
 * `off` for a project Val Build does not build, which content says with
 * `server-builds-off`, and which content from before quick previews were
 * made there says with a 404.
 */
export async function quickPreviewOnServer(
  name: string,
  client: {
    /** The proposal: what is staged in it is what is previewed. */
    get(name: string): Promise<{ staged?: { inputs: string | null } }>;
    quickPreview: ProposalsClient["quickPreview"];
  },
  onStep: (label: string) => void,
  /**
   * The staged inputs, when whoever asks already knows them -- the staging
   * that made them answered with them -- so the proposal is not read again
   * to learn what was just said. Val Build refuses inputs that are not the
   * proposal's any more, so knowing them a moment late costs a failed
   * preview, never a wrong one.
   */
  known?: string,
): Promise<QuickPreviewOutcome | ServerOff> {
  let inputs: string | null;
  if (known !== undefined) {
    inputs = known;
  } else {
    onStep("Reading the proposal");
    try {
      inputs = (await client.get(name)).staged?.inputs ?? null;
    } catch (error) {
      return { status: "failed", message: messageOf(error), cause: error };
    }
  }
  if (inputs === null) {
    return {
      status: "failed",
      message:
        "Nothing is staged in this proposal, so there is nothing to preview.",
    };
  }
  onStep("Building on Val Build");
  try {
    const answer = await client.quickPreview(name, inputs);
    return { status: "built", files: answer.files, inputs: answer.inputs };
  } catch (error) {
    if (quickPreviewOff(error)) return { status: "off" };
    return { status: "failed", message: messageOf(error), cause: error };
  }
}

function quickPreviewOff(error: unknown): boolean {
  if (!(error instanceof ProposalsApiError)) return false;
  if (error.status === 404) return routeMissing(error.body);
  if (error.status !== 409) return false;
  const details = detailsOf(error.body);
  return (
    typeof details === "object" &&
    details !== null &&
    "code" in details &&
    details.code === "server-builds-off"
  );
}

/**
 * Content that has no such route: its catch-all answers 404 with "No route
 * found for ..." in `details`, as JSON, and Val's server passes it on. A 404
 * for a proposal content does not have says something else, and is not this.
 */
function routeMissing(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return true;
  const details = detailsOf(body);
  return typeof details === "string" && details.startsWith("No route found");
}

function detailsOf(body: unknown): unknown {
  return typeof body === "object" && body !== null && "details" in body
    ? body.details
    : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
