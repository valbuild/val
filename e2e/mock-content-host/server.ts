/**
 * A fake content.val.build, for the tests that cannot run without one.
 *
 * ## Why this exists
 *
 * Everything else in `e2e/` drives the Studio in `fs` mode, where the "content
 * host" is a directory on disk. That covers the editing surface, but it leaves a
 * whole half of the product untested: in `http` mode (what a deployed app runs)
 * `ValOpsHttp` is the only thing between the Studio and the content service, a
 * publish becomes a git commit through an HTTP call, patches are marked applied
 * rather than deleted, and deployment and build progress arrive over a WebSocket
 * the browser opens itself. None of that has a filesystem equivalent, so none of
 * it was covered.
 *
 * So: an in-memory content service, faithful to the wire protocol
 * `packages/server/src/ValOpsHttp.ts` speaks, plus a `/__test__` control plane
 * that lets a test say "a deployment just started" or "someone pushed a commit"
 * — the two events the Studio reacts to that no editor action can produce.
 *
 * ## Why a separate process rather than request interception
 *
 * `page.route` cannot see any of this. The `ValOpsHttp` calls are made by the
 * Next server, in its own process; only the direct file upload and the WebSocket
 * are made by the browser. Intercepting in the page would mock two endpoints out
 * of thirteen and leave the interesting ones untouched.
 *
 * ## Who calls what
 *
 * Next (`Authorization: Bearer <apiKey>`):
 *   GET    /v1/{project}/applicable/patches         (+ `liveBuild`, `relative_to=live`: S26)
 *   GET    /v1/{project}/chain/version               (the chain version alone: phase 6's head)
 *   POST   /v1/{project}/patches
 *   DELETE /v1/{project}/patches
 *   GET    /v1/{project}/patches/{patchId}/files      (metadata)
 *   PUT    /v1/{project}/files                        (read repo + patch files)
 *   POST   /v1/{project}/commit
 *   POST   /v1/{project}/commit-summary
 *   POST   /v1/{project}/presigned-auth-nonce
 *   POST   /v1/{project}/websocket/nonces
 *   GET    /v1/{project}/settings
 *   GET    /v1/{project}/profiles
 *   POST   /v1/{project}/ai/initialize
 *   GET    /v1/{project}/ai/sessions
 *   PATCH  /v1/{project}/ai/sessions/{sessionId}
 *   GET    /v1/{project}/ai/sessions/{sessionId}/messages
 *   GET    /v1/{project}/ai/sessions/{sessionId}/transcript
 *   POST   /v1/{project}/patches/{patchId}/files/from-session-file
 *   GET    /v1/{project}/ai/images                    (fs mode mirrors the bytes)
 *   GET    /v1/{project}/commits                      (history: a branch's commits)
 *   GET    /v1/{project}/commits/{sha}/patches        (history: the ops behind one)
 *   GET    /v1/{project}/commits/{sha}/modules        (history: each module's data + schema)
 *   GET    /v1/{project}/commits/{sha}/affected-files (history: what it touched)
 *   GET    /v1/{project}/commits/{sha}/file           (history: one file's bytes then)
 *
 * Next, with a publish token (`POST /v1/{project}/publish-token`):
 *   GET    /v1/project-source                         (by version: `ETag`, 304)
 *   ...    /v1/publish-requests, /v1/publish-jobs, /v1/ci-runs
 *
 * The browser, cross-origin, with `x-val-auth-nonce`:
 *   POST   /v1/{project}/patches/{patchId}/files      (the bytes of an upload)
 *   POST   /v1/{project}/ai/images                    (an image attached in the chat)
 *   WS     /ws                                        (patches, commits, deployments)
 *   WS     /v1/{project}/ai/connect                   (the assistant)
 *
 * ## The assistant
 *
 * The AI half of the protocol is here too, and it is scripted rather than
 * modelled: a test says "this turn calls create_patch with these arguments", the
 * mock plays that over the assistant socket, and the Studio's own tool handlers
 * do the rest. That is the point — the tools are the product surface, the model
 * is not, and a real model would make the assertions non-deterministic without
 * covering a single line more. See `#region ai`.
 *
 * The model is scripted, but the service's rules for a turn are not: one turn
 * at a time in a chat (a second prompt is refused with `session_busy`), and a
 * turn ends only when it is answered, stopped with `ai_cancel`, or its socket
 * closes. A Studio that loses track of its own turn is stuck against the
 * service, so it has to be stuck here too (`RunningTurn`,
 * `e2e/proposal/chatTurnContinued.spec.ts`).
 *
 * ## What it deliberately does not do
 *
 * No git. A commit records the source text it was handed in an overlay that
 * `PUT /files` reads back, which is enough for a second publish to see the first
 * one's result. The Studio's own sources still come from the modules the Next
 * process imported at startup, exactly as in production between a commit and the
 * deploy that follows it — so after a publish the page shows the pre-publish
 * value until something reloads it. That divergence is real, not an artifact.
 *
 * History is the one place the mock does remember the past. Every commit made
 * through `POST /commit` snapshots the overlay as it stood after that commit and
 * records the same archive `home` writes to object storage — the ops, the
 * pre-commit `.val.ts` text, the affected files — so the `/commits/*` routes can
 * answer for a commit made several commits ago. See `#region history`.
 *
 * No auth flow. `http` mode rejects any request without a session, so the tests
 * mint the `val_session` cookie directly (see `e2e/httpMode.ts`). Login has its
 * own coverage and is not what these tests are for.
 */
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import {
  CODE_READ_TOOLS,
  createDirectoryInstructionsGiven,
  runCodeReadTool,
  type DirectoryInstructionsGiven,
} from "../../packages/shared/src/codeTools";
import { proposalProject } from "../../packages/shared/src/publish/proposalProject";

// #region config

const PORT = Number(process.env.MOCK_CONTENT_PORT ?? 4567);
const API_KEY = process.env.MOCK_CONTENT_API_KEY ?? "mock-api-key";
const PROJECT =
  process.env.MOCK_CONTENT_PROJECT ?? "valbuild/val-examples-next";
const PUBLIC_PROJECT_ID =
  process.env.MOCK_CONTENT_PUBLIC_PROJECT_ID ?? "mockproj";
/** Where the repo is on disk, so `location: "repo"` reads can be served. */
const REPO_ROOT = process.env.MOCK_CONTENT_REPO_ROOT ?? process.cwd();
/**
 * The project's own branch, as `home` keeps it: a column on the project.
 *
 * Here because the publisher stopped asserting one. Every route that used to
 * require `branch` now falls back to this when the caller does not say, which
 * is what the real service does with `val_projects.branch` -- and what lets a
 * build with no repository, which bakes no branch, publish at all.
 */
const PROJECT_BRANCH = process.env.MOCK_CONTENT_BRANCH ?? "main";

/**
 * Whether this project's commits are mirrored into a repository.
 *
 * Set by `playwright.config.ts` from the same `VAL_E2E_MANAGED` switch that
 * decides whether the app is given a `VAL_GIT_COMMIT`, so the two halves cannot
 * describe different projects. `connected` by default because that is what the
 * default run builds: an app with a commit baked in.
 *
 * Read once rather than per request -- it is a property of the project, and a
 * mock that could change it mid-run would be modelling something the real
 * service cannot do without a deploy. The one exception is between projects:
 * the scenarios run one mock for many worlds, and a world with no repository
 * is a managed project (`POST /__test__/source-mode`, undone by a reset).
 */
const DEFAULT_SOURCE_MODE: "managed" | "connected" =
  process.env.MOCK_CONTENT_SOURCE_MODE === "managed" ? "managed" : "connected";
let SOURCE_MODE = DEFAULT_SOURCE_MODE;

/**
 * The people who can be editing.
 *
 * Fixed rather than generated: a test asserts on the name shown next to a
 * change, and the profile id is also the `sub` of the session cookie it mints,
 * so both ends have to agree on the list.
 */
const PROFILES = [
  {
    profileId: "profile-ada",
    fullName: "Ada Lovelace",
    email: "ada@example.com",
    avatar: null,
  },
  {
    profileId: "profile-linus",
    fullName: "Linus Pauling",
    email: "linus@example.com",
    avatar: null,
  },
] as const;

/**
 * What members asked each other for (`POST /v1/studio/.../requests`), kept
 * as Val Build keeps them (valbuild/home `studio/routes.ts`): listed to the
 * person who asked and the people asked, answered by them. Emptied on reset.
 */
type StudioRequestRow = {
  id: string;
  kind: string;
  title: string;
  message: string;
  link: { label: string; path: string };
  want: unknown;
  status: "open" | "granted" | "declined" | "withdrawn";
  createdAt: string;
  resolvedAt: string | null;
  requester: string;
  recipients: string[];
};
let studioRequests: StudioRequestRow[] = [];

/**
 * Who is calling, from the bearer the admin proxy forwards: the session's
 * Val Build token, which the tests mint as `mock-val-build-token:<profile>`
 * (`e2e/http/httpMode.ts`). Null for anyone else.
 */
function callerOf(req: IncomingMessage): string | null {
  const auth = req.headers["authorization"];
  const match =
    typeof auth === "string"
      ? /^Bearer mock-val-build-token:(.+)$/.exec(auth)
      : null;
  const profileId = match?.[1];
  return PROFILES.some((profile) => profile.profileId === profileId)
    ? (profileId ?? null)
    : null;
}

function personOf(profileId: string): { profileId: string; name: string } {
  const profile = PROFILES.find((each) => each.profileId === profileId);
  return { profileId, name: profile?.fullName ?? profileId };
}

// #endregion

// #region state

type MockPatchFile = {
  /**
   * The file's BYTES.
   *
   * Not a data URL, which is what this held until the content service stopped
   * storing one. That mattered here for a reason worth keeping in view: the
   * service answers `PUT /files` with plain base64 for BOTH locations now,
   * where it used to answer a data URL for `patch` files and plain base64 for
   * `repo` ones - two encodings in one field, told apart only by which branch
   * produced them. Storing bytes is what makes the two branches agree.
   *
   * The upload endpoint still ACCEPTS a data URL, because that is what the
   * browser produces and what published clients send; it is decoded on arrival,
   * exactly as the real service does.
   */
  bytes: Buffer;
  mimeType: string;
  type: "file" | "image";
  metadata: unknown;
  remote: boolean;
  /**
   * How the bytes got here: uploaded by the browser, or moved from an image
   * attached in the AI chat (`from-session-file`), which is a pointer in
   * production and must stay one -- a test tells the two apart by this.
   */
  source: "upload" | "session-file";
};

type MockPatch = {
  patchId: string;
  path: string;
  patch: unknown;
  authorId: string | null;
  /** The assistant chat that wrote it, as `POST /patches` said. */
  sessionId: string | null;
  baseSha: string;
  createdAt: string;
  parentPatchId: string | null;
  /** Set by a commit. The client reads this as `appliedAt`. */
  applied: { commitSha: string } | null;
  /**
   * The branch the patch is on: the project's, or a proposal's
   * (`val/p/<name>`). `home` keys its chains by branch, so a proposal's
   * patches are a chain of their own, never on the site until a merge.
   */
  branch: string;
  /**
   * Which @valbuild/core wrote the ops. `home` records it on every row and
   * hands it back from `/commits/{sha}/patches`, where the history reader uses
   * it to refuse replaying ops from a version known to replay wrongly.
   */
  coreVersion: string;
};

/** A file as the overlay holds it. `null` is a file a commit deleted. */
type OverlayValue = { encoding: "utf8" | "base64"; value: string } | null;

/**
 * What one commit touched, as `home`'s archive describes it.
 *
 * `gitPath` is repo-relative with no leading slash (`examples/next/content/x.val.ts`),
 * because that is what a git tree entry is called and what the history reader
 * hands back to `/commits/{sha}/file`.
 */
type MockAffectedFile =
  | {
      kind: "module-source" | "json-entry" | "binary";
      gitPath: string;
      change: "added" | "modified" | "deleted";
    }
  | {
      kind: "remote-binary";
      ref: string;
      change: "added" | "modified" | "deleted";
    };

/**
 * Everything about a commit that git would not hold — `home`'s
 * `CommitArchiveV1`, minus the fields only its own storage needs.
 *
 * Recorded at commit time from the same request the overlay is written from.
 * The patch records are COPIED here rather than looked up later, because the
 * ops are what the archive exists to preserve: in `home` the row loses them
 * the moment the archive is written.
 */
type MockCommitArchive = {
  commitSha: string;
  parentCommitSha: string;
  baseSha: string;
  /** 1-based position in `state.commits`; what `home` calls `seq_num`. */
  seqNum: number;
  patches: MockPatch[];
  /**
   * Each `.val.ts` this commit changed: its Source AFTER the commit, as data,
   * and the serialized schema it was written under — exactly what the client
   * sent as `modules`. `source: null` is a module the commit deleted.
   *
   * Held as values rather than as `home`'s content hashes, because the mock has
   * no blob store to point into; the hashes it reports are computed from these
   * the same way `home`'s `blobSha` computes them.
   */
  modules: Record<string, { source: unknown; schema: unknown }>;
  affectedFiles: MockAffectedFile[];
};

type MockCommit = {
  commitSha: string;
  clientCommitSha: string;
  parentCommitSha: string;
  commitMessage: string | null;
  branch: string;
  creator: string;
  createdAt: string;
};

/** Where a press of Publish is: `PublishRequestStatus` in `@valbuild/shared`. */
type MockPublishRequestStatus =
  | { kind: "queued" }
  | { kind: "publishing" }
  | { kind: "live"; commit: string }
  | {
      kind: "failed";
      message: string;
      actions: ("try-again" | "discard" | "re-run-build")[];
      job: string;
    }
  | { kind: "cancelled" }
  | { kind: "nothing-to-publish" };

type MockPublishRequest = {
  requestId: string;
  status: MockPublishRequestStatus;
  /** The job carrying it, once one does. */
  jobId: string | null;
};

type MockPublishJob = {
  id: string;
  /** The tab holding it, which is the only one whose reports count. */
  tab: string;
  /** The step the tab runs next; null once it is the mock's (sealed, or failed). */
  step: "prepare" | "build" | "upload" | null;
  base: string;
  patches: string[];
  requestIds: string[];
  /** What the prepare was sent: what the seal records. */
  prepared: CommitBody | null;
  done: "sealed" | "failed" | "cancelled" | null;
};

type MockDeployment = {
  deploymentId: string;
  commitSha: string;
  deploymentState: string;
  createdAt: string;
  updatedAt: string;
};

/**
 * One image the browser attached in the chat, as the content service holds it.
 *
 * Keyed by an opaque `key` because that is the only handle the assistant ever
 * gets: the model is told the key, names it in a tool call, and the Studio asks
 * the content service to turn it into a patch file. Nothing in that chain sees
 * the bytes, which is exactly the part worth testing.
 */
type MockAiImage = {
  key: string;
  sessionId: string;
  data: Buffer;
  mimeType: string;
  width: number;
  height: number;
};

/**
 * What the scripted assistant does for one turn.
 *
 * A `tool` step sends an `ai_tool_call` and BLOCKS until the Studio answers with
 * the matching `ai_tool_result` — the same rule the real service follows, and the
 * reason a test can assert on what a tool returned rather than only on what the
 * UI drew.
 */
type AiScriptStep =
  | { type: "text"; text: string }
  | {
      type: "tool";
      name: string;
      arguments?: unknown;
      /** How long to wait for the result. `null` waits indefinitely. */
      timeoutMs?: number | null;
      /**
       * The Studio's first answer to this call never arrives: the tab ran it
       * and was closed (a reload) before its answer reached the service. The
       * call is then still waiting, and sent again to a Studio that
       * re-attaches, as `redelivered`.
       */
      loseAnswer?: boolean;
    }
  /**
   * An `ai_usage` report — sent only if the prompt asked for them
   * (`reportUsage`), as the real service does.
   */
  | { type: "usage"; outputTokens: number; estimated?: boolean }
  /** The model thinking between two steps: nothing is sent for `ms`. */
  | { type: "pause"; ms: number }
  /**
   * The model still working until the test says go on (`mock.aiRelease`): a
   * test that reloads or looks around in the middle of a turn does not have
   * to guess how long that takes.
   */
  | { type: "hold"; name: string };

type AiScript = {
  steps: AiScriptStep[];
  /** The assistant's closing message. */
  response?: string;
  /** The turn ends with this error (`ai_error`) in place of an answer. */
  fail?: string;
  /** The turn's exact output tokens, sent with `ai_response`. */
  outputTokens?: number;
};

/** A tool call the assistant made, and what the Studio answered. */
type RecordedToolCall = {
  name: string;
  arguments: unknown;
  result: unknown;
  isError: boolean;
  /** Played for a hidden prompt (the page check), not for the chat. */
  hidden: boolean;
  /** Run here, as the Studio let it (`serverTools`), not by the Studio. */
  onServer: boolean;
};

/** A prompt the Studio sent, flattened to the parts a test asserts on. */
type RecordedPrompt = {
  sessionId: string | null;
  text: string;
  imageKeys: string[];
  /**
   * A prompt the Studio sends for itself rather than for the chat: the page
   * check (`usePageCheckSession`) and the commit summary.
   */
  hidden: boolean;
  /**
   * The system prompt the Studio sent with it (`agents[0].systemPrompt`):
   * what the model was told before its first tool call, the project's map
   * and instructions in code mode included.
   */
  systemPrompt: string | null;
  /** The prompt's `phase` (free AI's model choice), if it sent one. */
  phase: string | null;
  /** `setup`: the first prompt of a conversation carried on from a setup. */
  setup: string | null;
  /** `continues`: the session a new one carries on, in that conversation. */
  continues: string | null;
  /** The tools the Studio lets the server run (`ai_prompt.serverTools`). */
  serverTools: string[];
  /** The names of the tools the prompt offered the model (`agents[0].tools`). */
  tools: string[];
};

/**
 * A setup on val.build (`mock.setup`), as content answers `ai_get_thread`
 * for it (val `docs/plans/onboarding-one-conversation-home.md`): the
 * setup without its spec, and the sessions that carried it on, linked as a
 * prompt with `setup` or `continues` creates them.
 */
type MockSetup = {
  id: string;
  /** What the person wrote on val.build. */
  brief: string;
  picture: { name: string; dataUrl: string } | null;
  summary: string;
  features: string[];
  /**
   * The setup model's background choices, as home sends them
   * (`types/src/setup/progress.ts`): passed through as given.
   */
  progress: unknown[];
  proposal: {
    name: string | null;
    status: "building" | "failed";
    reason?: string;
    removing: string[];
  } | null;
  segments: { phase: "code" | "content"; sessionId: string }[];
  /**
   * Setup mode (val `hooks/setupMode.ts`): the prompt card, and the first
   * version the Studio builds. Absent, as from content before it, for the
   * flow without setup mode. `ai_setup_update` moves them forward only.
   */
  card?: { closed: boolean };
  firstVersion?: { status: "building" | "ready"; proposal: string | null };
};

type MockAiSession = {
  id: string;
  name: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * The conversation so far, as `/ai/sessions/{id}/messages` reports it.
   *
   * Kept because reloading a conversation is a real feature and the studio uses
   * it for something a test can see: the assistant panel unmounts when it is
   * closed, so what is on screen after reopening it comes from HERE rather than
   * from anything the browser still held.
   */
  messages: {
    role: "user" | "assistant";
    content: string;
    /**
     * On a user message: the tools its turn called, as content keeps them
     * (`AIToolCallSummaries`): what a conversation carried to code mode
     * reads to know it still ends on the request (`continueHandoff.ts`).
     */
    toolCalls?: { toolCallId: string; name: string; isError: boolean }[];
  }[];
  /**
   * The chat as `/ai/sessions/{id}/transcript` reports it: what was asked and
   * what the assistant said and did, in the order it happened (valbuild/home
   * `ai/transcript.ts`, read from the chat's log). Written as home writes its
   * log: a step's text and calls with the round of tools after it, so text
   * streamed since the last round is not in it yet.
   */
  transcript: MockTranscriptEntry[];
  /** The next `seq` of {@link transcript}. */
  transcriptSeq: number;
};

/**
 * An entry of {@link MockAiSession.transcript}, as home sends it
 * (`AITranscriptEntry` in `@valbuild/shared`).
 */
type MockTranscriptEntry =
  | {
      kind: "user";
      seq: number;
      turnId: string;
      from: "person";
      messageId: string;
      content: string;
      authorId: null;
    }
  | {
      kind: "text";
      seq: number;
      turnId: string;
      iteration: number;
      text: string;
      partial: boolean;
    }
  | {
      kind: "tool_call";
      seq: number;
      turnId: string;
      iteration: number;
      toolCallId: string;
      name: string;
      arguments: unknown;
    }
  | {
      kind: "tool_result";
      seq: number;
      turnId: string;
      iteration: number;
      toolCallId: string;
      name: string;
      isError: boolean;
      output: string;
      truncated: false;
    }
  | {
      kind: "turn_ended";
      seq: number;
      turnId: string;
      reason: "done" | "cancelled" | "disconnected" | "error";
      outputTokens: number | null;
      elapsedMs: number;
    };

/** An entry without its `seq`, which the chat's log hands out. */
type MockTranscriptDraft = MockTranscriptEntry extends infer E
  ? E extends MockTranscriptEntry
    ? Omit<E, "seq">
    : never
  : never;

type State = {
  /** Insertion-ordered: this is the patch chain. */
  patches: Map<string, MockPatch>;
  /** Proposals, by name: see the proposals region. */
  proposals: Map<string, MockProposal>;
  /**
   * Whether this project has proposals turned on. OFF by default, as in
   * `home`, where every proposals route answers 404 until they are: a
   * Studio that finds them on offers to open one, which every spec but the
   * proposal ones was written without.
   */
  proposalsEnabled: boolean;
  /** The site's address, as home answers it beside the proposals (`production_url`). */
  siteUrl: string | null;
  /**
   * Code mode on the site (valbuild/home `docs/technical/proposals.md`, "Code
   * mode on the site"): which proposal `</>` on the site opens, and the address
   * the platform serves it at. `null` is a project that has it off.
   */
  siteCode: { proposal: string; address: string } | null;
  /**
   * Uploaded bytes, keyed by patch id and then by file path.
   *
   * Kept apart from the patch records because the client uploads a patch's files
   * BEFORE it saves the patch — so for a moment there are bytes belonging to a
   * patch that does not exist yet. Holding them inside the patch map meant
   * inventing a placeholder patch, and that placeholder then became the head of
   * the chain (so the real save was refused as a conflict) and was handed out by
   * `applicable/patches` with no ops (so `/save` crashed on it).
   */
  patchFiles: Map<string, Map<string, MockPatchFile>>;
  commits: MockCommit[];
  deployments: MockDeployment[];
  /**
   * Committed file content, layered over the working tree.
   *
   * `null` means the commit deleted the file. Read back by `PUT /files` with
   * `location: "repo"`, so a second publish prepares against the first one's
   * result rather than against whatever is on disk.
   *
   * The encoding travels with the value because a commit carries two different
   * kinds of file: source text, which arrives as a string, and image bytes, which
   * arrive as base64. Storing both as "a string" and reading both back as UTF-8
   * silently corrupts every byte outside ASCII — so the bytes are kept as base64
   * and only decoded on the way out.
   */
  repoOverlay: Map<string, OverlayValue>;
  /**
   * The overlay as it stood right after each commit, keyed by commit sha.
   *
   * What lets a file be read AT a commit rather than only at the head. A
   * snapshot is a copy of the whole overlay, which is fine here — the overlay
   * only ever holds what commits wrote, and a test makes a handful of them. A
   * key missing from a snapshot means no commit up to that point touched the
   * file, so the working tree is what it looked like.
   */
  snapshots: Map<string, Map<string, OverlayValue>>;
  /**
   * The archive `home` would have written for each commit, keyed by sha.
   *
   * Only commits made through `POST /commit` have one. A commit pushed through
   * the control plane deliberately has none: that is what a commit from before
   * archiving shipped looks like, and the history reader has to cope with it
   * (`hasArchive: false`, patches still readable, no pre-commit sources).
   */
  archives: Map<string, MockCommitArchive>;
  /** Bytes of files a commit moved out to remote storage, keyed by remote ref. */
  remoteFiles: Map<string, string>;
  /** Nonces handed out by `presigned-auth-nonce` and `websocket/nonces`. */
  nonces: Set<string>;
  /** The commit the mock considers current, i.e. what a new build would carry. */
  headCommitSha: string;
  /** Images attached in the chat, by the key the content service handed back. */
  aiImages: Map<string, MockAiImage>;
  /** Chat sessions, as `/ai/sessions` reports them. */
  aiSessions: Map<string, MockAiSession>;
  /**
   * The address a proposal is served at, where a test gave it one
   * (`mock.proposalAddress`): the proposal app's, so the Studio can go
   * there. Otherwise `null`, as home answers while one is being made.
   */
  proposalAddresses: Map<string, string>;
  /** Queued turns of the chat: one is consumed by each visible `ai_prompt`. */
  aiScripts: AiScript[];
  /**
   * Whether this server runs the Studio tools a prompt lets it
   * (`serverTools`, `MOCK_SERVER_TOOLS`). Off: it acts as a content server
   * from before them, and sends every call to the Studio.
   */
  aiServerTools: boolean;
  /**
   * Queued turns of the prompts the Studio sends for itself (`hidden: true`:
   * the page check, a commit summary), kept apart so they never take a turn
   * a test queued for the chat. G1 in `docs/handoff/code-mode-test-rig-plan.md`.
   */
  aiHiddenScripts: AiScript[];
  /** Every prompt the Studio has sent. */
  aiPrompts: RecordedPrompt[];
  /** Setups on val.build, by id: see {@link MockSetup}. */
  setups: Map<string, MockSetup>;
  /**
   * How many of the next `ai_setup_update`s never reach the service: not
   * kept, and not answered. What a socket that dropped, or a content server
   * restarting, looks like to the Studio.
   */
  setupUpdatesToLose: number;
  /**
   * The person's free AI, as `ai_get_credits` is answered: `null` for someone
   * who does not run on it.
   */
  credits: unknown;
  /** How long that answer takes. */
  creditsDelayMs: number;
  /**
   * Relay a chat's turns to every other Studio, as home does to those that
   * watch it (`ai_watched`), and answer a watch with whether one runs: see
   * `watchSession`.
   */
  relayTurns: boolean;
  /** The `hold`s a test has released, by name. */
  aiReleased: Set<string>;
  /**
   * The person's editing tour, as home keeps it on their account
   * (`ai_get_tour`, `ai_tour_update`); `false` for a content service that
   * does not know the messages, which answers them with an error.
   */
  tour: { state: "completed" | "dismissed"; at: string } | null | false;
  /** Every tool call played, with the Studio's answer. */
  aiToolCalls: RecordedToolCall[];
  /**
   * Refuse to start the assistant, so the studio runs out of attempts.
   *
   * The one AI failure a test cannot produce by asking for it: the studio tries
   * five times before it gives up and says so, and there is no editor action
   * that makes `/ai/initialize` fail.
   */
  aiOffline: boolean;
  /**
   * Whether `from-session-file` hands back each image's SHA-256, as home does
   * since it started to. Off is a content service that predates it, which the
   * Studio still has to name remote files against.
   */
  aiSessionSha256: boolean;
  /**
   * Whether this project publishes as JOBS (`project.publishJobs` on the
   * overlay). OFF by default: a connected project that commits is what every
   * other spec here was written against. See the publish jobs region.
   */
  publishJobsEnabled: boolean;
  /**
   * The next seal fails with this message instead, as content fails a job
   * whose step kept failing on the platform's side: "verify failed 3 times:
   * The canary could not be published (503)." Cleared once used.
   */
  failNextSeal: string | null;
  /** The next `POST /commit` is answered 500 with this, and records nothing. */
  failNextCommit: string | null;
  /**
   * Make the patch endpoints answer 500, as a content service that THROWS
   * does: `save` is `POST /patches`, `read` is `GET /applicable/patches`.
   *
   * What found it was `home`'s self-hosted engine answering a save with
   * `column "first_paid_at" does not exist`, and the Studio dropping the edit.
   * The body is the one `home`'s `sendResult` writes for an exception --
   * `message` the constant, the cause in `details` -- because that shape is
   * what the client has to keep the cause out of. Both off at `reset`.
   */
  failPatches: { save: boolean; read: boolean };
  /** Publish tokens minted by `/publish-token`: the publish API's credential. */
  publishTokens: Set<string>;
  /** Presses of Publish, by the request id the Studio minted. */
  publishRequests: Map<string, MockPublishRequest>;
  /** Publish jobs, by id. */
  publishJobs: Map<string, MockPublishJob>;
  /**
   * The files the project's live build was made from (`GET /v1/project-source`),
   * as the platform keeps them (`source:<project>`); `null`: never published.
   * Set by a test (`PUT /__test__/project-source`), as a publish would.
   */
  projectSource: Record<string, string> | null;
  /**
   * How long `GET /v1/project-source` takes to answer: a real project's
   * files are hundreds of KB read from storage, never instant.
   */
  projectSourceDelayMs: number;
  /**
   * How long `POST /v1/{project}/patches` takes before it stores a patch: a
   * slow save, so a test can reload the Studio while one is on its way.
   */
  patchSaveDelayMs: number;
  /**
   * Val Build's quick preview (`POST /proposals/:name/quick-preview`): `null`
   * while Val Build does not build this project, which is the default and
   * what every spec that builds in the tab expects. Turned on by a test
   * (`POST /__test__/quick-preview`), which also says how long one takes;
   * `made` is every one answered, with the staged inputs it was of.
   */
  /**
   * `fail`: what Val Build says when the staged code does not bundle --
   * every quick preview is refused with it.
   */
  quickPreview: { delayMs: number; fail: string | null } | null;
  quickPreviewsMade: { proposal: string; inputs: string }[];
  /**
   * Val Build's own build of a proposal (`POST /proposals/:name/build` with
   * `{ inputs }` and no `publishId`): `null` while Val Build does not build
   * this project, the default, so the Studio builds in the tab. Turned on by
   * a test (`POST /__test__/server-builds`), which says how long one takes;
   * `made` is every build it finished, with the staged inputs it was of.
   * Nothing is bundled: the address goes on serving the app it serves, and
   * the proposal says it is built, which is all the Studio's Build waits for.
   */
  /**
   * `fail`: what Val Build says when the staged code does not build --
   * every build fails with it, as content records a failed build on the
   * proposal (`serverBuild`).
   */
  serverBuild: { delayMs: number; fail: string | null } | null;
  serverBuildsMade: { proposal: string; inputs: string }[];
};

function emptyState(): State {
  return {
    quickPreview: null,
    quickPreviewsMade: [],
    serverBuild: null,
    serverBuildsMade: [],
    patches: new Map(),
    proposals: new Map(),
    proposalsEnabled: false,
    siteUrl: null,
    siteCode: null,
    patchFiles: new Map(),
    commits: [],
    deployments: [],
    repoOverlay: new Map(),
    snapshots: new Map(),
    archives: new Map(),
    remoteFiles: new Map(),
    nonces: new Set(),
    headCommitSha: process.env.MOCK_CONTENT_INITIAL_COMMIT ?? "mockcommit0",
    aiImages: new Map(),
    aiSessions: new Map(),
    aiScripts: [],
    aiServerTools: true,
    aiHiddenScripts: [],
    proposalAddresses: new Map(),
    aiPrompts: [],
    setups: new Map(),
    setupUpdatesToLose: 0,
    credits: null,
    creditsDelayMs: 0,
    relayTurns: false,
    aiReleased: new Set(),
    tour: null,
    aiToolCalls: [],
    aiOffline: false,
    aiSessionSha256: true,
    publishJobsEnabled: false,
    failNextSeal: null,
    failNextCommit: null,
    failPatches: { save: false, read: false },
    publishTokens: new Set(),
    publishRequests: new Map(),
    publishJobs: new Map(),
    projectSource: null,
    projectSourceDelayMs: 0,
    patchSaveDelayMs: 0,
  };
}

let state = emptyState();

/** Every subscribed browser. Written to by the control plane and by commits. */
const sockets = new Set<WebSocket>();
/** The branch each socket's chain messages are about, from its nonce. */
const socketBranch = new WeakMap<WebSocket, string>();
const socketBranchOfNonce = new Map<string, string>();
/** How many sockets have ever been accepted. Only ever increases. */
let socketsAccepted = 0;

/**
 * The `Origin` of the request each response belongs to.
 *
 * A side table rather than a property hung off the response, so that
 * `corsHeaders` can reflect the caller's origin back without a cast: the browser
 * sends credentials with its uploads, and `Access-Control-Allow-Origin: *` is not
 * allowed to be combined with `Allow-Credentials`.
 */
const requestOrigins = new WeakMap<ServerResponse, string>();

// #endregion

// #region helpers

function nowIso(): string {
  return new Date().toISOString();
}

function sha(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    ...corsHeaders(res),
  });
  res.end(payload);
}

/**
 * CORS, because the browser uploads patch files straight to this host.
 *
 * `x-val-auth-nonce` has to be allowed explicitly: it is not a CORS-safelisted
 * header, so without it the preflight fails and the upload never happens — and
 * what the Studio shows for that is a stuck progress bar, not an error.
 */
function corsHeaders(res: ServerResponse): Record<string, string> {
  const origin = requestOrigins.get(res);
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers":
      "content-type, authorization, x-val-pat, x-val-auth-nonce",
    "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS",
  };
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readBody(req: IncomingMessage): Promise<string> {
  return (await readRawBody(req)).toString("utf-8");
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T | undefined> {
  const raw = await readBody(req);
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/**
 * Whether a request is allowed to talk to the content service.
 *
 * Checked against the configured key rather than merely required to be present:
 * a wrongly wired `VAL_API_KEY` is a real failure mode, and one that otherwise
 * shows up as an empty patch list.
 */
function authorized(req: IncomingMessage): boolean {
  const auth = req.headers["authorization"];
  if (typeof auth === "string" && auth === `Bearer ${API_KEY}`) {
    return true;
  }
  if (typeof req.headers["x-val-pat"] === "string") {
    return true;
  }
  const nonce = req.headers["x-val-auth-nonce"];
  return typeof nonce === "string" && state.nonces.has(nonce);
}

/** The last patch in a branch's chain, which is what a new patch must name as parent. */
function headPatchId(branch: string = PROJECT_BRANCH): string | null {
  let last: string | null = null;
  for (const patch of state.patches.values()) {
    if (patch.branch === branch) last = patch.patchId;
  }
  return last;
}

/** A branch's chain, in order. */
function patchesOn(branch: string): MockPatch[] {
  return [...state.patches.values()].filter((patch) => patch.branch === branch);
}

/**
 * Tell every subscriber what the chain is now.
 *
 * The WHOLE chain, not the ids that just changed: `useStatus` handles a `patches`
 * message by REPLACING `stat.data.patches` with what the message carries, so
 * sending only the new id would announce that every other patch had vanished.
 * Anything that adds to or removes from the chain has to call this.
 */
/**
 * The chain versions, as `home` keeps them in `val_patch_chains`: ONE PER
 * BRANCH, bumped by every write and every delete on that branch, and reported
 * with its head -- and once by each deployment that goes live for it (see
 * {@link countDeploymentLive}). A branch nothing was written to has none, and
 * answers 0 (`readChainVersion` COALESCEs a missing row), never a 404.
 *
 * Each bump takes the next number of one counter for every branch
 * ({@link lastChainVersion}), so a branch's version only ever goes up --
 * across `/__test__/reset` too, as a real one would -- and moves exactly when
 * that branch does. `home`'s rows count separately; what Val relies on is the
 * same either way: per branch, monotonic, moving only when the branch does.
 */
const chainVersions = new Map<string, number>();
let lastChainVersion = 0;

/** A branch's chain version: 0 for a branch nothing was written to. */
function chainVersionOf(branch: string): number {
  return chainVersions.get(branch) ?? 0;
}

/** `branch`'s chain moved: its version goes up, and is returned. */
function bumpChainVersion(branch: string): number {
  lastChainVersion += 1;
  chainVersions.set(branch, lastChainVersion);
  return lastChainVersion;
}
/**
 * The deployments that moved a chain version ({@link chainVersions}), by branch and id, in the
 * order they were counted: `home`'s `val_chain_deployments`, which only a
 * deployment's first `success` inserts into. Each with the BUILD it names, as
 * `home` resolves one (`patches.liveBuild`): `build:<hash>` for a publish's
 * build (here: a deployment reported with `build`), `commit:<sha>` for a
 * GitHub deployment's commit. Emptied with the rest of the state on reset: a
 * test names its own deployments, and a project made afresh has counted none.
 */
let countedDeployments: Array<{
  key: string;
  branch: string;
  deployment: string;
  version: number;
  build: string;
}> = [];

/**
 * The base each build reported (`sources_sha` on `/applicable/patches`), by
 * the build it asked as: `home`'s `val_build_bases`. See {@link liveBuildOf}.
 */
let buildBases = new Map<string, string>();

/**
 * A deployment went live for `branch`: what `home`'s `writeDeployment` does
 * with a `success` (`patches.countDeploymentLive`). The chain version moves
 * once per deployment, however many times it is reported, with nothing in
 * the chain changed -- a new build's answers are newer than the last build's,
 * and the version is what orders answers (Val's `ProjectVersion.seq` in http
 * mode). Says whether it moved.
 */
function countDeploymentLive(
  branch: string,
  deploymentId: string,
  build: string,
): boolean {
  const key = `${branch}\0github:${deploymentId}`;
  if (countedDeployments.some((counted) => counted.key === key)) return false;
  const version = bumpChainVersion(branch);
  countedDeployments.push({
    key,
    branch,
    deployment: `github:${deploymentId}`,
    version,
    build,
  });
  return true;
}

/**
 * The build a caller asks as, as `home`'s `callerBuildOf` spells it: the
 * platform's build when it names one, else its commit; none on a proposal's
 * branch, whose builds are never counted on the site's chain.
 */
function callerBuildOf(url: URL, onProposal: boolean): string | null {
  if (onProposal) return null;
  const build = url.searchParams.get("build");
  if (build !== null) return `build:${build}`;
  const commit = url.searchParams.get("commit");
  return commit !== null ? `commit:${commit}` : null;
}

/**
 * `liveBuild` on `/applicable/patches`, as `home`'s `liveBuildFor` answers
 * it: the deployment counted last on `branch`, the base its build reported,
 * and whether `callerBuild` went live before it -- never for a build not
 * counted at all, which is the newest one answering before it was reported.
 */
function liveBuildOf(branch: string, callerBuild: string | null) {
  const counted = countedDeployments.filter((c) => c.branch === branch);
  const live = counted[counted.length - 1];
  if (live === undefined) return null;
  const callers =
    callerBuild === null || callerBuild === live.build
      ? []
      : counted.filter((c) => c.build === callerBuild);
  const callerVersion = callers[callers.length - 1]?.version;
  return {
    deployment: live.deployment,
    version: live.version,
    sourcesSha: buildBases.get(live.build) ?? null,
    callerIsPrevious:
      callerVersion !== undefined && callerVersion < live.version,
  };
}
/** The version each save made, so a retried save answers with its own. */
const versionOfPatch = new Map<string, number>();

function broadcastChain(branch: string = PROJECT_BRANCH): void {
  // To the sockets of that branch's Studios only: a nonce names its branch.
  const site = patchesOn(branch);
  broadcast(
    {
      type: "patches",
      patches: site.map((patch) => patch.patchId),
      // Beside the list, as `home` sends it. Here the two always agree — this
      // mock lists the whole chain — but a client that stopped reading the head
      // would fall back to the list and nothing here could tell.
      headPatchId: headPatchId(branch),
      headVersion: chainVersionOf(branch),
      // Which of them a publish has already applied, as `home` sends it.
      appliedPatches: site
        .filter((patch) => patch.applied !== null)
        .map((patch) => patch.patchId),
    },
    branch,
  );
}

/** To every socket, or to the sockets of one branch's Studios. */
function broadcast(message: unknown, branch?: string): void {
  const payload = JSON.stringify(message);
  for (const socket of sockets) {
    if (
      branch !== undefined &&
      (socketBranch.get(socket) ?? PROJECT_BRANCH) !== branch
    ) {
      continue;
    }
    if (socket.readyState === socket.OPEN) {
      socket.send(payload);
    }
  }
}

/**
 * The path inside a remote ref, or null if this is not one.
 *
 * The two ends of a remote upload disagree about keys, and the content service is
 * what reconciles them: the browser uploads bytes under the FILE PATH (the store
 * splits the ref before sending), while `prepare` describes the file to commit by
 * its full REF. So a commit that names
 * `https://remote.val.build/file/p/{project}/b/{bucket}/v/{version}/h/{hash}/f/{fileHash}/p/public/x/y.png`
 * has to find bytes stored under `/public/x/y.png`.
 *
 * The pattern mirrors `Internal.remote.splitRemoteRef`, duplicated rather than
 * imported because `@valbuild/core` is not resolvable from the repository root
 * and the mock is meant to run with nothing built.
 */
const REMOTE_REF =
  /^https?:\/\/[^/]+\/file\/p\/[^/]+\/b\/[^/]+\/v\/[^/]+\/h\/[^/]+\/f\/[^/]+\/p\/(public\/.+)$/;

function pathInRemoteRef(ref: string): string | null {
  const match = ref.match(REMOTE_REF);
  return match ? `/${match[1]}` : null;
}

/**
 * Read a repo file: the overlay if a commit wrote it, otherwise the working tree.
 *
 * `root` comes from the request (`val.config`'s `root`, e.g. `/examples/next`)
 * and `filePath` is module-relative, so the two have to be joined here rather
 * than baked into `REPO_ROOT`.
 *
 * AT `commitSha` when one is named, as home reads GitHub with `ref`: the
 * initial commit is the working tree, a commit this mock made is its
 * snapshot, and any other commit is not known. Reading the latest overlay
 * whatever was asked is what hid a publish that patched the BUILD's text
 * instead of the last published one (`e2e/http/publish.spec.ts`, "a second
 * change publishes on top of the first commit").
 */
async function readRepoFile(
  root: string,
  filePath: string,
  commitSha?: string,
): Promise<{ value: string } | { error: string }> {
  const key = path.posix.join(root || "/", filePath);
  let overlaid: OverlayValue | undefined;
  if (commitSha === undefined) {
    overlaid = state.repoOverlay.get(key);
  } else if (
    commitSha !== (process.env.MOCK_CONTENT_INITIAL_COMMIT ?? "mockcommit0")
  ) {
    const snapshot = state.snapshots.get(commitSha);
    if (!snapshot) {
      return {
        error: `File not found at commit ${commitSha}: either the commit is unknown to GitHub (not pushed?) or the file does not exist at it`,
      };
    }
    overlaid = snapshot.get(key);
  }
  if (overlaid !== undefined) {
    if (overlaid === null) {
      return { error: `File was deleted by a commit: ${key}` };
    }
    // A repo read answers with plain base64, whatever the value was stored as.
    return {
      value:
        overlaid.encoding === "base64"
          ? overlaid.value
          : Buffer.from(overlaid.value, "utf-8").toString("base64"),
    };
  }
  const onDisk = path.join(REPO_ROOT, key);
  try {
    const bytes = await readFile(onDisk);
    return { value: bytes.toString("base64") };
  } catch (err) {
    return {
      error: `Could not read ${key}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * A repo file as it was AT a commit, rather than at the head.
 *
 * `PUT /files` deliberately does not do this — it answers the latest overlay
 * whatever `commitSha` it is handed, because the app's own commit never moves
 * between deploys and a second publish has to prepare against the first one's
 * result (see {@link readRepoFile}). History is the one reader that means the
 * sha literally, so it gets its own lookup: the snapshot taken after that
 * commit, falling through to the working tree for files no commit ever touched.
 *
 * `gitPath` is repo-relative (`examples/next/content/x.val.ts`), with or without
 * a leading slash; the overlay keys carry one, so it is normalised here.
 */
async function readFileAtCommit(
  commitSha: string,
  gitPath: string,
): Promise<{ bytes: Buffer } | { status: 404; error: string }> {
  const key = "/" + gitPath.replace(/^\/+/, "");
  const initialCommit =
    process.env.MOCK_CONTENT_INITIAL_COMMIT ?? "mockcommit0";
  let overlaid: OverlayValue | undefined;
  if (commitSha === initialCommit) {
    // Nothing had been committed yet: the working tree IS that commit.
    overlaid = undefined;
  } else {
    const snapshot = state.snapshots.get(commitSha);
    if (!snapshot) {
      return {
        status: 404,
        error: `No commit ${commitSha} created by Val in this project`,
      };
    }
    overlaid = snapshot.get(key);
  }
  if (overlaid === null) {
    return {
      status: 404,
      error: `File was deleted by commit ${commitSha}: ${key}`,
    };
  }
  if (overlaid !== undefined) {
    return {
      bytes: Buffer.from(
        overlaid.value,
        overlaid.encoding === "base64" ? "base64" : "utf-8",
      ),
    };
  }
  try {
    return { bytes: await readFile(path.join(REPO_ROOT, key)) };
  } catch (err) {
    return {
      status: 404,
      error: `File not found at commit ${commitSha}: ${key} (${
        err instanceof Error ? err.message : String(err)
      })`,
    };
  }
}

/**
 * The content type for a file, from its extension.
 *
 * A short list rather than a dependency: the history file route exists so an
 * `<img>` can point at it, and these are the kinds of file a Val project puts
 * under `/public/val`.
 */
function mimeTypeOf(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const known: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    json: "application/json",
    txt: "text/plain",
    ts: "text/plain",
    js: "text/javascript",
  };
  return known[ext] ?? "application/octet-stream";
}

/**
 * What kind of file a git path is, the way `home`'s `classifyAffectedFile`
 * decides it: by suffix, and anything that is neither a module nor an entry is
 * a binary the history reader can only offer as bytes.
 */
function classifyAffectedFile(
  gitPath: string,
): "module-source" | "json-entry" | "binary" {
  if (gitPath.endsWith(".val.ts") || gitPath.endsWith(".val.js")) {
    return "module-source";
  }
  if (gitPath.endsWith(".val.json")) {
    return "json-entry";
  }
  return "binary";
}

// #endregion

// #region endpoints

type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) => Promise<void> | void;

/**
 * `GET /v1/{project}/chain/version`
 *
 * The branch's chain version alone -- the `headVersion` every
 * `applicable/patches` answer carries -- for "has the chain moved?" without
 * reading the chain (`ValOpsHttp.chainSeq`, the head of phase 6). As home's
 * `getChainVersion` answers it, from `readChainVersion`: the project's branch
 * when the caller names none, and 0 -- never a 404 -- for a branch nothing
 * was written to yet (a proposal just opened, a project nobody edited).
 */
const getChainVersion: Handler = (_req, res, url) => {
  const branch = url.searchParams.get("branch") ?? PROJECT_BRANCH;
  json(res, 200, { headVersion: chainVersionOf(branch) });
};

/**
 * `GET /v1/{project}/applicable/patches`
 *
 * The whole chain, in order, optionally filtered to `patch_id`s and optionally
 * without the ops. Commits and deployments ride along on the same response —
 * that is where `/stat` gets them from, and in turn where the Studio's
 * deployment banner comes from.
 */
/** What `home` answers when a handler throws. See `State.failPatches`. */
function answerInternalError(res: ServerResponse): void {
  json(res, 500, {
    statusCode: 500,
    message: "Internal Server Error",
    details: MOCK_INTERNAL_ERROR_DETAILS,
  });
}

/** The cause in that answer: the one from the incident. */
const MOCK_INTERNAL_ERROR_DETAILS = 'column "first_paid_at" does not exist';

const getApplicablePatches: Handler = (req, res, url) => {
  if (state.failPatches.read) {
    answerInternalError(res);
    return;
  }
  const requested = url.searchParams.getAll("patch_id");
  const excludeOps = url.searchParams.get("exclude_patch_ops") === "true";
  const wanted = requested.length > 0 ? new Set(requested) : null;
  /*
   * The caller's own base, reported (`sources_sha`), and whether it wants the
   * chain relative to the live build (`relative_to=live`): `home`'s answer to
   * Val's S26 (`utils/liveBuild.ts` there). Refused as `home` refuses them.
   */
  const sourcesSha = url.searchParams.get("sources_sha");
  if (sourcesSha !== null && !/^[A-Za-z0-9_-]{1,128}$/.test(sourcesSha)) {
    json(res, 400, { message: "Invalid sources_sha: not a base's hash" });
    return;
  }
  const relativeTo = url.searchParams.get("relative_to");
  if (relativeTo !== null && relativeTo !== "live") {
    json(res, 400, {
      message: "Invalid relative_to: the only one there is is 'live'",
    });
    return;
  }
  /*
   * The branch's chain: the project's when the caller does not say, as
   * `home` resolves it from the project row. A proposal's server names its
   * branch and the save its snapshot is (`commit`), and is answered with what
   * came after that save and nothing else: the snapshot already holds the
   * saves up to it, and their patches applied again would apply twice.
   */
  const branch = url.searchParams.get("branch") ?? PROJECT_BRANCH;
  const position = url.searchParams.get("commit");
  const proposal = proposalOnBranch(branch);
  const saved =
    proposal !== null && position !== null
      ? savesUpTo(proposal, position)
      : null;
  const callerBuild = callerBuildOf(url, proposal !== null);
  if (sourcesSha !== null && callerBuild !== null) {
    buildBases.set(callerBuild, sourcesSha);
  }
  // Only for a caller that reports or asks, as `home` answers it.
  const live =
    proposal !== null || (sourcesSha === null && relativeTo === null)
      ? null
      : liveBuildOf(branch, callerBuild);
  /*
   * At the live build when the caller is a previous one and the live build's
   * base is known. This mock lists the WHOLE chain whatever the position (see
   * the head below), so only what the answer says it is relative to differs.
   */
  const atLive =
    relativeTo === "live" &&
    live !== null &&
    live.callerIsPrevious &&
    live.sourcesSha !== null;
  const patches = [];
  for (const patch of patchesOn(branch)) {
    if (wanted && !wanted.has(patch.patchId)) {
      continue;
    }
    if (
      saved !== null &&
      patch.applied !== null &&
      saved.has(patch.applied.commitSha)
    ) {
      continue;
    }
    patches.push({
      path: patch.path,
      patch: excludeOps ? null : patch.patch,
      patchId: patch.patchId,
      authorId: patch.authorId,
      sessionId: patch.sessionId,
      baseSha: patch.baseSha,
      createdAt: patch.createdAt,
      applied: patch.applied,
    });
  }
  json(res, 200, {
    patches,
    /*
     * The head of the chain, which a writer names as its parent. `home` reports
     * it because its list leaves out what the caller's build contains; this
     * mock's list does not, so the head is simply the last patch — and it is
     * the whole chain's last patch whatever `patch_id` filter was asked for.
     */
    headPatchId: headPatchId(branch),
    headVersion: chainVersionOf(branch),
    commits: state.commits.filter((commit) => commit.branch === branch),
    /**
     * Newest update first, as the content service returns them.
     *
     * `getByCommitShas` is `ORDER BY updated_at DESC`, and the client folds the
     * list into one entry per commit sha — so the order decides which state
     * survives when a commit has been deployed more than once. Insertion order
     * would have been the friendlier answer and the wrong one.
     */
    deployments: [...state.deployments].sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    ),
    /*
     * What the project expects of whoever publishes it.
     *
     * Saying it is not decoration: `ValOpsHttp` reads it to decide whether a
     * deployment can publish, and the Studio reads it to decide whether a
     * publish is something a host will finish or something the browser already
     * has -- so a mock that stayed silent would leave both untested in the one
     * suite that exercises http mode end to end.
     *
     * It follows the RUN rather than being fixed, because it has to agree with
     * the app: `playwright.config.ts` gives the app a `VAL_GIT_COMMIT` unless
     * `VAL_E2E_MANAGED` is set, and a project the content service calls managed
     * cannot have a deployment built from a commit. This said `managed`
     * unconditionally while the default run said otherwise, which went
     * unnoticed while the only reader asked about the pair.
     */
    project: {
      sourceMode: SOURCE_MODE,
      branch: PROJECT_BRANCH,
      // Said only when on: absent is what a content service that predates
      // jobs sends, and what every spec but the job ones runs against.
      ...(state.publishJobsEnabled ? { publishJobs: true } : {}),
    },
    ...(live !== null ? { liveBuild: live } : {}),
    ...(relativeTo === "live"
      ? { relativeTo: atLive ? "live" : "caller" }
      : {}),
  });
};

/**
 * `POST /v1/{project}/patches` — save one patch.
 *
 * The parent check is the real contract, not decoration: the chain is linear and
 * single-writer, and a patch whose parent is no longer the head is a 409 the
 * client is built to recover from. Two editors racing is the case that produces
 * it, which is exactly one of the things these tests are for.
 *
 * A parent that DOES NOT EXIST is a different answer, and the difference is the
 * whole of `e2e/http/discard.spec.ts`. The real content service answers a
 * missing parent with `Parent patch not found` and a status that is not 409, and
 * that distinction decides what the Studio does with the edit: `ValOpsHttp` maps
 * 409 to `patch-head-conflict`, which `PatchSync` re-syncs and RETRIES, and
 * anything else to `other`, which `ValServer` turns into a 400 `patch-error` and
 * `PatchSync` treats as permanently rejected — the patch is dropped and the
 * user's edit is gone. Answering both cases 409, as this used to, made the mock
 * forgiving of exactly the bug that loses an edit after a discard.
 */
const savePatch: Handler = async (req, res) => {
  const body = await readJsonBody<{
    path: string;
    patch: unknown;
    authorId: string | null;
    sessionId?: string | null;
    patchId: string;
    parentPatchId: string | null;
    baseSha: string;
    branch?: string;
    coreVersion?: string | null;
  }>(req);
  if (!body || typeof body.patchId !== "string") {
    json(res, 400, { message: "Invalid save-patch body" });
    return;
  }
  if (state.patchSaveDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, state.patchSaveDelayMs));
  }
  if (state.failPatches.save) {
    answerInternalError(res);
    return;
  }
  if (state.patches.has(body.patchId)) {
    // Idempotent: the client retries a save it did not get an answer to.
    json(res, 200, {
      patchId: body.patchId,
      headVersion:
        versionOfPatch.get(body.patchId) ??
        chainVersionOf(body.branch ?? PROJECT_BRANCH),
    });
    return;
  }
  const parentPatchId = body.parentPatchId ?? null;
  if (parentPatchId !== null && !state.patches.has(parentPatchId)) {
    // Gone, not merely stale: nothing the client can re-sync to makes this id
    // exist again. JSON with a `message`, because that is what `ValOpsHttp`
    // reads a non-409 body as — a text body would reach the user as the status
    // line instead of as this sentence.
    //
    // `home` answers this 409 now (a vanished parent is a head that moved), but
    // a content service deployed before that still answers 404, and the Studio
    // has to survive it. So the mock keeps the harsher answer: it is the one
    // that loses an edit if the client regresses.
    json(res, 404, { message: "Parent patch not found" });
    return;
  }
  const branch = body.branch ?? PROJECT_BRANCH;
  const onProposal = proposalOnBranch(branch);
  if (branch !== PROJECT_BRANCH && onProposal === null) {
    json(res, 400, { message: `No proposal is on branch '${branch}'` });
    return;
  }
  if (onProposal !== null && refusedAsFinished(res, onProposal)) return;
  const head = headPatchId(branch);
  if (parentPatchId !== head) {
    res.writeHead(409, { "Content-Type": "text/plain", ...corsHeaders(res) });
    res.end(
      `Parent patch ${parentPatchId ?? "<head>"} is not the head of the chain (${head ?? "<empty>"})`,
    );
    return;
  }
  state.patches.set(body.patchId, {
    patchId: body.patchId,
    path: body.path,
    patch: body.patch,
    authorId: body.authorId ?? null,
    sessionId: body.sessionId ?? null,
    baseSha: body.baseSha,
    createdAt: nowIso(),
    parentPatchId: body.parentPatchId ?? null,
    applied: null,
    branch,
    // `home` stores whatever the client says it is, NOT NULL. A client that
    // sends none gets a value that is obviously not a release, so a test
    // reading it back cannot mistake the default for a real version.
    coreVersion: body.coreVersion ?? "0.0.0-mock",
  });
  // The chain moved; the broadcast reads it at this version.
  const headVersion = bumpChainVersion(branch);
  versionOfPatch.set(body.patchId, headVersion);
  broadcastChain(branch);
  json(res, 200, {
    patchId: body.patchId,
    createdAt: nowIso(),
    headVersion,
  });
};

/** `DELETE /v1/{project}/patches` — what discard and the auto-delete path call. */
const deletePatches: Handler = async (req, res) => {
  const body = await readJsonBody<{
    patchIds: string[];
  }>(req);
  const ids = body?.patchIds ?? [];
  // A delete can move the head backwards, so the chain moves on a version.
  const branches = new Set(
    ids.flatMap((patchId) => {
      const patch = state.patches.get(patchId);
      return patch === undefined ? [] : [patch.branch];
    }),
  );
  for (const branch of branches) bumpChainVersion(branch);
  for (const patchId of ids) {
    state.patches.delete(patchId);
    state.patchFiles.delete(patchId);
  }
  for (const branch of branches) broadcastChain(branch);
  // Every id comes back as deleted, including ones that were already gone: a
  // patch someone else removed first is absent either way, and reporting that
  // as a failure would make an ordinary discard look broken.
  json(res, 200, {
    deleted: ids,
    // Per branch, as `home` answers, since a delete there can span branches.
    headVersions: Object.fromEntries(
      [...branches].map((branch) => [branch, chainVersionOf(branch)]),
    ),
  });
};

/**
 * `POST /v1/{project}/patches/{patchId}/files` — the bytes of an upload.
 *
 * Called by the browser directly in `http` mode (the Next server only proxies
 * this for AI-generated images), so this is the one write path that arrives
 * cross-origin with a nonce instead of the api key.
 */
const savePatchFile: Handler = async (req, res, url) => {
  const patchId = url.pathname.split("/").at(-2);
  const body = await readJsonBody<{
    filePath: string;
    data: string | null;
    type: "file" | "image";
    metadata: unknown;
    remote?: boolean;
  }>(req);
  if (!patchId || !body || typeof body.filePath !== "string") {
    json(res, 400, { message: "Invalid save-patch-file body" });
    return;
  }
  // The patch itself may not exist yet — the client uploads bytes first and saves
  // the patch afterwards — so this never touches the patch map.
  let files = state.patchFiles.get(patchId);
  if (!files) {
    files = new Map();
    state.patchFiles.set(patchId, files);
  }
  if (body.data === null) {
    /**
     * A null body is a DELETE on the same endpoint.
     *
     * That is the wire shape: `createValSystem`'s upload seam posts here with
     * `data: null` to forget a file, which is what a gallery removal does after
     * the patch that stops referencing it has landed. Storing null as if it were
     * bytes left a record whose `data` was not a string, and the first thing to
     * read it — the control plane's byte count — threw.
     */
    files.delete(body.filePath);
    json(res, 200, { patchId, filePath: body.filePath, deleted: true });
    return;
  }
  const decoded = decodeDataUrl(body.data);
  if (!decoded) {
    json(res, 400, {
      message: `'data' is not a base64 data URL: ${body.data.slice(0, 24)}…`,
    });
    return;
  }
  files.set(body.filePath, {
    bytes: decoded.bytes,
    mimeType: decoded.mimeType ?? "application/octet-stream",
    type: body.type,
    metadata: body.metadata,
    remote: body.remote === true,
    source: "upload",
  });
  json(res, 200, { patchId, filePath: body.filePath });
};

/**
 * `data:<mime>;base64,<payload>` to the bytes it carries.
 *
 * The upload endpoint takes a data URL because that is what `FileReader` gives
 * the browser; everything past this point works in bytes, which is what the
 * real service does too.
 */
function decodeDataUrl(
  dataUrl: string,
): { bytes: Buffer; mimeType: string | null } | null {
  if (!dataUrl.startsWith("data:")) {
    return null;
  }
  const marker = ";base64,";
  const at = dataUrl.indexOf(marker);
  if (at === -1) {
    return null;
  }
  return {
    bytes: Buffer.from(dataUrl.slice(at + marker.length), "base64"),
    mimeType: dataUrl.slice("data:".length, at) || null,
  };
}

/** `GET /v1/{project}/patches/{patchId}/files?file_path=&remote=` — metadata only. */
const getPatchFileMetadata: Handler = (req, res, url) => {
  const patchId = url.pathname.split("/").at(-2);
  const filePath = url.searchParams.get("file_path");
  if (!patchId || !filePath) {
    json(res, 400, { message: "file_path is required" });
    return;
  }
  const file = state.patchFiles.get(patchId)?.get(filePath);
  // Matched on `remote` as well as the path, because home matches on
  // `is_remote`: a file attached as remote is not found by a local lookup.
  // Ignoring it here once hid a broken AI gallery add (see aiChat.spec.ts).
  if (!file || file.remote !== (url.searchParams.get("remote") === "true")) {
    json(res, 404, { message: `No file ${filePath} in patch ${patchId}` });
    return;
  }
  json(res, 200, { filePath, metadata: file.metadata, type: file.type });
};

/**
 * `PUT /v1/{project}/files` — read files, from the repo or from a patch.
 *
 * PUT with a body because the request is a list of files; that is the real
 * protocol, oddity included. ONE encoding: plain base64, for a repo file and a
 * patch file alike. It used to be base64 here and a data URL there, so the
 * field's meaning depended on a branch the caller could not see.
 */
const getFiles: Handler = async (req, res) => {
  const body = await readJsonBody<{
    files: (
      | {
          filePath: string;
          location: "patch";
          patchId: string;
          remote: boolean;
        }
      | { filePath: string; location: "repo"; root: string; commitSha: string }
    )[];
    root: string;
  }>(req);
  if (!body || !Array.isArray(body.files)) {
    json(res, 400, { message: "Invalid files body" });
    return;
  }
  const files = [];
  const errors = [];
  for (const requested of body.files) {
    if (requested.location === "patch") {
      const file = state.patchFiles
        .get(requested.patchId)
        ?.get(requested.filePath);
      // Matched on `remote` too, as home does. See getPatchFileMetadata.
      if (!file || file.remote !== (requested.remote === true)) {
        errors.push({
          filePath: requested.filePath,
          location: "patch" as const,
          patchId: requested.patchId,
          remote: requested.remote,
          message: `No file ${requested.filePath} in patch ${requested.patchId}`,
        });
        continue;
      }
      files.push({
        filePath: requested.filePath,
        location: "patch" as const,
        patchId: requested.patchId,
        remote: requested.remote,
        // Plain base64, the same as the `repo` branch below.
        value: file.bytes.toString("base64"),
      });
      continue;
    }
    const read = await readRepoFile(
      requested.root ?? body.root ?? "",
      requested.filePath,
      requested.commitSha,
    );
    if ("error" in read) {
      errors.push({
        filePath: requested.filePath,
        location: "repo" as const,
        commitSha: requested.commitSha,
        message: read.error,
      });
      continue;
    }
    files.push({
      filePath: requested.filePath,
      location: "repo" as const,
      commitSha: requested.commitSha,
      value: read.value,
    });
  }
  json(res, 200, errors.length > 0 ? { files, errors } : { files });
};

/** What `POST /commit` is sent, and what a publish job's seal records from its prepare. */
type CommitBody = {
  patchedSourceFiles: Record<string, string | null>;
  patchedBinaryFilesDescriptors: Record<
    string,
    { patchId: string; remote?: boolean }
  >;
  appliedPatches: Record<string, string[]>;
  root: string;
  message: string;
  committer: string;
  /**
   * NOT SENT any more, and the reason is worth keeping here.
   *
   * The branch a project publishes to is a column on the project in `home`,
   * so the publisher no longer asserts one -- a build with no repository
   * bakes no branch, and a build that did could only ever disagree with the
   * project it is publishing to. `newBranch` survives because creating a
   * branch is the one case where the publisher names a line of work that
   * does not exist yet.
   */
  newBranch?: string;
  baseSha?: string;
  /**
   * Each changed `.val.ts` module's Source after this commit and the schema it
   * was written against — the DATA, not the file's text. Optional because an
   * older `@valbuild/server` does not send it, and such a commit is then one
   * the history reader reports per module as `source-unavailable` rather than
   * treating as an empty module.
   */
  modules?: Record<string, { source: unknown; schema: unknown }>;
};

/** `POST /v1/{project}/commit` — publish. What it records is `recordCommit`'s. */
const commit: Handler = async (req, res) => {
  const body = await readJsonBody<CommitBody>(req);
  if (!body) {
    json(res, 400, { message: "Invalid commit body" });
    return;
  }
  if (state.failNextCommit !== null) {
    const message = state.failNextCommit;
    state.failNextCommit = null;
    json(res, 500, { message });
    return;
  }
  const recorded = recordCommit(body);
  if ("error" in recorded) {
    json(res, 400, { message: recorded.error });
    return;
  }
  json(res, 200, {
    updatedFiles: Object.keys(body.patchedSourceFiles ?? {}),
    commit: recorded.commitSha,
    branch: recorded.branch,
    ...(recorded.headVersion !== undefined
      ? { headVersion: recorded.headVersion }
      : {}),
  });
};

/**
 * The bytes a commit's binary descriptors name, or why one cannot be found.
 *
 * Read BEFORE anything is written, so a commit that names a missing file
 * records nothing -- this used to write the source overlay and then refuse,
 * leaving half a commit behind.
 *
 * A remote descriptor has to find bytes that were uploaded FLAGGED remote, and
 * a local one bytes that were not: `home` keys a patch file by its `remote`
 * flag (`dal.files.getContent(..., remote)`), so the other kind is simply not
 * found there. The mock took either, which is how a client that forgot the
 * flag would have published happily here and been refused in production.
 */
function binaryFilesOf(body: {
  patchedBinaryFilesDescriptors?: Record<
    string,
    { patchId: string; remote?: boolean }
  >;
}):
  | { files: { filePath: string; remote: boolean; base64: string }[] }
  | { error: string } {
  const files: { filePath: string; remote: boolean; base64: string }[] = [];
  for (const [filePath, descriptor] of Object.entries(
    body.patchedBinaryFilesDescriptors ?? {},
  )) {
    const remote = descriptor.remote === true;
    // A remote descriptor names the ref; the bytes were uploaded under the path
    // inside it. See `pathInRemoteRef`.
    const storedAs = pathInRemoteRef(filePath) ?? filePath;
    const file = state.patchFiles.get(descriptor.patchId)?.get(storedAs);
    if (!file || file.remote !== remote) {
      // Logged as well as returned: `ValOpsHttp.commit` runs its error body
      // through `getErrorMessageFromUnknownJson` after zod has already wrapped
      // it, so the caller only ever sees "Unknown error" and the reason has to
      // be found here.
      const message = `Commit references a file that was never uploaded${remote ? " as remote" : ""}: ${filePath} (looked for ${storedAs} in patch ${descriptor.patchId}). Uploaded for that patch: ${JSON.stringify([...(state.patchFiles.get(descriptor.patchId)?.entries() ?? [])].map(([uploaded, { remote }]) => (remote ? `${uploaded} (remote)` : uploaded)))}`;
      console.error(`[mock-content-host] ${message}`);
      return { error: message };
    }
    files.push({ filePath, remote, base64: file.bytes.toString("base64") });
  }
  return { files };
}

/**
 * Record a commit: what `POST /commit` does, and what a publish job's seal
 * does with what its prepare was sent.
 *
 * Four things happen, and the tests depend on all of them: the source text lands
 * in the overlay, uploaded binaries move from their patch into the repo (or into
 * remote storage), the patches involved are marked applied rather than deleted,
 * and a commit record appears — which is what turns into a row in the Studio's
 * deployment list on the next `/stat`.
 */
function recordCommit(
  body: CommitBody,
):
  | { commitSha: string; branch: string; headVersion?: number }
  | { error: string } {
  const binaries = binaryFilesOf(body);
  if ("error" in binaries) {
    return binaries;
  }
  // The line that keeps a proposal's changes off the site until a merge.
  const elsewhere = Object.values(body.appliedPatches ?? {})
    .flat()
    .filter(
      (patchId) =>
        (state.patches.get(patchId)?.branch ?? PROJECT_BRANCH) !==
        PROJECT_BRANCH,
    );
  if (elsewhere.length > 0) {
    return {
      error: `These changes are in a proposal, and reach the site by merging it: ${elsewhere.join(", ")}`,
    };
  }
  const parentCommitSha = state.headCommitSha;
  const commitSha = sha(
    `${parentCommitSha}:${JSON.stringify(body.patchedSourceFiles)}:${state.commits.length}`,
  ).slice(0, 40);

  for (const [filePath, content] of Object.entries(
    body.patchedSourceFiles ?? {},
  )) {
    state.repoOverlay.set(
      path.posix.join(body.root || "/", filePath),
      content === null ? null : { encoding: "utf8", value: content },
    );
  }
  for (const { filePath, remote, base64 } of binaries.files) {
    if (remote) {
      state.remoteFiles.set(filePath, base64);
    } else {
      state.repoOverlay.set(path.posix.join(body.root || "/", filePath), {
        encoding: "base64",
        value: base64,
      });
    }
  }
  const appliedPatchIds = new Set(
    Object.values(body.appliedPatches ?? {}).flat(),
  );
  const appliedOn = new Set<string>();
  for (const patchId of appliedPatchIds) {
    const patch = state.patches.get(patchId);
    if (patch) {
      patch.applied = { commitSha };
      appliedOn.add(patch.branch);
    }
  }
  // What `/stat` reports just changed (these are applied now), so the chain
  // of each branch they are on moves a version, as `home` bumps it in the
  // transaction that marks them.
  let appliedVersion: number | null = null;
  for (const branch of appliedOn) appliedVersion = bumpChainVersion(branch);
  /*
   * The archive and the snapshot: what history reads.
   *
   * `home` writes the archive AFTER the push and BEFORE the patch rows give up
   * their ops. The mock has no cold storage to move ops into, so the copy here
   * is the whole of that step — but it is still a COPY taken now, so a later
   * discard or reset of the chain cannot change what a commit is recorded as
   * having done.
   *
   * Patches are archived in chain order, which is `state.patches` iteration
   * order: the history reader replays them and any other order gives a
   * different source.
   */
  const modules = body.modules ?? {};
  const toGitPath = (filePath: string): string =>
    path.posix.join(body.root || "/", filePath).replace(/^\/+/, "");
  // Which modules existed before this commit, asked of the versions the earlier
  // commits recorded — the same question `home` asks its `val_module_versions`
  // index. Keyed by MODULE FILE PATH, which is how both sides name a module.
  const previouslyKnown = new Set(modulesAsOf(state.commits.length).keys());
  const affectedFiles: MockAffectedFile[] = [];
  for (const [filePath, content] of Object.entries(
    body.patchedSourceFiles ?? {},
  )) {
    const gitPath = toGitPath(filePath);
    affectedFiles.push({
      kind: classifyAffectedFile(gitPath),
      gitPath,
      // Deleted if the commit removed it, modified if an earlier commit recorded
      // a version of it, otherwise this commit created it.
      change:
        content === null
          ? "deleted"
          : previouslyKnown.has(filePath)
            ? "modified"
            : "added",
    });
  }
  for (const [filePath, descriptor] of Object.entries(
    body.patchedBinaryFilesDescriptors ?? {},
  )) {
    if (descriptor.remote) {
      affectedFiles.push({
        kind: "remote-binary",
        ref: filePath,
        change: "added",
      });
    } else {
      // Always "added", as in `home`: the archive genuinely does not know
      // whether the path existed before, and says so rather than guessing.
      affectedFiles.push({
        kind: "binary",
        gitPath: toGitPath(filePath),
        change: "added",
      });
    }
  }
  state.archives.set(commitSha, {
    commitSha,
    parentCommitSha,
    baseSha: body.baseSha ?? "",
    // This commit is about to be pushed onto `state.commits`, so its 1-based
    // position is the current length plus one.
    seqNum: state.commits.length + 1,
    patches: [...state.patches.values()]
      .filter((patch) => appliedPatchIds.has(patch.patchId))
      .map((patch) => ({ ...patch })),
    modules,
    affectedFiles,
  });
  state.snapshots.set(commitSha, new Map(state.repoOverlay));
  const record: MockCommit = {
    commitSha,
    clientCommitSha: commitSha,
    parentCommitSha,
    commitMessage: body.message ?? null,
    branch: body.newBranch || PROJECT_BRANCH,
    creator: body.committer,
    createdAt: nowIso(),
  };
  state.commits.push(record);
  state.headCommitSha = commitSha;
  broadcast({ type: "commit", commit: record });
  // The patches are still in the chain, now applied. Announced so a second
  // editor's Studio learns they were published rather than still pending.
  broadcastChain();
  return {
    commitSha,
    branch: record.branch,
    ...(appliedVersion !== null ? { headVersion: appliedVersion } : {}),
  };
}

/** `POST /v1/{project}/commit-summary` — the AI-written publish message. */
const commitSummary: Handler = (req, res) => {
  json(res, 200, { commitSummary: "Mock summary of the changes" });
};

// #region history

/**
 * The `/commits/*` routes, as `home` serves them.
 *
 * Every one of them is addressed by the sha Val CREATED — `MockCommit.commitSha`,
 * the value `POST /commit` answered with — and answers 404 for anything else,
 * because "not a commit Val made" is the answer the history reader turns into
 * `commit-not-found`, and a lenient mock here would hide a Studio that asked
 * for the wrong sha.
 */

/** The commit sha in `/commits/{sha}/...`, or null if the path is not one. */
function commitShaInPath(rest: string): string | null {
  const match = rest.match(
    /^\/commits\/([^/]+)\/(patches|modules|affected-files|file)$/,
  );
  return match ? decodeURIComponent(match[1]) : null;
}

function findCommit(commitSha: string): MockCommit | undefined {
  return state.commits.find((commit) => commit.commitSha === commitSha);
}

/**
 * `GET /v1/{project}/commits?branch=&limit=&cursor=`
 *
 * Newest first, a page at a time. The cursor is the `seqNum` of the last commit
 * on the previous page, exactly as `home` does it with `val_commits.seq_num`:
 * monotonic and unique, so a commit made while someone pages through cannot make
 * the listing skip or repeat one. Here `seqNum` is the commit's 1-based position
 * in `state.commits`.
 */
const listCommits: Handler = (req, res, url) => {
  const branch = url.searchParams.get("branch");
  if (!branch) {
    json(res, 400, { message: "Missing required query param: branch" });
    return;
  }
  const DEFAULT_LIMIT = 25;
  const MAX_LIMIT = 100;
  let limit = DEFAULT_LIMIT;
  const limitParam = url.searchParams.get("limit");
  if (limitParam !== null) {
    const parsed = Number(limitParam);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
      json(res, 400, {
        message: `Invalid limit: must be an integer between 1 and ${MAX_LIMIT}`,
      });
      return;
    }
    limit = parsed;
  }
  let cursor: number | null = null;
  const cursorParam = url.searchParams.get("cursor");
  if (cursorParam !== null) {
    const parsed = Number(cursorParam);
    if (!Number.isInteger(parsed)) {
      json(res, 400, {
        message: "Invalid cursor: expected the nextCursor of a previous page",
      });
      return;
    }
    cursor = parsed;
  }
  const rows = state.commits
    .map((commit, index) => ({ commit, seqNum: index + 1 }))
    .filter(({ commit }) => commit.branch === branch)
    .filter(({ seqNum }) => cursor === null || seqNum < cursor)
    .reverse();
  // One extra row tells "last page" apart from "the next page is empty",
  // without a count.
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  json(res, 200, {
    commits: page.map(({ commit, seqNum }) => ({
      commitSha: commit.commitSha,
      parentCommitSha: commit.parentCommitSha,
      clientCommitSha: commit.clientCommitSha,
      branch: commit.branch,
      createdBranch: null,
      creator: commit.creator,
      message: commit.commitMessage,
      createdAt: commit.createdAt,
      seqNum: String(seqNum),
      patchCount: [...state.patches.values()].filter(
        (patch) => patch.applied?.commitSha === commit.commitSha,
      ).length,
      hasArchive: state.archives.has(commit.commitSha),
    })),
    nextCursor: hasMore && last ? String(last.seqNum) : null,
  });
};

/**
 * `GET /v1/{project}/commits/{sha}/patches`
 *
 * The ops from the archive when there is one. For a commit without one — pushed
 * through the control plane, standing in for a commit from before archiving
 * shipped — `home` still answers from the rows, whose ops stayed inline; the
 * mock does the same from `state.patches`, which for such a commit is empty.
 */
const commitPatches: Handler = (req, res, url) => {
  const commitSha = commitShaInPath(
    url.pathname.slice(`/v1/${PROJECT}`.length),
  );
  const commit = commitSha ? findCommit(commitSha) : undefined;
  if (!commitSha || !commit) {
    json(res, 404, {
      message: `No commit ${commitSha} created by Val in this project`,
    });
    return;
  }
  const archive = state.archives.get(commitSha);
  const patches =
    archive?.patches ??
    [...state.patches.values()].filter(
      (patch) => patch.applied?.commitSha === commitSha,
    );
  json(res, 200, {
    commitSha,
    /*
     * The commit's own summary, alongside its ops.
     *
     * `home` returns it here because it already has the row. Val used to find
     * it by paging the LISTING until the sha turned up — twenty requests to
     * open an old commit, and one on another branch never found at all — so
     * this is now where the summary comes from, and the mock has to speak it or
     * every history read is a 500.
     */
    commit: {
      commitSha: commit.commitSha,
      parentCommitSha: commit.parentCommitSha,
      clientCommitSha: commit.clientCommitSha,
      branch: commit.branch,
      createdBranch: null,
      creator: commit.creator,
      message: commit.commitMessage,
      createdAt: commit.createdAt,
      seqNum: String(
        state.commits.findIndex((c) => c.commitSha === commitSha) + 1,
      ),
      hasArchive: state.archives.has(commitSha),
    },
    patches: patches.map((patch) => ({
      patchId: patch.patchId,
      path: patch.path,
      patch: patch.patch,
      authorId: patch.authorId,
      createdAt: patch.createdAt,
      baseSha: patch.baseSha,
      coreVersion: patch.coreVersion,
    })),
  });
};

/**
 * The hash `home` would file a Source or schema under: SHA-256 of the JSON as
 * written. Reported so a test can assert two commits share an unchanged schema
 * the way `home`'s content addressing makes them.
 */
function blobSha(value: unknown): string {
  return sha(JSON.stringify(value));
}

type ModuleVersion = {
  moduleFilePath: string;
  commitSha: string;
  source: unknown;
  schema: unknown;
};

/**
 * Every module's state as of the commit at 1-based position `seqNum` — the
 * latest recorded version of each module, at or before that commit.
 *
 * This is `home`'s `val_module_versions` lookup, done as a walk over the
 * archives rather than an index because a test makes a handful of commits. The
 * walk is in commit order, so the last write for a module wins.
 */
function modulesAsOf(seqNum: number): Map<string, ModuleVersion> {
  const versions = new Map<string, ModuleVersion>();
  state.commits.slice(0, seqNum).forEach((commit) => {
    const archive = state.archives.get(commit.commitSha);
    if (!archive) return;
    for (const [moduleFilePath, module] of Object.entries(archive.modules)) {
      versions.set(moduleFilePath, {
        moduleFilePath,
        commitSha: commit.commitSha,
        source: module.source,
        schema: module.schema,
      });
    }
  });
  return versions;
}

/**
 * `GET /v1/{project}/commits/{sha}/modules?as_of=1&path=`
 *
 * Each module the commit changed: its data and the schema it was written under,
 * both handed back opaquely — `home` never reads a schema, and neither does the
 * mock; deciding whether this Val can read it is the reader's job.
 *
 * `as_of=1` widens the answer from "what this commit changed" to "every module
 * as this commit left the project", which is what a whole-project revert and
 * navigating the history pane off the changed set need. `path=` narrows to one
 * module. Same shape either way.
 *
 * A commit with no archive answers an empty list, as `home` does for a commit
 * made before archiving shipped: the Val side reports that per module as
 * `source-unavailable`, not as "the module was empty".
 */
const commitModules: Handler = (req, res, url) => {
  const commitSha = commitShaInPath(
    url.pathname.slice(`/v1/${PROJECT}`.length),
  );
  const commit = commitSha ? findCommit(commitSha) : undefined;
  if (!commitSha || !commit) {
    json(res, 404, {
      message: `No commit ${commitSha} created by Val in this project`,
    });
    return;
  }
  const seqNum = state.commits.indexOf(commit) + 1;
  const asOf = url.searchParams.get("as_of") === "1";
  const wantedPath = url.searchParams.get("path");
  let versions: ModuleVersion[];
  if (asOf) {
    versions = [...modulesAsOf(seqNum).values()];
  } else {
    const archive = state.archives.get(commitSha);
    versions = archive
      ? Object.entries(archive.modules).map(([moduleFilePath, module]) => ({
          moduleFilePath,
          commitSha,
          source: module.source,
          schema: module.schema,
        }))
      : [];
  }
  json(res, 200, {
    commitSha,
    parentCommitSha: commit.parentCommitSha,
    modules: versions
      .filter(
        (version) =>
          wantedPath === null || version.moduleFilePath === wantedPath,
      )
      .map((version) => ({
        moduleFilePath: version.moduleFilePath,
        commitSha: version.commitSha,
        sourceSha: version.source === null ? null : blobSha(version.source),
        schemaSha: blobSha(version.schema),
        source: version.source,
        schema: version.schema,
        // The mock holds the values themselves, so it can never hold a hash
        // without the object. `home` can, and reports it here.
        unavailable: false,
      })),
  });
};

/** `GET /v1/{project}/commits/{sha}/affected-files` — names, not bytes. */
const commitAffectedFiles: Handler = (req, res, url) => {
  const commitSha = commitShaInPath(
    url.pathname.slice(`/v1/${PROJECT}`.length),
  );
  const commit = commitSha ? findCommit(commitSha) : undefined;
  if (!commitSha || !commit) {
    json(res, 404, {
      message: `No commit ${commitSha} created by Val in this project`,
    });
    return;
  }
  json(res, 200, {
    commitSha,
    files: state.archives.get(commitSha)?.affectedFiles ?? [],
  });
};

/**
 * `GET /v1/{project}/commits/{sha}/file?path=&remote=`
 *
 * One file's bytes as they were at that commit. Bytes rather than JSON so an
 * `<img src>` can point straight at the app route that proxies this, and
 * immutable for the same reason `home` marks it so: a file at a fixed commit
 * cannot change.
 *
 * A remote file is content-addressed and lives outside git, so the commit is
 * not part of finding it — the ref is, and the mock holds it under the ref the
 * commit named.
 */
const commitFile: Handler = async (req, res, url) => {
  const commitSha = commitShaInPath(
    url.pathname.slice(`/v1/${PROJECT}`.length),
  );
  const commit = commitSha ? findCommit(commitSha) : undefined;
  const initialCommit =
    process.env.MOCK_CONTENT_INITIAL_COMMIT ?? "mockcommit0";
  if (!commitSha || (!commit && commitSha !== initialCommit)) {
    json(res, 404, {
      message: `No commit ${commitSha} created by Val in this project`,
    });
    return;
  }
  const filePath = url.searchParams.get("path");
  if (!filePath) {
    json(res, 400, { message: "Missing required query param: path" });
    return;
  }
  let bytes: Buffer;
  if (url.searchParams.get("remote") === "true") {
    const stored = state.remoteFiles.get(filePath);
    if (stored === undefined) {
      json(res, 404, { message: `No remote file for ref ${filePath}` });
      return;
    }
    bytes = Buffer.from(stored, "base64");
  } else {
    const read = await readFileAtCommit(commitSha, filePath);
    if ("error" in read) {
      json(res, read.status, { message: read.error });
      return;
    }
    bytes = read.bytes;
  }
  res.writeHead(200, {
    "Content-Type": mimeTypeOf(filePath),
    "Content-Length": bytes.byteLength,
    "Cache-Control": "private, max-age=31536000, immutable",
    ...corsHeaders(res),
  });
  res.end(bytes);
};

// #endregion history

/**
 * `POST /v1/{project}/presigned-auth-nonce`
 *
 * What lets the browser upload without ever holding the api key. The nonce it
 * hands back is the credential `savePatchFile` accepts.
 */
const presignedAuthNonce: Handler = (req, res) => {
  const nonce = randomUUID();
  state.nonces.add(nonce);
  json(res, 200, {
    nonce,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  });
};

/**
 * `POST /v1/{project}/websocket/nonces`
 *
 * The reply decides where the browser opens its socket, so the url has to be one
 * the browser can reach — this host, not an internal name.
 */
const websocketNonce: Handler = async (req, res) => {
  /*
   * `relativeTo: "live"` (a previous build's `/stat` answered at the live
   * build) is accepted and changes nothing here: this mock's socket sends
   * every branch's WHOLE chain, at no position, so there is no other chain to
   * file it under. `home` files it under the live build's.
   */
  const body = await readJsonBody<{ branch?: string; relativeTo?: "live" }>(
    req,
  );
  const nonce = randomUUID();
  state.nonces.add(nonce);
  // A nonce is for one branch's chain: a proposal's Studio names its branch.
  socketBranchOfNonce.set(nonce, body?.branch ?? PROJECT_BRANCH);
  json(res, 200, { nonce, url: `ws://localhost:${PORT}/ws` });
};

/** `GET /v1/{project}/settings` — where remote files are allowed to live. */
const settings: Handler = (req, res) => {
  json(res, 200, {
    publicProjectId: PUBLIC_PROJECT_ID,
    remoteFileBuckets: [{ bucket: "mock-bucket" }],
  });
};

/** `GET /v1/{project}/profiles` — who the Studio shows next to a change. */
const profiles: Handler = (req, res) => {
  json(res, 200, { profiles: PROFILES });
};

/**
 * `PUT /v1/{project}/remote/files/b/{bucket}/f/{hash}.{ext}`
 *
 * Only `fs` mode uploads this way (the content service does it itself at commit
 * time in `http` mode), but it is here so a mixed-mode run does not 404.
 */
const putRemoteFile: Handler = async (req, res, url) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  state.remoteFiles.set(url.pathname, Buffer.concat(chunks).toString("base64"));
  json(res, 200, { success: true });
};

// #endregion

// #region ai

/**
 * `POST /v1/{project}/ai/initialize`
 *
 * The Studio's server proxies this and turns the nonce into a socket url of its
 * own — `{contentUrl}/v1/{project}/ai/connect` with the scheme swapped — so all
 * this has to do is hand out a nonce the socket will accept.
 */
const aiInitialize: Handler = (req, res) => {
  if (state.aiOffline) {
    json(res, 500, { message: "The assistant is having a bad day" });
    return;
  }
  const nonce = randomUUID();
  state.nonces.add(nonce);
  json(res, 200, { nonce });
};

/** `GET /v1/{project}/ai/sessions` — what the chat's session picker lists. */
const aiSessions: Handler = (req, res) => {
  json(res, 200, {
    sessions: [...state.aiSessions.values()].sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : -1,
    ),
    nextCursor: null,
  });
};

/** What a tool the server runs works on, for one turn. */
type MockServerToolContext = {
  session: MockAiSession;
  /** The proposal the Studio is in (`ai_prompt.proposal`), if it is one here. */
  proposal: MockProposal | null;
  /** Each directory's instructions once a turn, as the Studio gives them. */
  given: DirectoryInstructionsGiven;
};

/**
 * A code tool that only reads, as valbuild/home runs it (`#460`): with the
 * Studio's own code, over the proposal's files laid on the live build's
 * source, as `GET /proposals/:name/files` and `GET /project-source` answer
 * them here.
 */
async function mockReadTool(
  name: string,
  args: unknown,
  proposal: MockProposal,
  given: DirectoryInstructionsGiven,
): Promise<{ result: unknown; isError: boolean }> {
  const files = () =>
    Promise.resolve({
      files: proposal.saved.files,
      staged: stagedJson(proposal),
    });
  const answer = await runCodeReadTool(name, args, {
    proposal: { name: proposal.name },
    files,
    siteSource: () => Promise.resolve(state.projectSource),
    directoryInstructions: (paths) =>
      given.take(
        paths,
        proposalProject(state.projectSource ?? {}, proposal.saved.files),
      ),
  });
  return { result: answer.result, isError: answer.isError };
}

/**
 * The Studio tools this server runs itself when a prompt lets it
 * (`serverTools`), as valbuild/home's `studioToolsOnServer.ts` does: each
 * answers the model as the Studio's own would, and says what it changed.
 * The code tools that read only in a proposal: on the site the Studio runs
 * them (`runsHere`).
 */
const MOCK_SERVER_TOOLS: Record<
  string,
  (
    args: unknown,
    context: MockServerToolContext,
  ) => Promise<{ result: unknown; isError: boolean; changed?: unknown }>
> = {
  ...Object.fromEntries(
    CODE_READ_TOOLS.map((name) => [
      name,
      async (args: unknown, context: MockServerToolContext) =>
        context.proposal === null
          ? { result: { error: `${name} needs a proposal` }, isError: true }
          : mockReadTool(name, args, context.proposal, context.given),
    ]),
  ),
  set_session_name: async (args, { session }) => {
    const raw: unknown =
      typeof args === "object" && args !== null
        ? Reflect.get(args, "name")
        : undefined;
    const name = String(raw ?? "").slice(0, 60);
    session.name = name;
    session.updatedAt = nowIso();
    return {
      result: { success: true },
      isError: false,
      changed: { type: "ai_session_named", sessionId: session.id, name },
    };
  },
};

/** `PATCH /v1/{project}/ai/sessions/{id}` — what `set_session_name` ends up as. */
const aiRenameSession: Handler = async (req, res, url) => {
  const sessionId = url.pathname.split("/").at(-1) ?? "";
  const body = await readJsonBody<{ name?: string }>(req);
  const session = state.aiSessions.get(sessionId);
  if (session) {
    session.name = body?.name ?? null;
    session.updatedAt = nowIso();
  } else {
    state.aiSessions.set(sessionId, {
      id: sessionId,
      name: body?.name ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      messages: [],
      transcript: [],
      transcriptSeq: 1,
    });
  }
  json(res, 200, {});
};

/**
 * `GET /v1/{project}/ai/sessions/{id}/messages`
 *
 * The conversation, as the service would replay it. The Studio asks whenever a
 * session id is restored — from the URL on load, and every time the assistant
 * panel is reopened, since closing it unmounts the chat.
 */
/**
 * `GET /v1/{project}/ai/sessions/{id}/transcript`
 *
 * The chat in the order it happened, as home reads it from the chat's log:
 * what the Studio draws a chat from when it is opened again. Every chat here
 * began with its log, so it is always `complete`.
 */
const aiSessionTranscript: Handler = (req, res, url) => {
  const sessionId = url.pathname.split("/").at(-2) ?? "";
  json(res, 200, {
    complete: true,
    entries: state.aiSessions.get(sessionId)?.transcript ?? [],
  });
};

const aiSessionMessages: Handler = (req, res, url) => {
  const sessionId = url.pathname.split("/").at(-2) ?? "";
  json(res, 200, {
    messages: state.aiSessions.get(sessionId)?.messages ?? [],
    nextCursor: null,
  });
};

/**
 * `POST /v1/{project}/ai/images?sessionid=&width=&height=&mimetype=`
 *
 * The one AI route the BROWSER calls directly, with the presigned nonce rather
 * than the api key — the bytes of a file the editor attached in the chat. The
 * reply is the opaque key that is all the model is ever told about the image.
 */
const aiUploadImage: Handler = async (req, res, url) => {
  const data = await readRawBody(req);
  const sessionId = decodeURIComponent(url.searchParams.get("sessionid") ?? "");
  const key = randomUUID();
  state.aiImages.set(key, {
    key,
    sessionId,
    data,
    mimeType: decodeURIComponent(
      url.searchParams.get("mimetype") ??
        (req.headers["content-type"] as string | undefined) ??
        "application/octet-stream",
    ),
    width: Number(decodeURIComponent(url.searchParams.get("width") ?? "0")),
    height: Number(decodeURIComponent(url.searchParams.get("height") ?? "0")),
  });
  json(res, 200, { key });
};

/** `GET /v1/{project}/ai/images?key=` — the bytes back, as `fs` mode fetches them. */
const aiDownloadImage: Handler = (req, res, url) => {
  const image = state.aiImages.get(url.searchParams.get("key") ?? "");
  if (!image) {
    json(res, 404, { message: "No such session image" });
    return;
  }
  res.writeHead(200, {
    "Content-Type": image.mimeType,
    "Content-Length": image.data.byteLength,
    ...corsHeaders(res),
  });
  res.end(image.data);
};

/**
 * `POST /v1/{project}/patches/{patchId}/files/from-session-file`
 *
 * The hinge of the whole image flow: a key the model named becomes bytes
 * attached to a patch. In production the service copies them internally, which
 * is why the browser never re-uploads and why the Studio only learns the
 * dimensions here — so the mock does the same copy, into the same `patchFiles`
 * map an ordinary upload lands in.
 *
 * An unknown key is a 400 carrying `availableKeys`, not a 500: that is the shape
 * the Studio turns into "retry with one of these", and a model naming a
 * vision-system file id instead of the key is the mistake it exists for.
 */
const aiSessionFileToPatchFile: Handler = async (req, res, url) => {
  const patchId = url.pathname.split("/").at(-3);
  const body = await readJsonBody<{
    files: { filePath: string; key: string; isRemote?: boolean }[];
  }>(req);
  if (!patchId || !body || !Array.isArray(body.files)) {
    json(res, 400, { message: "Invalid from-session-file body" });
    return;
  }
  const resolved: { filePath: string; metadata: unknown; sha256?: string }[] =
    [];
  for (const requested of body.files) {
    const image = state.aiImages.get(requested.key);
    if (!image) {
      json(res, 400, {
        message: `No session file with key '${requested.key}'`,
        details: { availableKeys: [...state.aiImages.keys()] },
      });
      return;
    }
    let files = state.patchFiles.get(patchId);
    if (!files) {
      files = new Map();
      state.patchFiles.set(patchId, files);
    }
    files.set(requested.filePath, {
      // The SAME bytes the session file holds. In production this is now a
      // pointer at the object the session file already has rather than a copy
      // of it, which it could not be while the two were stored differently.
      bytes: image.data,
      mimeType: image.mimeType,
      type: image.mimeType.startsWith("image/") ? "image" : "file",
      metadata: {
        width: image.width,
        height: image.height,
        mimeType: image.mimeType,
      },
      remote: requested.isRemote === true,
      source: "session-file",
    });
    resolved.push({
      filePath: requested.filePath,
      metadata: {
        width: image.width,
        height: image.height,
        mimeType: image.mimeType,
      },
      // What a remote file's ref names, so the Studio need not download the
      // image to hash it.
      ...(state.aiSessionSha256
        ? { sha256: createHash("sha256").update(image.data).digest("hex") }
        : {}),
    });
  }
  json(res, 200, { patchId, files: resolved });
};

/**
 * The assistant sockets, and the result each tool call is waiting for.
 *
 * One map for the whole process rather than per socket: a tool result arrives on
 * the same socket that asked, but the waiter is created inside the script player
 * and resolved from the socket's message handler, and threading it through would
 * mean the player owning the socket's listeners.
 */
const pendingToolResults = new Map<
  string,
  (res: { result: unknown; isError: boolean }) => void
>();

/** Calls whose next answer is lost (`loseAnswer`): see `AiScriptStep`. */
const answersToLose = new Set<string>();

/** The image keys the Studio attached to a prompt, in the order it sent them. */
/** The names of the tools a prompt offered: `{ name }` objects, anything else left out. */
function toolNamesOf(tools: unknown): string[] {
  if (!Array.isArray(tools)) return [];
  return tools.flatMap((tool: unknown) => {
    const name: unknown =
      typeof tool === "object" && tool !== null
        ? Reflect.get(tool, "name")
        : undefined;
    return typeof name === "string" ? [name] : [];
  });
}

function imageKeysOf(message: unknown): string[] {
  if (!Array.isArray(message)) return [];
  const keys: string[] = [];
  for (const block of message) {
    if (
      block &&
      typeof block === "object" &&
      (block as { type?: unknown }).type === "image_key" &&
      typeof (block as { key?: unknown }).key === "string"
    ) {
      keys.push((block as { key: string }).key);
    }
  }
  return keys;
}

function promptTextOf(message: unknown): string {
  if (typeof message === "string") return message;
  if (!Array.isArray(message)) return "";
  return message
    .filter(
      (block): block is { type: "text"; text: string } =>
        !!block &&
        typeof block === "object" &&
        (block as { type?: unknown }).type === "text" &&
        typeof (block as { text?: unknown }).text === "string",
    )
    .map((block) => block.text)
    .join("\n");
}

/**
 * Fill `{{imageKey:N}}` in a scripted tool call with a key from this prompt.
 *
 * A test cannot write the key literally — the content service invents it at
 * upload time — and having the test read it back and then send the script would
 * make every image test a two-phase dance. So the script names the Nth image the
 * user attached and the mock resolves it, exactly as a model would after reading
 * the `[Attached images]` list.
 */
function substituteImageKeys(
  args: unknown,
  imageKeys: string[],
  renderId: string | null = null,
): unknown {
  if (args === undefined) return args;
  const filled = JSON.stringify(args)
    .replace(
      /\{\{imageKey:(\d+)\}\}/g,
      (whole, index: string) => imageKeys[Number(index)] ?? whole,
    )
    // The render id the turn's last tool answered with, as a model passes
    // it on to `read_page`'s `at` (`proposals/renders.ts` in the Studio).
    .replace(/\{\{renderId\}\}/g, (whole) => renderId ?? whole);
  return JSON.parse(filled);
}

const DEFAULT_TOOL_TIMEOUT_MS = 30_000;

/**
 * Why a turn stopped before its script ran out, as its controller's reason:
 * the person pressed Stop (`ai_cancel`), the socket that asked closed, a
 * prompt sent again under the same id took the chat over, or the test reset
 * the mock.
 */
type TurnStop = "cancelled" | "disconnected" | "superseded" | "reset";

/**
 * A turn being played, in the chat it holds.
 *
 * The real service runs one question at a time in a chat (valbuild/home
 * `content/src/ai/sessionAccess.ts`, `claimTurn`): a second prompt into a
 * chat whose turn is still running is refused with `session_busy`, and the
 * claim is given back only when that turn ends -- answered, stopped with
 * `ai_cancel`, or stopped because the socket that asked closed
 * (`cancelAIRequestsForConnection`). Without those rules here a Studio that
 * lost track of its own turn looked fine against the mock -- a second prompt
 * simply ran beside the first -- while against the service the chat could
 * not be written in again.
 */
type RunningTurn = {
  promptId: string;
  /**
   * The socket its events and tool calls go to. Null while it is detached:
   * the socket that asked closed (a reload), and the turn goes on, waiting
   * for its author's next Studio to watch the chat with `resume`
   * (valbuild/home `docs/technical/assistant.md`, "Reloads").
   */
  socket: WebSocket | null;
  /** Ends a detached turn as `disconnected` if no Studio comes back in time. */
  detachedTimer: NodeJS.Timeout | null;
  /**
   * The tool calls it waits on, to send again to a Studio that re-attaches:
   * `sent` once a Studio was sent one, so one sent again is `redelivered`.
   */
  calls: Map<string, { name: string; arguments: unknown; sent: boolean }>;
  /** What a re-attaching Studio is sent of it: see `ai_turn_snapshot`. */
  snapshot:
    | (() => {
        turnId: string;
        afterSeq: number | null;
        entries: MockTranscriptDraft[];
        streaming: { text: string; thinking: string };
      })
    | null;
  controller: AbortController;
  /**
   * The tool call the turn is blocked on, and whether it waits on the person
   * (a call with no timeout: a question, or a request for code mode), which
   * nothing but the Studio answering it will end.
   */
  waitingOn: { name: string; onPerson: boolean } | null;
};

/** By chat: the turn running in it. One at a time, as `claimTurn` says. */
const runningTurns = new Map<string, RunningTurn>();

/**
 * How long a detached turn waits for its author to come back, as home's
 * `detachedTurns.graceMs`: ten minutes.
 */
const DETACHED_GRACE_MS = 10 * 60 * 1000;

/**
 * The socket that asked closed: its turns are detached, not stopped, as home
 * detaches them (#449). One nobody comes back to ends as `disconnected`.
 */
function detachTurnsOf(socket: WebSocket): void {
  for (const turn of runningTurns.values()) {
    if (turn.socket !== socket) continue;
    turn.socket = null;
    turn.detachedTimer = setTimeout(() => {
      turn.controller.abort("disconnected" satisfies TurnStop);
    }, DETACHED_GRACE_MS);
    turn.detachedTimer.unref();
  }
}

/**
 * `ai_watch_session` with `resume`: the author's own turn in the chat, left
 * by a Studio that went away, goes on with this socket. Answered as home
 * answers it: `ai_watching` naming the prompt, the turn's snapshot, then the
 * calls it still waits on, sent again.
 *
 * Unless a test asks for it (`relayTurns`), the mock does not relay other
 * people's turns (`ai_watched`), so a plain watch gets nothing back, and the
 * Studio reads a shared chat again every few seconds, as it does from a
 * content service that does not relay.
 */
function watchSession(
  socket: WebSocket,
  message: { sessionId?: unknown; resume?: unknown },
): void {
  if (typeof message.sessionId !== "string" || message.resume !== true) return;
  const sessionId = message.sessionId;
  const turn = runningTurns.get(sessionId);
  if (turn === undefined || turn.socket !== null) {
    if (state.relayTurns) {
      socket.send(
        JSON.stringify({
          type: "ai_watching",
          sessionId,
          runningAuthorId: turn === undefined ? null : MOCK_TURN_AUTHOR,
        }),
      );
    }
    return;
  }
  turn.socket = socket;
  if (turn.detachedTimer !== null) clearTimeout(turn.detachedTimer);
  turn.detachedTimer = null;
  const send = (sent: unknown) => socket.send(JSON.stringify(sent));
  send({
    type: "ai_watching",
    sessionId,
    runningAuthorId: null,
    runningPromptId: turn.promptId,
  });
  const snapshot = turn.snapshot?.();
  if (snapshot) {
    send({
      type: "ai_turn_snapshot",
      id: turn.promptId,
      sessionId,
      ...snapshot,
    });
  }
  for (const [toolCallId, call] of turn.calls) {
    send({
      type: "ai_tool_call",
      id: turn.promptId,
      toolCallId,
      name: call.name,
      arguments: call.arguments,
      ...(call.sent ? { redelivered: true } : {}),
    });
    call.sent = true;
  }
}

/**
 * Who asked a turn another Studio watches: the socket does not say who is on
 * it, and the tests that relay turns have one person in two tabs.
 */
const MOCK_TURN_AUTHOR = "profile-ada";

/** The asker's events home relays to who watches the chat. */
const RELAYED_TYPES = new Set([
  "ai_turn_started",
  "ai_streaming",
  "ai_response",
  "ai_cancelled",
  "ai_error",
  "ai_turn_ended",
]);

/** `event` of a turn in `sessionId`, to every Studio but the asker's. */
function relayToOthers(
  sessionId: string,
  asker: WebSocket | null,
  event: unknown,
): void {
  if (!state.relayTurns) return;
  const { type } = event as { type?: unknown };
  if (typeof type !== "string" || !RELAYED_TYPES.has(type)) return;
  for (const other of aiWss.clients) {
    if (other === asker || other.readyState !== other.OPEN) continue;
    other.send(JSON.stringify({ type: "ai_watched", sessionId, event }));
  }
}

/** Settles once a test released `name` (`ai-release`), or the mock was reset. */
async function released(name: string): Promise<void> {
  const of = state;
  while (state === of && !of.aiReleased.has(name)) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Play one scripted turn over the assistant socket. */
async function playAiTurn(
  socket: WebSocket,
  prompt: {
    id?: string;
    sessionId?: string;
    message?: unknown;
    reportUsage?: boolean;
    reportTimings?: boolean;
    hidden?: boolean;
    phase?: unknown;
    setup?: unknown;
    continues?: unknown;
    agents?: { systemPrompt?: unknown; tools?: unknown }[];
    serverTools?: unknown;
    proposal?: unknown;
  },
): Promise<void> {
  /**
   * Every server -> client message echoes the id the client put on its prompt.
   *
   * That is what the real service does (`aiHandler.ts` passes `message.id`
   * straight through to `ai_streaming`, `ai_tool_call`, `ai_response`,
   * `ai_cancelled` and `ai_error`), and the Studio relies on it: one socket
   * carries every session, so the id is how a listener tells its own turn from
   * somebody else's. Minting a fresh one here made the mock the only "server"
   * that answered a prompt under an id nobody asked about.
   */
  const messageId = prompt.id ?? randomUUID();
  const sessionId = prompt.sessionId ?? randomUUID();
  const imageKeys = imageKeysOf(prompt.message);
  state.aiPrompts.push({
    sessionId: prompt.sessionId ?? null,
    text: promptTextOf(prompt.message),
    imageKeys,
    hidden: prompt.hidden === true,
    systemPrompt:
      typeof prompt.agents?.[0]?.systemPrompt === "string"
        ? prompt.agents[0].systemPrompt
        : null,
    phase: typeof prompt.phase === "string" ? prompt.phase : null,
    setup: typeof prompt.setup === "string" ? prompt.setup : null,
    continues: typeof prompt.continues === "string" ? prompt.continues : null,
    serverTools: Array.isArray(prompt.serverTools)
      ? prompt.serverTools.filter(
          (name): name is string => typeof name === "string",
        )
      : [],
    tools: toolNamesOf(prompt.agents?.[0]?.tools),
  });
  linkToSetup(prompt, sessionId);
  // One question at a time in a chat: see `RunningTurn`. Refused before a
  // script is taken, so the script is there for the prompt that does run.
  const holder = runningTurns.get(sessionId);
  if (holder !== undefined && holder.promptId !== messageId) {
    socket.send(
      JSON.stringify({
        type: "ai_error",
        id: messageId,
        code: "session_busy",
        message:
          "Someone else is asking in this chat. Send yours when the answer is done.",
      }),
    );
    return;
  }
  // The same prompt sent again takes the chat over from the first.
  holder?.controller.abort("superseded" satisfies TurnStop);
  const turn: RunningTurn = {
    promptId: messageId,
    socket,
    detachedTimer: null,
    calls: new Map(),
    snapshot: null,
    controller: new AbortController(),
    waitingOn: null,
  };
  // To the socket the turn has now: none while it is detached, and the one
  // that re-attached after that.
  const send = (message: unknown): void => {
    const to = turn.socket;
    if (to !== null && to.readyState === to.OPEN) {
      to.send(JSON.stringify(message));
    }
    relayToOthers(sessionId, to, message);
  };
  runningTurns.set(sessionId, turn);
  relayToOthers(sessionId, socket, {
    type: "ai_turn_started",
    id: messageId,
    sessionId,
    authorId: MOCK_TURN_AUTHOR,
    message: prompt.message,
  });
  try {
    await playClaimedTurn(prompt, turn, messageId, sessionId, imageKeys, send);
  } finally {
    if (turn.detachedTimer !== null) clearTimeout(turn.detachedTimer);
    if (runningTurns.get(sessionId) === turn) runningTurns.delete(sessionId);
    relayToOthers(sessionId, turn.socket, {
      type: "ai_turn_ended",
      id: messageId,
      sessionId,
    });
  }
}

/** The turn itself, once it holds its chat. */
async function playClaimedTurn(
  prompt: {
    message?: unknown;
    reportUsage?: boolean;
    reportTimings?: boolean;
    hidden?: boolean;
    serverTools?: unknown;
    proposal?: unknown;
  },
  turn: RunningTurn,
  messageId: string,
  sessionId: string,
  imageKeys: string[],
  send: (message: unknown) => void,
): Promise<void> {
  const { signal } = turn.controller;
  /** Settles when the turn is stopped: raced against every wait below. */
  const stopped = new Promise<"stopped">((resolve) => {
    if (signal.aborted) resolve("stopped");
    signal.addEventListener("abort", () => resolve("stopped"), { once: true });
  });
  let session = state.aiSessions.get(sessionId);
  if (session) {
    session.updatedAt = nowIso();
  } else {
    session = {
      id: sessionId,
      name: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      messages: [],
      transcript: [],
      transcriptSeq: 1,
    };
    state.aiSessions.set(sessionId, session);
  }
  const startedAt = Date.now();
  const turnId = randomUUID();
  /**
   * The turn's part of the chat's log, held until the next save as home's
   * `TurnLog` holds it: a step's text and calls are written with the round
   * of tools after it (`saveCheckpoint`), and the rest when the turn ends.
   */
  const held: MockTranscriptDraft[] = [];
  const chatSession = session;
  const save = () => {
    for (const entry of held.splice(0)) {
      chatSession.transcript.push({
        ...entry,
        seq: chatSession.transcriptSeq++,
      });
    }
  };
  let iteration = 1;
  /** The step's text so far: an entry of its own once the step is over. */
  let stepText = "";
  turn.snapshot = () => ({
    turnId,
    afterSeq: chatSession.transcript.reduce<number | null>(
      (last, entry) => (entry.turnId === turnId ? entry.seq : last),
      null,
    ),
    entries: [...held],
    streaming: { text: stepText, thinking: "" },
  });
  const endStep = () => {
    if (stepText !== "") {
      held.push({
        kind: "text",
        turnId,
        iteration,
        text: stepText,
        partial: false,
      });
    }
    stepText = "";
  };
  const asked: MockAiSession["messages"][number] = {
    role: "user",
    content: promptTextOf(prompt.message),
    toolCalls: [],
  };
  session.messages.push(asked);
  held.push({
    kind: "user",
    turnId,
    from: "person",
    messageId: randomUUID(),
    content: asked.content,
    authorId: null,
  });
  // The question is saved before the model is asked.
  save();
  const script = (prompt.hidden === true
    ? state.aiHiddenScripts
    : state.aiScripts
  ).shift() ?? {
    steps: [],
    response:
      prompt.hidden === true
        ? "No script was queued for this hidden prompt."
        : "No script was queued for this turn.",
  };
  let timedSteps = 0;
  /** What the turn has written so far: kept if it is stopped. */
  let written = "";
  /** The last `renderId` a tool of this turn answered with. */
  let lastRenderId: string | null = null;
  // The proposal the Studio is in, for the code tools that read; each
  // directory's instructions once in this turn.
  const inProposal =
    typeof prompt.proposal === "string"
      ? (state.proposals.get(prompt.proposal) ?? null)
      : null;
  const given = createDirectoryInstructionsGiven();
  for (const step of script.steps) {
    if (signal.aborted) break;
    if (step.type === "text") {
      written += step.text;
      stepText += step.text;
      send({ type: "ai_streaming", id: messageId, chunk: step.text });
      continue;
    }
    if (step.type === "pause") {
      await Promise.race([
        new Promise((resolve) => setTimeout(resolve, step.ms)),
        stopped,
      ]);
      continue;
    }
    if (step.type === "hold") {
      await Promise.race([released(step.name), stopped]);
      continue;
    }
    if (step.type === "usage") {
      if (prompt.reportUsage) {
        send({
          type: "ai_usage",
          id: messageId,
          outputTokens: step.outputTokens,
          estimated: step.estimated ?? false,
        });
      }
      continue;
    }
    const toolCallId = randomUUID();
    const args = substituteImageKeys(
      step.arguments ?? {},
      imageKeys,
      lastRenderId,
    );
    /*
     * A tool the Studio lets the server run (`serverTools`), and that the
     * server knows how to: run here, as valbuild/home#455 does. The Studio
     * is told with `ai_tool_activity`, and what the tool changed, and is
     * never sent the call.
     */
    const serverTools = Array.isArray(prompt.serverTools)
      ? prompt.serverTools
      : [];
    const onServer = Object.hasOwn(MOCK_SERVER_TOOLS, step.name)
      ? MOCK_SERVER_TOOLS[step.name]
      : undefined;
    const runsHere =
      !CODE_READ_TOOLS.includes(step.name) || inProposal !== null;
    if (
      state.aiServerTools &&
      onServer !== undefined &&
      runsHere &&
      serverTools.includes(step.name)
    ) {
      send({
        type: "ai_tool_activity",
        id: messageId,
        toolCallId,
        name: step.name,
        status: "pending",
        arguments: args,
      });
      const ran = await onServer(args, {
        session,
        proposal: inProposal,
        given,
      });
      if (ran.changed !== undefined) send(ran.changed);
      send({
        type: "ai_tool_activity",
        id: messageId,
        toolCallId,
        name: step.name,
        status: ran.isError ? "error" : "complete",
      });
      state.aiToolCalls.push({
        name: step.name,
        arguments: args,
        result: ran.result,
        isError: ran.isError,
        hidden: prompt.hidden === true,
        onServer: true,
      });
      asked.toolCalls?.push({
        toolCallId,
        name: step.name,
        isError: ran.isError,
      });
      continue;
    }
    const answered = new Promise<{ result: unknown; isError: boolean }>(
      (resolve) => {
        pendingToolResults.set(toolCallId, resolve);
        const timeoutMs =
          step.timeoutMs === undefined
            ? DEFAULT_TOOL_TIMEOUT_MS
            : step.timeoutMs;
        if (timeoutMs !== null) {
          setTimeout(() => {
            if (pendingToolResults.delete(toolCallId)) {
              resolve({
                result: { error: `Timed out waiting for ${step.name}` },
                isError: true,
              });
            }
          }, timeoutMs).unref();
        }
      },
    );
    const calledAt = Date.now();
    endStep();
    held.push({
      kind: "tool_call",
      turnId,
      iteration,
      toolCallId,
      name: step.name,
      arguments: args,
    });
    turn.calls.set(toolCallId, {
      name: step.name,
      arguments: args,
      sent: turn.socket !== null,
    });
    if (step.loseAnswer === true) answersToLose.add(toolCallId);
    send({
      type: "ai_tool_call",
      id: messageId,
      toolCallId,
      name: step.name,
      arguments: args,
    });
    turn.waitingOn = { name: step.name, onPerson: step.timeoutMs === null };
    const answer = await Promise.race([answered, stopped]);
    turn.waitingOn = null;
    turn.calls.delete(toolCallId);
    if (answer === "stopped") {
      pendingToolResults.delete(toolCallId);
      break;
    }
    /*
     * The service's own timings (valbuild/home, `ai_step_timing`), only when
     * the prompt asked: a reply that made this call, then the round of tools.
     * The reply's numbers are made up, since no model ran; the round's is the
     * real wait for the Studio's answer.
     */
    if (prompt.reportTimings) {
      timedSteps += 1;
      send({
        type: "ai_step_timing",
        id: messageId,
        kind: "reply",
        step: timedSteps,
        totalMs: 0,
        firstByteMs: 0,
        firstOutputMs: 0,
        inputTokens: 1000,
        cacheReadTokens: 900,
        outputTokens: 10,
        toolCalls: [step.name],
      });
      send({
        type: "ai_step_timing",
        id: messageId,
        kind: "tools",
        step: timedSteps,
        totalMs: Date.now() - calledAt,
        afterMs: 0,
        toolCalls: [step.name],
      });
    }
    state.aiToolCalls.push({
      name: step.name,
      arguments: args,
      result: answer.result,
      isError: answer.isError,
      hidden: prompt.hidden === true,
      onServer: false,
    });
    asked.toolCalls?.push({
      toolCallId,
      name: step.name,
      isError: answer.isError,
    });
    held.push({
      kind: "tool_result",
      turnId,
      iteration,
      toolCallId,
      name: step.name,
      isError: answer.isError,
      output: JSON.stringify(answer.result),
      truncated: false,
    });
    // The round of tools is over: saved, and the next text is a new step.
    save();
    iteration += 1;
    // At the top, or under `result` where the Studio added notices to the
    // answer (`withToolNotices`).
    const renderId: unknown =
      Reflect.get(Object(answer.result), "renderId") ??
      Reflect.get(
        Object(Reflect.get(Object(answer.result), "result")),
        "renderId",
      );
    if (typeof renderId === "string") lastRenderId = renderId;
  }
  /**
   * Stream the reply, then close the turn — in that order, as the real service
   * does.
   *
   * `ai_response` alone would not put the text on screen: the Studio appends the
   * response body only when nothing has streamed under that message id yet, and a
   * turn that called a tool has already claimed the id. So a reply sent only as
   * `ai_response` renders as an empty assistant message, which is not what an
   * editor would ever see.
   */
  if (signal.aborted) {
    // Saved as far as it got, as the service saves a stopped turn.
    if (written !== "") {
      session.messages.push({ role: "assistant", content: written });
    }
    if (stepText !== "") {
      held.push({
        kind: "text",
        turnId,
        iteration,
        text: stepText,
        partial: true,
      });
    }
    held.push({
      kind: "turn_ended",
      turnId,
      reason:
        (signal.reason as TurnStop) === "cancelled"
          ? "cancelled"
          : "disconnected",
      outputTokens: script.outputTokens ?? null,
      elapsedMs: Date.now() - startedAt,
    });
    save();
    // Only Stop is answered: a closed socket has nobody to tell, and a turn
    // taken over is the next prompt's to answer.
    if ((signal.reason as TurnStop) === "cancelled") {
      send({
        type: "ai_cancelled",
        id: messageId,
        sessionId,
        partialResponse: written,
      });
    }
    return;
  }
  if (script.fail !== undefined) {
    // Saved as far as it got, as a stopped turn is.
    if (written !== "") {
      session.messages.push({ role: "assistant", content: written });
    }
    endStep();
    held.push({
      kind: "turn_ended",
      turnId,
      reason: "error",
      outputTokens: script.outputTokens ?? null,
      elapsedMs: Date.now() - startedAt,
    });
    save();
    send({
      type: "ai_error",
      id: messageId,
      code: "internal_error",
      message: script.fail,
    });
    return;
  }
  const response = script.response ?? "Done.";
  session.messages.push({ role: "assistant", content: response });
  // The reply is the last step's text: what streamed in it, then the rest.
  stepText += response;
  endStep();
  held.push({
    kind: "turn_ended",
    turnId,
    reason: "done",
    outputTokens: script.outputTokens ?? null,
    elapsedMs: Date.now() - startedAt,
  });
  save();
  send({ type: "ai_streaming", id: messageId, chunk: response });
  send({
    type: "ai_response",
    id: messageId,
    sessionId,
    response,
    ...(script.outputTokens !== undefined
      ? { metadata: { outputTokens: script.outputTokens } }
      : {}),
  });
}

// #endregion

// #region publish jobs

/**
 * Publishing as a queued job (valbuild/home, docs/technical/publishing.md, "A
 * publish job"), as a CONNECTED project whose build is CI's.
 *
 * ```
 * POST /v1/{project}/publish-token   the api key, traded for a publish token
 * POST /v1/publish-requests          a press: the request, and its job
 * GET  /v1/publish-requests/{id}     where it is
 * POST /v1/publish-jobs/next         a free tab asks for queued work
 * POST /v1/publish-jobs/{id}/prepare the job's sources, from the Val server
 * POST /v1/publish-jobs/{id}/steps   the tab's reports
 * ```
 *
 * The publish API is not under `/v1/{project}`: a publish token names the
 * project, so the routes do not. Only the exchange is, with the api key.
 *
 * Why only connected, and with no build: a managed job needs a deployment that
 * embeds its source (`/publish-job-prepare` refuses one that does not), and
 * `examples/next` is not that. The managed path, tab build and all, is driven
 * by valbuild/home's `pnpm loop`. What this exercises is the Val server's half
 * -- what `/publish-job-prepare` computes and sends -- and the Studio's press,
 * track and Live.
 *
 * So the prepare is where this differs from `/commit`, as content's does: it
 * puts the job's REMOTE files in remote storage before anything is recorded
 * (`uploadPatchRemoteFiles` in home), and a file it cannot find fails the job
 * there. Without `tabBuilds` content then seals at once, and so does this.
 *
 * Simplified where nothing here could tell: a failed step fails the job at
 * once rather than after content's three attempts, and a job takes every
 * pending patch rather than content's forward closure.
 */

function publishTokenOf(req: IncomingMessage): string | null {
  const auth = req.headers["authorization"];
  if (typeof auth !== "string" || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice("Bearer ".length);
  return state.publishTokens.has(token) ? token : null;
}

/**
 * `GET /v1/project-source`, with a publish token: the live build's files, BY
 * VERSION. A strong `ETag` -- the sha256 of the answer, as `home` sends it --
 * and a 304 with no body to a matching `If-None-Match` (`*`, a list, `W/`
 * ignored), so the Studio's code tools can ask on every call.
 */
async function projectSource(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (state.projectSourceDelayMs > 0) {
    await new Promise((resolve) =>
      setTimeout(resolve, state.projectSourceDelayMs),
    );
  }
  const body = {
    files: state.projectSource,
    publicFiles: null,
    publicPaths: null,
  };
  const etag = `"${sha(JSON.stringify(body))}"`;
  const held = req.headers["if-none-match"];
  const opaque = (tag: string) => tag.trim().replace(/^W\//, "");
  const matches =
    typeof held === "string" &&
    held
      .split(",")
      .some((tag) => tag.trim() === "*" || opaque(tag) === opaque(etag));
  const headers = {
    ETag: etag,
    "Cache-Control": "no-cache",
    ...corsHeaders(res),
  };
  if (matches) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(200, {
    ...headers,
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** `POST /v1/{project}/publish-token`, with the api key. */
const publishToken: Handler = (req, res) => {
  const token = `mock-publish-${randomUUID()}`;
  state.publishTokens.add(token);
  json(res, 200, {
    token,
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    publicProjectId: PUBLIC_PROJECT_ID,
    productionUrl: null,
  });
};

function tabJobOf(job: MockPublishJob) {
  return { id: job.id, step: job.step, base: job.base, patches: job.patches };
}

/** Tell every Studio a job moved. A nudge: they re-read their requests. */
function nudgeJob(job: MockPublishJob): void {
  broadcast({
    type: "publish-job",
    job: { id: job.id, status: job.done ?? "running" },
  });
}

/** Every patch not yet applied, and not held by a job in flight. */
function pendingForJob(): string[] {
  const held = new Set<string>();
  for (const job of state.publishJobs.values()) {
    if (job.done === null) job.patches.forEach((id) => held.add(id));
  }
  return patchesOn(PROJECT_BRANCH)
    .filter((patch) => !patch.applied && !held.has(patch.patchId))
    .map((patch) => patch.patchId);
}

function jobInFlight(): MockPublishJob | null {
  for (const job of state.publishJobs.values()) {
    if (job.done === null) return job;
  }
  return null;
}

/**
 * Start a job for every queued request, if none is in flight, held by `tab`.
 * Answers the job, or null when there is none to start.
 */
function startJob(tab: string): MockPublishJob | null {
  if (jobInFlight() !== null) return null;
  const queued = [...state.publishRequests.values()].filter(
    (request) => request.status.kind === "queued",
  );
  if (queued.length === 0) return null;
  const patches = pendingForJob();
  if (patches.length === 0) {
    for (const request of queued) {
      request.status = { kind: "nothing-to-publish" };
    }
    return null;
  }
  const job: MockPublishJob = {
    id: `job-${randomUUID()}`,
    tab,
    step: "prepare",
    base: state.headCommitSha,
    patches,
    requestIds: queued.map((request) => request.requestId),
    prepared: null,
    done: null,
  };
  state.publishJobs.set(job.id, job);
  for (const request of queued) {
    request.status = { kind: "publishing" };
    request.jobId = job.id;
  }
  nudgeJob(job);
  return job;
}

function failJob(job: MockPublishJob, message: string): void {
  job.step = null;
  job.done = "failed";
  for (const requestId of job.requestIds) {
    const request = state.publishRequests.get(requestId);
    if (request) {
      request.status = {
        kind: "failed",
        message,
        actions: ["try-again", "discard"],
        job: job.id,
      };
    }
  }
  nudgeJob(job);
}

/** The seal: the prepared sources recorded as a commit, and every press Live. */
function sealJob(job: MockPublishJob): { error: string } | null {
  if (job.prepared === null) return { error: "The job was never prepared." };
  if (state.failNextSeal !== null) {
    const error = state.failNextSeal;
    state.failNextSeal = null;
    return { error };
  }
  const recorded = recordCommit({
    ...job.prepared,
    message: `Publish job ${job.id}`,
    committer: "publish-job",
    appliedPatches: { [job.id]: job.patches },
  });
  if ("error" in recorded) return recorded;
  job.step = null;
  job.done = "sealed";
  for (const requestId of job.requestIds) {
    const request = state.publishRequests.get(requestId);
    if (request) {
      request.status = { kind: "live", commit: recorded.commitSha };
    }
  }
  nudgeJob(job);
  return null;
}

/** The job a tab reports on, or the answer that it is not this tab's. */
function heldJob(
  res: ServerResponse,
  jobId: string,
  tab: string | undefined,
): MockPublishJob | null {
  const job = state.publishJobs.get(jobId);
  if (!job || job.done !== null || job.tab !== tab) {
    json(res, 200, { job: null });
    return null;
  }
  return job;
}

async function publishApi(
  req: IncomingMessage,
  res: ServerResponse,
  rest: string,
): Promise<void> {
  if (publishTokenOf(req) === null) {
    json(res, 401, { message: "Not a publish token" });
    return;
  }
  const route = `${req.method} ${rest}`;
  if (route === "GET /project-source") {
    await projectSource(req, res);
    return;
  }
  if (
    route === "POST /publish-requests" ||
    route === "POST /publish-requests/try-again"
  ) {
    const body = await readJsonBody<{ requestId?: string; tab?: string }>(req);
    if (!body?.requestId || !body.tab) {
      json(res, 400, { message: "requestId and tab are required" });
      return;
    }
    // Idempotent on the request id, as content's press is.
    const existing = state.publishRequests.get(body.requestId);
    if (existing) {
      const job = existing.jobId ? state.publishJobs.get(existing.jobId) : null;
      json(res, 200, {
        request: existing.status,
        job:
          job && job.done === null && job.tab === body.tab
            ? tabJobOf(job)
            : null,
      });
      return;
    }
    const request: MockPublishRequest = {
      requestId: body.requestId,
      status: { kind: "queued" },
      jobId: null,
    };
    state.publishRequests.set(request.requestId, request);
    const job = startJob(body.tab);
    json(res, 200, {
      request: request.status,
      job:
        job && job.requestIds.includes(request.requestId)
          ? tabJobOf(job)
          : null,
    });
    return;
  }
  const requestMatch = rest.match(/^\/publish-requests\/([A-Za-z0-9_-]+)$/);
  if (req.method === "GET" && requestMatch) {
    const request = state.publishRequests.get(requestMatch[1]);
    if (!request) {
      json(res, 404, { message: "No such request" });
      return;
    }
    json(res, 200, { request: request.status });
    return;
  }
  if (route === "POST /publish-jobs/next") {
    const body = await readJsonBody<{ tab?: string }>(req);
    const job = body?.tab ? startJob(body.tab) : null;
    json(res, 200, { job: job ? tabJobOf(job) : null });
    return;
  }
  if (route === "GET /ci-runs/newest") {
    json(res, 200, { run: null });
    return;
  }
  const jobMatch = rest.match(
    /^\/publish-jobs\/([A-Za-z0-9_-]+)\/(prepare|steps|renew|cancel|discard)$/,
  );
  if (req.method !== "POST" || !jobMatch) {
    json(res, 404, { message: `Unhandled publish API route: ${route}` });
    return;
  }
  const [, jobId, action] = jobMatch;
  if (action === "prepare") {
    const body = await readJsonBody<
      Pick<
        CommitBody,
        | "patchedSourceFiles"
        | "patchedBinaryFilesDescriptors"
        | "root"
        | "modules"
      > & { tab?: string; tabBuilds?: true }
    >(req);
    const job = heldJob(res, jobId, body?.tab);
    if (!job || !body) return;
    if (job.step !== "prepare") {
      json(res, 200, { job: tabJobOf(job) });
      return;
    }
    /*
     * The remote files first, before anything is recorded, as content's
     * prepare does: a ref whose bytes were never uploaded remote fails the
     * job HERE, with the 502 the tab reads as "content has counted it".
     */
    const binaries = binaryFilesOf(body);
    if ("error" in binaries) {
      failJob(job, binaries.error);
      json(res, 502, { message: binaries.error });
      return;
    }
    for (const file of binaries.files) {
      if (file.remote) state.remoteFiles.set(file.filePath, file.base64);
    }
    job.prepared = {
      patchedSourceFiles: body.patchedSourceFiles,
      patchedBinaryFilesDescriptors: body.patchedBinaryFilesDescriptors,
      root: body.root,
      modules: body.modules,
      appliedPatches: {},
      message: "",
      committer: "",
    };
    if (body.tabBuilds === true) {
      job.step = "build";
      json(res, 200, { job: tabJobOf(job) });
      return;
    }
    // CI builds the push: content's from here, and sealed now.
    const sealed = sealJob(job);
    if (sealed !== null) {
      failJob(job, sealed.error);
      json(res, 502, { message: sealed.error });
      return;
    }
    json(res, 200, { job: tabJobOf(job) });
    return;
  }
  if (action === "steps") {
    const body = await readJsonBody<{
      tab?: string;
      step?: "prepare" | "build" | "upload";
      ok?: boolean;
      noBuild?: true;
      message?: string;
    }>(req);
    const job = heldJob(res, jobId, body?.tab);
    if (!job || !body) return;
    if (body.ok !== true) {
      failJob(job, body.message ?? `The ${body.step} step failed.`);
      json(res, 200, { job: null });
      return;
    }
    if (
      body.step === "build" &&
      job.step === "build" &&
      body.noBuild !== true
    ) {
      job.step = "upload";
    } else if (
      (body.step === "build" && body.noBuild === true) ||
      (body.step === "upload" && job.step === "upload")
    ) {
      const sealed = sealJob(job);
      if (sealed !== null) failJob(job, sealed.error);
    }
    json(res, 200, { job: tabJobOf(job) });
    return;
  }
  if (action === "renew") {
    const body = await readJsonBody<{ tab?: string }>(req);
    const job = state.publishJobs.get(jobId);
    json(res, 200, {
      renewed: !!job && job.done === null && job.tab === body?.tab,
    });
    return;
  }
  if (action === "cancel") {
    const job = state.publishJobs.get(jobId);
    const cancelled = !!job && job.done === null;
    if (job && cancelled) {
      job.step = null;
      job.done = "cancelled";
      for (const requestId of job.requestIds) {
        const request = state.publishRequests.get(requestId);
        if (request) request.status = { kind: "cancelled" };
      }
      nudgeJob(job);
    }
    json(res, 200, { cancelled });
    return;
  }
  // discard: the failed job's changes, gone from the chain.
  const job = state.publishJobs.get(jobId);
  if (job && job.done === "failed") {
    const discardedOn = new Set<string>();
    for (const patchId of job.patches) {
      const patch = state.patches.get(patchId);
      if (patch) discardedOn.add(patch.branch);
      state.patches.delete(patchId);
    }
    for (const branch of discardedOn) bumpChainVersion(branch);
    broadcastChain();
  }
  json(res, 200, { stillHeld: [] });
}

// #endregion

// #region control plane

/**
 * `/__test__/*` — the events no editor action can produce.
 *
 * Deployments and pushed commits come from CI in production. A test that wants
 * to see the Studio react to one has to be able to say so, and this is where it
 * says it. Everything here also pushes down the WebSocket, because that is how a
 * running Studio finds out.
 */
// #region proposals

/**
 * A proposal, as `home` keeps one (`docs/technical/proposals.md`, "The
 * tables"): an editor-managed
 * branch of the project's content, `val/p/<name>`, with a chain of patches
 * of its own, saves that are commits on that branch, staged code, and the
 * saved state the platform serves its address from.
 *
 * What the mock does NOT do, and `scenarios/README.md` lists: no builds (a
 * staging is recorded, never built, so `buildRequired` stays true until a
 * build made elsewhere is handed in with `POST /build`), no render check, no
 * repository (Commit is recorded, not pushed; somebody's push is the control
 * plane's, and taking it in reads the files it was handed), no moves of the
 * site's changes at a merge, and a merge sealed at the press -- no publish
 * job, no tab, no merge-prepare.
 */
type MockProposal = {
  name: string;
  branch: string;
  displayName: string;
  description: string | null;
  ownerId: string | null;
  status: "open" | "merged" | "closed";
  createdAt: string;
  updatedAt: string;
  /** When it was merged or closed, as home records it (`merged_at`, `closed_at`). */
  finishedAt?: string | null;
  /** The create's id: the same create sent again answers this proposal. */
  requestId: string;
  /** The site's head when it was opened. */
  base: string;
  /**
   * What its saves and stagings left, as `readProposalSaved` reads it in
   * `home`: the last commit on the branch, each module's Source as of it,
   * and every file written (`null`: deleted). The overlay the platform
   * serves the address from is made of exactly this
   * (`val/proposalOverlay.ts`), so the mock keeps it current on every write
   * rather than running an overlay job.
   */
  saved: {
    commit: string | null;
    modules: Record<string, unknown>;
    files: Record<string, string | null>;
  };
  /** The commits on its branch, oldest first: its saves and stagings. */
  commits: string[];
  /** Paths staged as code, in the order first staged. */
  staged: string[];
  /**
   * Val Build's build of the staged files, when it failed: what content
   * says of it until a build of other files is asked for.
   */
  serverBuild:
    | { state: "failed"; inputs: string; error: string }
    /** Asked for and not served yet: set by a test (`mock.proposalBuild`). */
    | { state: "pending"; inputs: string; error: null }
    | null;
  /**
   * Code mode (the code-mode contract, valbuild/home): the proposal's, for
   * everyone in it. Content only stores the flag: the save before turning it
   * on, and before each code write, is Val's server's.
   */
  codeMode: { on: boolean; changedBy: string | null; changedAt: string | null };
  /**
   * Where the platform serves it, once a test has said (`site-code`): what
   * a Studio goes to when it opens the proposal.
   */
  address?: string;
  /** What `GET /proposals/:name` lists in `events`: code mode and commits. */
  events: MockProposalEvent[];
  /**
   * Its git branch, `val/p/<name>`, in a connected project. Saves and
   * stagings do not push: only Commit and Publish do.
   */
  git: {
    /** The last Commit Val made; `null` before the first. */
    committed: {
      sha: string;
      url: string;
      save: string | null;
      by: string | null;
      at: string | null;
    } | null;
    /**
     * Somebody else's push to the branch, which Val has not seen: set by the
     * control plane (`/__test__/proposals/:name/push`), and why Commit is
     * refused (`someone-pushed`) until a test clears it.
     */
    theirs: {
      sha: string;
      url: string;
      message: string | null;
      author: {
        name: string | null;
        email: string | null;
        login: string | null;
        avatarUrl: string | null;
      } | null;
      at: string | null;
      /**
       * What their push changed, as project paths (`null`: deleted): what
       * taking it in stages. Kept here, never sent: home reads it from
       * GitHub's compare of `expected` and their tip.
       */
      files: Record<string, string | null>;
    } | null;
    /**
     * The last push of somebody else's that was taken in, and the lists its
     * answer gave (`already` answers them again). `building` until a build of
     * what the proposal holds is served.
     */
    takenIn: {
      sha: string;
      url: string;
      by: string | null;
      at: string | null;
      building: boolean;
      answer: TakePushLists;
      /**
       * The text each file had when it was taken in: a file still holding it
       * was not changed by the proposal, so their next push takes it again
       * rather than keeping it (contract v2, 3).
       */
      files: Record<string, string | null>;
    } | null;
  };
  /** The build its address serves, once one is (`POST /build`). */
  built: { hash: string; inputs: string } | null;
};

/** What a take-in lists: home's `ProposalTakePushJson`, without the proposal. */
type TakePushLists = {
  commit: string | null;
  taken: {
    path: string;
    change: "added" | "modified" | "deleted";
    binary: boolean;
  }[];
  keptOurs: { path: string; reason: "both-changed" | "val-content" }[];
  notTaken: { path: string; reason: string }[];
  rewritten: boolean;
  merges: string[];
};

type MockProposalEvent =
  | {
      kind: "code-mode";
      actorId: string;
      at: string;
      data: { on: boolean };
    }
  | {
      kind: "committed";
      actorId: string;
      at: string;
      data: { gitSha: string; save: string; message: string; publish: boolean };
    }
  | {
      kind: "push-taken";
      actorId: string;
      at: string;
      data: { gitSha: string } & TakePushLists;
    };

/** A new proposal's code mode and git, before anything happened to either. */
function freshProposalState(): Pick<
  MockProposal,
  "codeMode" | "events" | "git" | "built" | "serverBuild"
> {
  return {
    codeMode: { on: false, changedBy: null, changedAt: null },
    events: [],
    git: { committed: null, theirs: null, takenIn: null },
    built: null,
    serverBuild: null,
  };
}

/** Where the mock's repository is, for the urls a commit answers with. */
const MOCK_REPO_URL = "https://github.com/valbuild/mock-site";

function proposalOnBranch(branch: string): MockProposal | null {
  for (const proposal of state.proposals.values()) {
    if (proposal.branch === branch) return proposal;
  }
  return null;
}

/** The commits on a proposal's branch up to and including `commit`. */
function savesUpTo(proposal: MockProposal, commit: string): Set<string> {
  const at = proposal.commits.indexOf(commit);
  return new Set(at === -1 ? [] : proposal.commits.slice(0, at + 1));
}

function stagedJson(proposal: MockProposal) {
  const inputs =
    proposal.staged.length === 0
      ? null
      : // 64 hex, as `home`'s `stagedInputs` is: a staged schema names it.
        sha(
          JSON.stringify(
            proposal.staged.map((path) => [path, proposal.saved.files[path]]),
          ),
        );
  return {
    files: proposal.staged,
    inputs,
    // Nothing here builds: what is staged is served only once a build of
    // exactly these inputs is handed in (`POST /build`).
    buildRequired: inputs !== null && proposal.built?.inputs !== inputs,
  };
}

/**
 * A write to a merged or closed proposal, refused as home refuses it
 * (`content/src/val/proposalFinished.ts`): 409 with `details.code:
 * "proposal-finished"`, how and when. True when it was refused.
 */
function refusedAsFinished(
  res: ServerResponse,
  proposal: MockProposal,
): boolean {
  if (proposal.status === "open") return false;
  const at = proposal.finishedAt ?? proposal.updatedAt;
  json(res, 409, {
    statusCode: 409,
    message: `Conflict: this proposal is ${proposal.status}`,
    details: {
      code: "proposal-finished",
      status: proposal.status,
      at,
      ...(proposal.status === "merged" ? { continuedIn: null } : {}),
    },
  });
  return true;
}

function proposalJson(proposal: MockProposal, read = false) {
  return {
    name: proposal.name,
    branch: proposal.branch,
    displayName: proposal.displayName,
    description: proposal.description,
    ownerId: proposal.ownerId,
    ownerIds: proposal.ownerId === null ? [] : [proposal.ownerId],
    status: proposal.status,
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
    closedAt:
      proposal.status === "closed"
        ? (proposal.finishedAt ?? proposal.updatedAt)
        : null,
    mergedAt:
      proposal.status === "merged"
        ? (proposal.finishedAt ?? proposal.updatedAt)
        : null,
    address:
      proposal.address ?? state.proposalAddresses.get(proposal.name) ?? null,
    changes: patchesOn(proposal.branch).filter((patch) => !patch.applied)
      .length,
    kind: "editor",
    codeMode: proposal.codeMode,
    built: proposal.built,
    ...(proposal.serverBuild !== null
      ? { serverBuild: proposal.serverBuild }
      : {}),
    pushedGitSha: proposal.git.committed?.sha ?? null,
    ...(read
      ? { staged: stagedJson(proposal), git: proposalGitJson(proposal) }
      : {}),
  };
}

/**
 * `git` on a read of one proposal: `null` in a project with no repository
 * (managed). Read from content's own rows, never from GitHub, so somebody
 * else's push is found by Commit, not shown here.
 */
function proposalGitJson(proposal: MockProposal) {
  if (SOURCE_MODE === "managed") return null;
  const head = proposal.saved.commit;
  const committed = proposal.git.committed;
  const takenIn = proposal.git.takenIn;
  return {
    branch: proposal.branch,
    branchUrl: `${MOCK_REPO_URL}/tree/${proposal.branch}`,
    committed,
    head,
    uncommitted: head !== null && committed?.save !== head,
    takenIn:
      takenIn === null
        ? null
        : {
            sha: takenIn.sha,
            url: takenIn.url,
            by: takenIn.by,
            at: takenIn.at,
            building: takenIn.building,
          },
  };
}

/** Their commit as home sends it: `theirs` without what the mock keeps of it. */
function theirsJson(theirs: NonNullable<MockProposal["git"]["theirs"]>) {
  const { files: _files, ...json } = theirs;
  return json;
}

/** As `commitRefusal` in home's `proposalGit.ts` words someone's push. */
function someonePushedRefusal(
  proposal: MockProposal,
  theirs: NonNullable<MockProposal["git"]["theirs"]>,
): { status: number; message: string; details: Record<string, unknown> } {
  const who = theirs.author?.name ?? theirs.author?.login ?? "Somebody";
  const at =
    theirs.at === null || Number.isNaN(new Date(theirs.at).getTime())
      ? null
      : `${new Date(theirs.at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return {
    status: 409,
    message: `${who} pushed to ${proposal.branch} (${theirs.sha.slice(0, 7)})${at !== null ? ` at ${at}` : ""}. Val does not commit over a push it has not seen.`,
    details: {
      code: "someone-pushed",
      branch: proposal.branch,
      branchUrl: `${MOCK_REPO_URL}/tree/${proposal.branch}`,
      expected: proposal.git.committed?.sha ?? proposal.base,
      theirs: theirsJson(theirs),
    },
  };
}

/** Why a commit of the proposal is refused, as `/commit` and `/merge` say it. */
type CommitRefusal = {
  status: number;
  body: {
    statusCode: number;
    message: string;
    details?: Record<string, unknown>;
  };
};

/**
 * `POST /proposals/:name/commit`, and the commit Publish makes first: the
 * proposal's saved state as one commit on its branch, on top of what Val
 * last pushed. Refused when somebody else pushed since (`someone-pushed`).
 * Not modeled: `committing` (one at a time is all a test makes),
 * `repository-refused`, `github-unavailable` and `no-git-root`.
 */
function commitProposal(
  proposal: MockProposal,
  input: { message: string; save?: string; by: string; publish: boolean },
):
  | {
      ok: true;
      commit: { sha: string; url: string; save: string; pushed: boolean };
    }
  | { ok: false; refusal: CommitRefusal } {
  // `home`'s `HttpError`: `{ statusCode, message, details }`.
  const refuse = (
    status: number,
    message: string,
    details?: Record<string, unknown>,
  ) => ({
    ok: false as const,
    refusal: {
      status,
      body: { statusCode: status, message, ...(details ? { details } : {}) },
    },
  });
  if (proposal.status !== "open") {
    return refuse(409, `The proposal is ${proposal.status}.`, {
      code: "not-open",
      status: proposal.status,
    });
  }
  if (SOURCE_MODE === "managed") {
    return refuse(
      409,
      "This project has no repository: there is nothing to commit to.",
      { code: "no-repository" },
    );
  }
  const head = proposal.saved.commit;
  if (head === null) {
    return refuse(
      409,
      "Nothing is saved in this proposal yet: save it first, then commit.",
      { code: "nothing-saved" },
    );
  }
  if (input.save !== undefined && input.save !== head) {
    return refuse(
      409,
      "Something was saved in this proposal since you looked: look again, then commit.",
      { code: "saved-since", head },
    );
  }
  const theirs = proposal.git.theirs;
  if (theirs !== null) {
    const pushed = someonePushedRefusal(proposal, theirs);
    return refuse(pushed.status, pushed.message, pushed.details);
  }
  const committed = proposal.git.committed;
  if (committed !== null && committed.save === head) {
    return {
      ok: true,
      commit: {
        sha: committed.sha,
        url: committed.url,
        save: head,
        pushed: false,
      },
    };
  }
  const gitSha = sha(
    `git:${proposal.branch}:${committed?.sha ?? proposal.base}:${head}`,
  ).slice(0, 40);
  const at = nowIso();
  proposal.git.committed = {
    sha: gitSha,
    url: `${MOCK_REPO_URL}/commit/${gitSha}`,
    save: head,
    by: input.by,
    at,
  };
  proposal.events.push({
    kind: "committed",
    actorId: input.by,
    at,
    data: {
      gitSha,
      save: head,
      message: input.message,
      publish: input.publish,
    },
  });
  return {
    ok: true,
    commit: {
      sha: gitSha,
      url: `${MOCK_REPO_URL}/commit/${gitSha}`,
      save: head,
      pushed: true,
    },
  };
}

/** Paths a proposal cannot hold, as home's take-in sorts them. */
const NOT_PROJECT_SOURCE =
  /^(node_modules|\.git|\.val|dist|\.output|\.vinxi)\//;

/**
 * `POST /proposals/:name/take-push` (home's take-push contract): somebody's
 * push to the proposal's branch brought in. Their changed files are staged
 * where the proposal did not change them; where it did, its version stays
 * (`keptOurs`). Their commit becomes what Val expects at the branch, so the
 * next Commit goes on top of it. Content does not build: the Studio does, and
 * `git.takenIn.building` -- which Publish waits for -- stays until a build of
 * what the proposal holds is handed in (`POST /build`).
 *
 * The mock does not model `too-many-files` beyond counting, `unreadable`,
 * `github-unavailable`, `committing`, `no-git-root`, rewritten history,
 * merge commits, binary files, or plan refusals.
 */
async function proposalTakePush(
  req: IncomingMessage,
  res: ServerResponse,
  proposal: MockProposal,
  owner: string | null,
): Promise<void> {
  const body = await readJsonBody<{ sha?: unknown }>(req);
  const theirSha = body?.sha;
  if (typeof theirSha !== "string" || !/^[0-9a-f]{40}$/.test(theirSha)) {
    json(res, 400, { message: "The body must be { sha } with a 40-hex sha." });
    return;
  }
  if (owner === null) {
    json(res, 403, {
      message: "Proposals are changed by people: this credential names nobody",
    });
    return;
  }
  const refuse = (
    status: number,
    message: string,
    details: Record<string, unknown>,
  ) => json(res, status, { statusCode: status, message, details });
  if (proposal.status !== "open") {
    refuse(409, `The proposal is ${proposal.status}.`, {
      code: "not-open",
      status: proposal.status,
    });
    return;
  }
  if (SOURCE_MODE === "managed") {
    refuse(
      409,
      "This project has no repository: there is no push to take in.",
      {
        code: "no-repository",
      },
    );
    return;
  }
  const answerOf = (lists: TakePushLists, already: boolean) => {
    const takenIn = proposal.git.takenIn;
    return {
      theirs: {
        sha: takenIn?.sha ?? theirSha,
        url: takenIn?.url ?? `${MOCK_REPO_URL}/commit/${theirSha}`,
        message: null,
        author: null,
        at: takenIn?.at ?? null,
      },
      ...lists,
      already,
      proposal: proposalJson(proposal, true),
    };
  };
  const theirs = proposal.git.theirs;
  // Taken in already, by an earlier press, and still the tip: the same lists.
  const takenIn = proposal.git.takenIn;
  if (
    theirs === null &&
    takenIn?.sha === theirSha &&
    proposal.git.committed?.sha === theirSha
  ) {
    json(res, 200, answerOf(takenIn.answer, true));
    return;
  }
  if (theirs === null) {
    const tip = proposal.git.committed?.sha ?? proposal.base;
    refuse(
      409,
      `There is nothing to take in: ${proposal.branch} is where Val left it (${tip.slice(0, 7)}).`,
      { code: "nothing-to-take", tip },
    );
    return;
  }
  if (theirs.sha !== theirSha) {
    // Their push moved again: the new tip, to take in instead.
    const pushed = someonePushedRefusal(proposal, theirs);
    refuse(pushed.status, pushed.message, pushed.details);
    return;
  }
  const changed = Object.entries(theirs.files);
  if (changed.length > 1000) {
    refuse(
      409,
      `Their push changes ${changed.length} files, and Val takes in at most 1000 at a time.`,
      { code: "too-many-files", count: changed.length, max: 1000 },
    );
    return;
  }
  const lists: TakePushLists = {
    commit: null,
    taken: [],
    keptOurs: [],
    notTaken: [],
    rewritten: false,
    merges: [],
  };
  const toStage: Record<string, string | null> = {};
  for (const [filePath, text] of changed) {
    if (NOT_PROJECT_SOURCE.test(filePath)) {
      lists.notTaken.push({ path: filePath, reason: "not-project-source" });
      continue;
    }
    const ours = proposal.saved.files[filePath];
    // Changed by the proposal since their push started: not a file it holds
    // only because an earlier push of theirs was taken in.
    const oursChanged =
      ours !== undefined &&
      !(
        takenIn !== null &&
        filePath in takenIn.files &&
        takenIn.files[filePath] === ours
      );
    if (oursChanged && ours !== text) {
      // The proposal changed it too: Val's wins.
      const isContent =
        filePath.endsWith(".val.ts") &&
        `/${filePath}` in proposal.saved.modules;
      lists.keptOurs.push({
        path: filePath,
        reason: isContent ? "val-content" : "both-changed",
      });
      continue;
    }
    const onSite = await readRepoFile("/", filePath);
    lists.taken.push({
      path: filePath,
      change:
        text === null ? "deleted" : "value" in onSite ? "modified" : "added",
      binary: false,
    });
    if (ours !== text) toStage[filePath] = text;
  }
  const headBefore = proposal.saved.commit;
  const allCommitted =
    headBefore === null || proposal.git.committed?.save === headBefore;
  if (Object.keys(toStage).length > 0) {
    lists.commit = proposalCommit(
      proposal,
      owner,
      `Their push (${theirSha.slice(0, 7)})`,
    );
    for (const [filePath, text] of Object.entries(toStage)) {
      proposal.saved.files[filePath] = text;
      if (!proposal.staged.includes(filePath)) proposal.staged.push(filePath);
    }
  }
  const at = nowIso();
  // Their commit is the next Commit's parent. The branch holds exactly what
  // the proposal does only when nothing was kept or left out.
  const exact =
    lists.keptOurs.length === 0 && lists.notTaken.length === 0 && allCommitted;
  proposal.git.committed = {
    sha: theirs.sha,
    url: theirs.url,
    save: exact ? proposal.saved.commit : null,
    by: null,
    at: theirs.at,
  };
  proposal.git.theirs = null;
  proposal.git.takenIn = {
    sha: theirs.sha,
    url: theirs.url,
    by: owner,
    at,
    building: stagedJson(proposal).buildRequired,
    answer: lists,
    files: {
      ...(takenIn?.files ?? {}),
      ...Object.fromEntries(
        lists.taken.map((file) => [file.path, theirs.files[file.path] ?? null]),
      ),
    },
  };
  proposal.events.push({
    kind: "push-taken",
    actorId: owner,
    at,
    data: { gitSha: theirs.sha, ...lists },
  });
  proposal.updatedAt = at;
  json(res, 200, {
    ...answerOf(lists, false),
    theirs: theirsJson(theirs),
  });
}

/**
 * `POST /proposals/:name/build` with `{ publishId, inputs }`: a build of its
 * staged files, uploaded, served at its address. The mock builds and serves
 * nothing: it records that a build of these inputs is served, which is what
 * a taken-in push waits for.
 *
 * Any other body is Val Build's own build, which the mock makes only once a
 * test turned it on (`POST /__test__/server-builds`). Until then it answers
 * as content does for a project Val Build does not build
 * (`server-builds-off`), and the Studio says so: it builds nothing itself.
 */
/** What content answers for a project Val Build does not build. */
function serverBuildsOff(res: ServerResponse): void {
  json(res, 409, {
    statusCode: 409,
    message: "Val Build does not build this project.",
    details: { code: "server-builds-off" },
  });
}

async function proposalServeBuild(
  req: IncomingMessage,
  res: ServerResponse,
  proposal: MockProposal,
): Promise<void> {
  const body = await readJsonBody<{ publishId?: unknown; inputs?: unknown }>(
    req,
  );
  if (
    body?.publishId === undefined &&
    typeof body?.inputs === "string" &&
    state.serverBuild !== null
  ) {
    await proposalServerBuild(res, proposal, body.inputs, state.serverBuild);
    return;
  }
  if (typeof body?.publishId !== "string" || typeof body.inputs !== "string") {
    serverBuildsOff(res);
    return;
  }
  const inputs = stagedJson(proposal).inputs;
  if (inputs !== body.inputs) {
    json(res, 409, {
      statusCode: 409,
      message:
        "The proposal's files changed since this build was made. Build it again.",
    });
    return;
  }
  proposal.built = { hash: sha(body.publishId).slice(0, 12), inputs };
  if (proposal.git.takenIn !== null) proposal.git.takenIn.building = false;
  proposal.updatedAt = nowIso();
  json(res, 200, { proposal: proposalJson(proposal, true) });
}

/**
 * Val Build's own build of what a proposal stages, when a test turned it on
 * (`state.serverBuild`): answered once it is "built", after `delayMs`, as
 * content answers a build Val Build already finished -- `built` names these
 * inputs, which is what `buildProposalOnServer` waits for. A build of files
 * that are no longer what is staged is refused, as content refuses it.
 */
async function proposalServerBuild(
  res: ServerResponse,
  proposal: MockProposal,
  inputs: string,
  build: { delayMs: number; fail: string | null },
): Promise<void> {
  if (stagedJson(proposal).inputs !== inputs) {
    json(res, 409, {
      statusCode: 409,
      message: "The staged files changed since this was asked for.",
      details: { code: "inputs-moved" },
    });
    return;
  }
  if (build.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, build.delayMs));
  }
  if (build.fail !== null) {
    proposal.serverBuild = { state: "failed", inputs, error: build.fail };
    proposal.updatedAt = nowIso();
    json(res, 200, { proposal: proposalJson(proposal, true) });
    return;
  }
  proposal.serverBuild = null;
  proposal.built = {
    hash: sha(`server-build:${proposal.name}:${inputs}`).slice(0, 12),
    inputs,
  };
  if (proposal.git.takenIn !== null) proposal.git.takenIn.building = false;
  proposal.updatedAt = nowIso();
  state.serverBuildsMade.push({ proposal: proposal.name, inputs });
  json(res, 200, { proposal: proposalJson(proposal, true) });
}

/** A commit on a proposal's branch: a save, or a staging. */
function proposalCommit(
  proposal: MockProposal,
  committer: string,
  message: string | null,
): string {
  const parentCommitSha = proposal.saved.commit ?? proposal.base;
  const commitSha = sha(
    `${proposal.branch}:${parentCommitSha}:${state.commits.length}`,
  ).slice(0, 40);
  const record: MockCommit = {
    commitSha,
    clientCommitSha: commitSha,
    parentCommitSha,
    commitMessage: message,
    branch: proposal.branch,
    creator: committer,
    createdAt: nowIso(),
  };
  state.commits.push(record);
  proposal.commits.push(commitSha);
  proposal.saved.commit = commitSha;
  proposal.updatedAt = record.createdAt;
  return commitSha;
}

/** The repository path a commit's file is under: no leading slash, as the overlay names it. */
function repoPathOf(root: string | undefined, filePath: string): string {
  return path.posix.join(root || "/", filePath).replace(/^\/+/, "");
}

/**
 * `POST /proposals/:name/save` -- `postProposalSave`: `/commit`'s body and
 * answer, onto the proposal's branch. The site's files and head do not move.
 */
async function proposalSave(
  req: IncomingMessage,
  res: ServerResponse,
  proposal: MockProposal,
): Promise<void> {
  const body = await readJsonBody<CommitBody>(req);
  if (!body) {
    json(res, 400, { message: "Invalid commit body" });
    return;
  }
  if (body.newBranch !== undefined) {
    json(res, 400, { message: "A save in a proposal makes no branch." });
    return;
  }
  const applied = Object.values(body.appliedPatches ?? {}).flat();
  const notHere = applied.filter(
    (patchId) => state.patches.get(patchId)?.branch !== proposal.branch,
  );
  if (notHere.length > 0) {
    json(res, 400, {
      message: `Not this proposal's changes: ${notHere.join(", ")}`,
    });
    return;
  }
  const commitSha = proposalCommit(
    proposal,
    body.committer,
    body.message ?? null,
  );
  for (const patchId of applied) {
    const patch = state.patches.get(patchId);
    if (patch) patch.applied = { commitSha };
  }
  if (applied.length > 0) {
    bumpChainVersion(proposal.branch);
    // Its Studios learn the save applied them, as the site's do of a publish.
    broadcastChain(proposal.branch);
  }
  for (const [filePath, text] of Object.entries(
    body.patchedSourceFiles ?? {},
  )) {
    proposal.saved.files[repoPathOf(body.root, filePath)] = text;
  }
  for (const [moduleFilePath, module] of Object.entries(body.modules ?? {})) {
    proposal.saved.modules[moduleFilePath] = module.source;
  }
  json(res, 200, {
    updatedFiles: Object.keys(body.patchedSourceFiles ?? {}),
    commit: commitSha,
    branch: proposal.branch,
    ...(applied.length > 0
      ? { headVersion: chainVersionOf(proposal.branch) }
      : {}),
  });
}

/** `POST /proposals/:name/files` -- stage code: a commit on its branch. */
async function proposalStage(
  req: IncomingMessage,
  res: ServerResponse,
  proposal: MockProposal,
): Promise<void> {
  const body = await readJsonBody<{
    files?: Record<string, string | null>;
    message?: string;
    modules?: Record<string, unknown>;
    basedOn?: Record<string, string | null>;
  }>(req);
  const files = body?.files;
  if (!files || typeof files !== "object" || Object.keys(files).length === 0) {
    json(res, 400, { message: "files must name at least one file" });
    return;
  }
  // As `postProposalFiles` checks it (valbuild/home#369): only a module file
  // staged in the same request has a Source to record.
  for (const moduleFilePath of Object.keys(body?.modules ?? {})) {
    const at = moduleFilePath.replace(/^\/+/, "");
    if (moduleFilePath !== `/${at}` || typeof files[at] !== "string") {
      json(res, 400, {
        message: `Cannot record the Source of ${JSON.stringify(moduleFilePath)}: only a module file staged with it has one`,
      });
      return;
    }
  }
  /*
   * As `stageInProposal` checks it (valbuild/home): a path someone changed
   * since the writer read it -- its own text is not what `basedOn` names,
   * by home's `blobSha` -- refuses the staging, rather than overwrite it.
   */
  const moved = Object.entries(body?.basedOn ?? {})
    .filter(([filePath, sha]) => {
      const text = proposal.saved.files[filePath.replace(/^\/+/, "")];
      const now =
        typeof text === "string"
          ? createHash("sha256").update(JSON.stringify(text)).digest("hex")
          : null;
      return now !== sha;
    })
    .map(([filePath]) => filePath)
    .sort();
  if (moved.length > 0) {
    json(res, 409, {
      statusCode: 409,
      message: `${moved.join(", ")} changed in the proposal since it was read, so nothing was staged: read ${moved.length === 1 ? "it" : "them"} again, and make the change on what is there now.`,
      details: { code: "file-moved", paths: moved },
    });
    return;
  }
  const committer = req.headers["x-val-profile-id"];
  const commitSha = proposalCommit(
    proposal,
    typeof committer === "string" ? committer : "unknown",
    body?.message ?? null,
  );
  for (const [filePath, text] of Object.entries(files)) {
    const at = filePath.replace(/^\/+/, "");
    proposal.saved.files[at] = text;
    if (!proposal.staged.includes(at)) proposal.staged.push(at);
  }
  // A taken-in push waits for a build of what the proposal holds NOW.
  if (proposal.git.takenIn !== null && stagedJson(proposal).buildRequired) {
    proposal.git.takenIn.building = true;
  }
  /*
   * The Source each staged `.val.ts` declares, recorded as the module's
   * version at the staging (`stagedModuleRows` in home), so the address
   * serves the Source its code declares. Only for a module that already HAS
   * a version -- a save in this proposal, or a site commit, recorded one --
   * and whose Source it changes: home records none for a module new in the
   * proposal, whose build is what names it.
   */
  const siteModules = siteContentVersion().modules;
  for (const [moduleFilePath, source] of Object.entries(body?.modules ?? {})) {
    const now =
      moduleFilePath in proposal.saved.modules
        ? proposal.saved.modules[moduleFilePath]
        : siteModules[moduleFilePath];
    if (now === undefined) continue;
    if (JSON.stringify(now) === JSON.stringify(source)) continue;
    proposal.saved.modules[moduleFilePath] = source;
  }
  /*
   * A staging moves the branch's chain version, as `home` counts it
   * (`patches.countStaging`), and its Studios hear: what every Studio open
   * on the proposal re-reads its staged files on (`ManifestSource.seq`), and
   * what ends the assistant's held copy of them (`projectSnapshot.ts`).
   */
  bumpChainVersion(proposal.branch);
  broadcastChain(proposal.branch);
  json(res, 200, { commit: commitSha, staged: stagedJson(proposal) });
}

/**
 * `GET /proposals/:name/merge-checks`, as the mock models them: open, saved,
 * and -- once somebody's push was taken in -- whether the proposal's build
 * has their code (`taken-push`, home's take-push contract).
 */
type MockMergeCheck = {
  id: string;
  ok: boolean;
  message: string;
  action?: "build";
};

function proposalMergeChecks(proposal: MockProposal): MockMergeCheck[] {
  const unsaved = patchesOn(proposal.branch).filter(
    (patch) => !patch.applied,
  ).length;
  const checks: MockMergeCheck[] = [
    {
      id: "open",
      ok: proposal.status === "open",
      message:
        proposal.status === "open"
          ? "It is open."
          : `It is ${proposal.status}.`,
    },
    {
      id: "saved",
      ok: unsaved === 0,
      message:
        unsaved === 0
          ? "Everything in it is saved."
          : `${unsaved} change(s) in it are not saved.`,
    },
  ];
  const takenIn = proposal.git.takenIn;
  if (takenIn !== null) {
    const short = takenIn.sha.slice(0, 7);
    checks.push(
      takenIn.building
        ? {
            id: "taken-push",
            ok: false,
            message: `Their push (${short}) is not in the proposal's build yet: build the proposal, then publish`,
            action: "build",
          }
        : {
            id: "taken-push",
            ok: true,
            message: `The proposal's build includes their push (${short})`,
          },
    );
  }
  return checks;
}

/**
 * `POST /proposals/:name/merge`: Publish in a proposal. `home` answers with a
 * request and a publish job a tab runs -- merge-prepare, build, upload --
 * before content seals it. The mock seals it at the press: the site's files
 * take the proposal's saved text, the site gets a commit carrying its saved
 * modules, and the proposal is merged. Its unsaved changes stay on its
 * branch. Idempotent on `requestId`, as `home`'s is.
 */
async function proposalMerge(
  req: IncomingMessage,
  res: ServerResponse,
  proposal: MockProposal,
): Promise<void> {
  const body = await readJsonBody<{
    requestId?: string;
    tab?: string;
    commitMessage?: string;
  }>(req);
  const requestId = body?.requestId;
  if (typeof requestId !== "string" || typeof body?.tab !== "string") {
    json(res, 400, { message: "requestId and tab are required" });
    return;
  }
  const known = state.publishRequests.get(requestId);
  if (known !== undefined) {
    json(res, 200, { request: known.status, job: null });
    return;
  }
  if (proposal.status !== "open") {
    json(res, 409, { message: `The proposal is ${proposal.status}.` });
    return;
  }
  /*
   * A failing merge check refuses the press, as home's does. Only the
   * taken-in push's is enforced here: the mock's other checks were never
   * enforced at the press, and scenarios press with changes unsaved.
   */
  const checks = proposalMergeChecks(proposal);
  if (checks.some((check) => check.id === "taken-push" && !check.ok)) {
    const failing = checks.filter((check) => !check.ok);
    json(res, 409, {
      statusCode: 409,
      message: failing.map((check) => check.message).join(". "),
      details: { checks },
    });
    return;
  }
  if (proposal.saved.commit === null) {
    const status: MockPublishRequestStatus = { kind: "nothing-to-publish" };
    state.publishRequests.set(requestId, { requestId, status, jobId: null });
    json(res, 200, { request: status, job: null });
    return;
  }
  const committer = req.headers["x-val-profile-id"];
  /*
   * Publish commits first, in a connected project, exactly as Commit does --
   * a no-op when nothing was saved since -- and a refused commit refuses the
   * Publish with the same answer. The proposal stays open.
   */
  if (SOURCE_MODE !== "managed") {
    const committed = commitProposal(proposal, {
      message:
        typeof body.commitMessage === "string" &&
        body.commitMessage.trim() !== ""
          ? body.commitMessage.trim()
          : `Published “${proposal.displayName}”`,
      by: typeof committer === "string" ? committer : "unknown",
      publish: true,
    });
    if (!committed.ok) {
      json(res, committed.refusal.status, committed.refusal.body);
      return;
    }
  }
  const modules: Record<string, { source: unknown; schema: unknown }> = {};
  for (const [moduleFilePath, source] of Object.entries(
    proposal.saved.modules,
  )) {
    modules[moduleFilePath] = { source, schema: null };
  }
  const patchedSourceFiles: Record<string, string | null> = {};
  for (const [filePath, text] of Object.entries(proposal.saved.files)) {
    patchedSourceFiles[`/${filePath}`] = text;
  }
  const recorded = recordCommit({
    patchedSourceFiles,
    patchedBinaryFilesDescriptors: {},
    appliedPatches: {},
    root: "/",
    message: `Merge ${proposal.displayName}`,
    committer: typeof committer === "string" ? committer : "unknown",
    modules,
  });
  if ("error" in recorded) {
    json(res, 400, { message: recorded.error });
    return;
  }
  proposal.status = "merged";
  proposal.updatedAt = nowIso();
  proposal.finishedAt = proposal.updatedAt;
  const status: MockPublishRequestStatus = {
    kind: "live",
    commit: recorded.commitSha,
  };
  state.publishRequests.set(requestId, { requestId, status, jobId: null });
  json(res, 200, { request: status, job: null });
}

/** `/v1/{project}/proposals[/...]`: the routes `ValOpsHttp` reaches. */
/**
 * Sketchpads, as valbuild/home keeps them at `/v1/{project}/sketchpads`: in
 * memory here, with the version check the service does in one statement.
 * Shapes are `Sketchpad` / `SketchpadSummary` in `@valbuild/shared`, and the
 * client is `packages/server/src/sketchpads/httpSketchpadStore.ts`.
 */
type MockSketchpad = {
  id: string;
  page: string | null;
  title: string | null;
  text: string;
  version: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
};
const sketchpads = new Map<string, MockSketchpad>();
/**
 * The id the next sketchpad gets, when a test set one: a scripted assistant
 * names the sketchpad it just made in its next call, and cannot read the
 * answer to learn a random one.
 */
let nextSketchpadId: string | null = null;

async function sketchpadsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  rest: string,
): Promise<void> {
  const profile = req.headers["x-val-profile-id"];
  const by = typeof profile === "string" ? profile : null;
  const now = new Date().toISOString();
  if (rest === "/sketchpads") {
    if (req.method === "GET") {
      const archived = url.searchParams.get("archived") ?? "exclude";
      const page = url.searchParams.get("page");
      const list = [...sketchpads.values()]
        .filter((s) => page === null || s.page === page)
        .filter((s) =>
          archived === "include"
            ? true
            : archived === "only"
              ? s.archived
              : !s.archived,
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ text, ...summary }) => {
          void text;
          return summary;
        });
      json(res, 200, { sketchpads: list });
      return;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<{
        text?: string;
        title?: string | null;
        page?: string | null;
      }>(req);
      if (typeof body?.text !== "string") {
        json(res, 400, { message: "A sketchpad needs a text" });
        return;
      }
      const sketchpad: MockSketchpad = {
        id: nextSketchpadId ?? randomUUID(),
        page: body.page ?? null,
        title: body.title ?? null,
        text: body.text,
        version: 1,
        archived: false,
        createdAt: now,
        updatedAt: now,
        createdBy: by,
        updatedBy: by,
      };
      nextSketchpadId = null;
      sketchpads.set(sketchpad.id, sketchpad);
      json(res, 200, { sketchpad });
      return;
    }
  }
  const id = decodeURIComponent(rest.slice("/sketchpads/".length));
  const current = sketchpads.get(id);
  if (!current) {
    json(res, 404, { message: `No sketchpad ${id}` });
    return;
  }
  if (req.method === "GET") {
    json(res, 200, { sketchpad: current });
    return;
  }
  if (req.method === "PATCH") {
    const change = await readJsonBody<{
      baseVersion?: number;
      text?: string;
      title?: string | null;
      page?: string | null;
      archived?: boolean;
    }>(req);
    if (change?.baseVersion !== current.version) {
      json(res, 409, { sketchpad: current });
      return;
    }
    const sketchpad: MockSketchpad = {
      ...current,
      ...(change.text !== undefined ? { text: change.text } : {}),
      ...(change.title !== undefined ? { title: change.title } : {}),
      ...(change.page !== undefined ? { page: change.page } : {}),
      ...(change.archived !== undefined ? { archived: change.archived } : {}),
      version: current.version + 1,
      updatedAt: now,
      updatedBy: by,
    };
    sketchpads.set(id, sketchpad);
    json(res, 200, { sketchpad });
    return;
  }
  json(res, 405, { message: `${req.method} is not a sketchpad route` });
}

async function proposalsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  rest: string,
): Promise<void> {
  if (!state.proposalsEnabled) {
    json(res, 404, { message: "Proposals are not turned on for this project" });
    return;
  }
  const profile = req.headers["x-val-profile-id"];
  const owner = typeof profile === "string" ? profile : null;
  if (rest === "/proposals") {
    if (req.method === "GET") {
      json(res, 200, {
        proposals: [...state.proposals.values()].map((p) => proposalJson(p)),
        siteUrl: state.siteUrl,
        // valbuild/home `docs/technical/proposals.md`, "Code mode on the site".
        // Off unless a spec turns it on (`site-code`): most drive `</>`'s menu
        // of editor proposals.
        siteCodeMode: state.siteCode !== null,
      });
      return;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<{
        displayName?: string;
        description?: string;
        base?: string | null;
        patchIds?: string[];
        requestId?: string;
        kind?: string;
      }>(req);
      if (!body || typeof body.displayName !== "string") {
        json(res, 400, { message: "displayName is required" });
        return;
      }
      if (body.kind === "site-code") {
        const siteCode = state.siteCode;
        const proposal =
          siteCode === null
            ? undefined
            : state.proposals.get(siteCode.proposal);
        if (siteCode === null || proposal === undefined) {
          // As home answers a project that turned it off.
          json(res, 403, {
            message: "Code mode on the site is turned off for this project.",
            details: { code: "site-code-mode-off" },
          });
          return;
        }
        if (owner === null) {
          json(res, 403, {
            message:
              "Proposals are changed by people: this credential names nobody",
          });
          return;
        }
        // The site-code proposal, got rather than made (the spec seeded
        // it), in code mode, at its address: as home answers once the
        // site's pending changes are in it.
        if (!proposal.codeMode.on) {
          const at = nowIso();
          proposal.codeMode = { on: true, changedBy: owner, changedAt: at };
          proposal.events.push({
            kind: "code-mode",
            actorId: owner,
            at,
            data: { on: true },
          });
        }
        proposal.address = siteCode.address;
        json(res, 200, { proposal: proposalJson(proposal), movedPatchIds: [] });
        return;
      }
      if (body.kind !== undefined && body.kind !== "editor") {
        json(res, 400, { message: `This mock opens editor proposals only.` });
        return;
      }
      if (
        body.base !== undefined &&
        body.base !== null &&
        body.base !== state.headCommitSha
      ) {
        json(res, 409, {
          message: "The site has moved: base is not its head.",
        });
        return;
      }
      const requestId = body.requestId ?? randomUUID();
      for (const existing of state.proposals.values()) {
        if (existing.requestId === requestId) {
          json(res, 200, {
            proposal: proposalJson(existing),
            movedPatchIds: [],
          });
          return;
        }
      }
      // Twenty hex characters, the hash of its inputs.
      const name = sha(`${state.headCommitSha}:${requestId}`).slice(0, 20);
      const now = nowIso();
      const proposal: MockProposal = {
        name,
        branch: `val/p/${name}`,
        displayName: body.displayName,
        description: body.description ?? null,
        ownerId: owner,
        status: "open",
        createdAt: now,
        updatedAt: now,
        requestId,
        base: state.headCommitSha,
        saved: { commit: null, modules: {}, files: {} },
        commits: [],
        staged: [],
        ...freshProposalState(),
      };
      state.proposals.set(name, proposal);
      // A re-key, never a copy: the site's pending changes move in whole.
      const moved: string[] = [];
      for (const patchId of body.patchIds ?? []) {
        const patch = state.patches.get(patchId);
        if (patch && patch.branch === PROJECT_BRANCH && !patch.applied) {
          patch.branch = proposal.branch;
          moved.push(patchId);
        }
      }
      if (moved.length > 0) {
        // Both chains moved: the site's lost them, the proposal's has them.
        bumpChainVersion(PROJECT_BRANCH);
        bumpChainVersion(proposal.branch);
        broadcastChain();
        broadcastChain(proposal.branch);
      }
      json(res, 200, {
        proposal: proposalJson(proposal),
        movedPatchIds: moved,
      });
      return;
    }
  }
  const match = /^\/proposals\/([0-9a-f]{20})(\/.*)?$/.exec(rest);
  const proposal = match === null ? undefined : state.proposals.get(match[1]);
  if (match === null || proposal === undefined) {
    json(res, 404, { message: "No such proposal" });
    return;
  }
  const route = `${req.method} ${match[2] ?? ""}`;
  switch (route) {
    case "GET ":
      json(res, 200, {
        proposal: proposalJson(proposal, true),
        events: proposal.events,
      });
      return;
    case "POST /code-mode": {
      // The flag only: the save before it is Val's server's.
      const body = await readJsonBody<{ on?: unknown }>(req);
      if (typeof body?.on !== "boolean") {
        json(res, 400, { message: "The body must be { on: boolean }." });
        return;
      }
      if (owner === null) {
        json(res, 403, {
          message:
            "Proposals are changed by people: this credential names nobody",
        });
        return;
      }
      if (proposal.status !== "open") {
        json(res, 409, {
          statusCode: 409,
          message: `The proposal is ${proposal.status}: code mode is for an open proposal.`,
          details: { code: "not-open", status: proposal.status },
        });
        return;
      }
      if (proposal.codeMode.on !== body.on) {
        const at = nowIso();
        proposal.codeMode = { on: body.on, changedBy: owner, changedAt: at };
        proposal.events.push({
          kind: "code-mode",
          actorId: owner,
          at,
          data: { on: body.on },
        });
      }
      json(res, 200, { proposal: proposalJson(proposal, true) });
      return;
    }
    case "POST /commit": {
      const body = await readJsonBody<{ message?: unknown; save?: unknown }>(
        req,
      );
      const message =
        typeof body?.message === "string" ? body.message.trim() : "";
      if (message === "" || message.length > 5000) {
        json(res, 400, {
          message: "A commit needs a message of 1 to 5000 characters.",
        });
        return;
      }
      if (owner === null) {
        json(res, 403, {
          message:
            "Proposals are changed by people: this credential names nobody",
        });
        return;
      }
      const committed = commitProposal(proposal, {
        message,
        ...(typeof body?.save === "string" ? { save: body.save } : {}),
        by: owner,
        publish: false,
      });
      if (!committed.ok) {
        json(res, committed.refusal.status, committed.refusal.body);
        return;
      }
      json(res, 200, {
        commit: committed.commit,
        proposal: proposalJson(proposal, true),
      });
      return;
    }
    case "PATCH ": {
      const body = await readJsonBody<{
        displayName?: string;
        description?: string;
      }>(req);
      if (typeof body?.displayName === "string") {
        proposal.displayName = body.displayName;
      }
      if (typeof body?.description === "string") {
        proposal.description = body.description;
      }
      proposal.updatedAt = nowIso();
      json(res, 200, { proposal: proposalJson(proposal) });
      return;
    }
    case "POST /save":
      if (refusedAsFinished(res, proposal)) return;
      await proposalSave(req, res, proposal);
      return;
    case "GET /files":
      json(res, 200, {
        files: proposal.saved.files,
        staged: stagedJson(proposal),
      });
      return;
    case "POST /files":
      if (refusedAsFinished(res, proposal)) return;
      await proposalStage(req, res, proposal);
      return;
    case "GET /merge-checks": {
      const checks = proposalMergeChecks(proposal);
      json(res, 200, { checks, canMerge: checks.every((check) => check.ok) });
      return;
    }
    case "POST /merge":
      await proposalMerge(req, res, proposal);
      return;
    case "POST /take-push":
      await proposalTakePush(req, res, proposal, owner);
      return;
    case "POST /build":
      if (refusedAsFinished(res, proposal)) return;
      await proposalServeBuild(req, res, proposal);
      return;
    /*
     * Val Build's quick preview, which the mock does not make unless a test
     * turned it on. Nothing is bundled: it answers no files, which is a quick
     * preview whose browser half is the served build's, and all a test of
     * WHEN one is made and how the canvas takes it needs.
     */
    case "POST /quick-preview": {
      if (refusedAsFinished(res, proposal)) return;
      const quick = state.quickPreview;
      if (quick === null) {
        serverBuildsOff(res);
        return;
      }
      const body = await readJsonBody<{ inputs?: unknown }>(req);
      const inputs = stagedJson(proposal).inputs;
      if (inputs === null || body?.inputs !== inputs) {
        json(res, 409, {
          statusCode: 409,
          message: "The staged files changed since this was asked for.",
          details: { code: "inputs-moved" },
        });
        return;
      }
      if (quick.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, quick.delayMs));
      }
      if (quick.fail !== null) {
        json(res, 422, { statusCode: 422, message: quick.fail });
        return;
      }
      state.quickPreviewsMade.push({ proposal: proposal.name, inputs });
      json(res, 200, { inputs, files: {} });
      return;
    }
    case "POST /close":
    case "POST /reopen":
      proposal.status = route === "POST /close" ? "closed" : "open";
      proposal.updatedAt = nowIso();
      proposal.finishedAt = route === "POST /close" ? proposal.updatedAt : null;
      json(res, 200, { proposal: proposalJson(proposal) });
      return;
    default:
      json(res, 404, {
        message: `Not modeled by this mock: ${req.method} /proposals/:name${match[2] ?? ""}`,
      });
  }
}

/**
 * What the platform serves a proposal's address from (`VAL_OVERLAY`,
 * `VAL_PROPOSAL`, `VAL_BRANCH`): `home`'s overlay step writes it from the
 * saved state after every save (`overlayStep`), with deleted files left out
 * (`shippedFiles`). Read by a test as the platform would hand it to the next
 * isolate.
 */
function proposalOverlay(proposal: MockProposal) {
  const files: Record<string, string> = {};
  for (const [filePath, text] of Object.entries(proposal.saved.files)) {
    if (text !== null) files[filePath] = text;
  }
  return {
    name: proposal.name,
    branch: proposal.branch,
    commit: proposal.saved.commit,
    modules: proposal.saved.modules,
    files,
    staged: stagedSchemas(proposal),
  };
}

/**
 * The overlay's `staged`, as `home`'s `stagedSchemas` makes it: every staged
 * MODULE file (`.val.ts` / `.val.js`, not deleted), by module file path, with
 * the schema version a staging records for it, `staged:<inputs>` -- code
 * nobody has evaluated, named by the staging it came with. `{}` when nothing
 * that is a module is staged. This mock keeps no version index, so this is
 * where the record shows.
 */
function stagedSchemas(proposal: MockProposal): Record<string, string> {
  const inputs = stagedJson(proposal).inputs;
  if (inputs === null) return {};
  const staged: Record<string, string> = {};
  for (const path of [...proposal.staged].sort()) {
    if (!/\.val\.(ts|js)$/.test(path)) continue;
    if (typeof proposal.saved.files[path] !== "string") continue;
    staged[`/${path}`] = `staged:${inputs}`;
  }
  return staged;
}

/**
 * The site's content since the bundle the test built from, as the platform
 * hands a content version to a site isolate after a publish that did not
 * rebuild (`VAL_CONTENT`): every module the site's commits recorded, at its
 * latest, and every text file they wrote.
 */
function siteContentVersion() {
  const modules: Record<string, unknown> = {};
  for (const commit of state.commits) {
    if (commit.branch !== PROJECT_BRANCH) continue;
    const archive = state.archives.get(commit.commitSha);
    for (const [moduleFilePath, module] of Object.entries(
      archive?.modules ?? {},
    )) {
      modules[moduleFilePath] = module.source;
    }
  }
  const files: Record<string, string> = {};
  for (const [filePath, value] of state.repoOverlay) {
    if (value !== null && value.encoding === "utf8") {
      files[filePath.replace(/^\/+/, "")] = value.value;
    }
  }
  return {
    id: sha(`${state.headCommitSha}:version`).slice(0, 20),
    job: null,
    commit: state.headCommitSha,
    modules,
    files,
  };
}

// #endregion

const controlPlane: Handler = async (req, res, url) => {
  const action = url.pathname.slice("/__test__/".length);
  if (action === "reset" && req.method === "POST") {
    // The previous spec's turns: nothing of theirs may answer into this one.
    for (const turn of runningTurns.values()) {
      turn.controller.abort("reset" satisfies TurnStop);
    }
    runningTurns.clear();
    state = emptyState();
    SOURCE_MODE = DEFAULT_SOURCE_MODE;
    answersToLose.clear();
    countedDeployments = [];
    sketchpads.clear();
    nextSketchpadId = null;
    buildBases = new Map();
    studioRequests = [];
    /*
     * A reset changes every chain -- every patch is gone -- so it moves each
     * branch's chain version, as every write and delete does. Val's server
     * keeps the chain under it (`GET /chain/version`: the head's "has the
     * chain moved?"), and a reset that left it where it was had the next
     * spec's Studio read the previous spec's patches. The project's branch
     * always: a Studio holds its chain even when nothing was written to it.
     */
    for (const branch of new Set([PROJECT_BRANCH, ...chainVersions.keys()])) {
      bumpChainVersion(branch);
    }
    json(res, 200, { ok: true });
    return;
  }
  if (action === "source-mode" && req.method === "POST") {
    // A new project, before its app has asked anything: see `SOURCE_MODE`.
    const body = await readJsonBody<{ sourceMode?: unknown }>(req);
    const sourceMode = body?.sourceMode;
    if (sourceMode !== "managed" && sourceMode !== "connected") {
      json(res, 400, { message: "sourceMode: managed or connected" });
      return;
    }
    SOURCE_MODE = sourceMode;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "publish-jobs" && req.method === "POST") {
    /*
     * Make this project publish as jobs. A switch: a connected project that
     * commits is what every other spec runs against.
     */
    const body = await readJsonBody<{ enabled?: boolean }>(req);
    state.publishJobsEnabled = body?.enabled !== false;
    json(res, 200, { ok: true, enabled: state.publishJobsEnabled });
    return;
  }
  if (action === "fail-next-seal" && req.method === "POST") {
    const body = await readJsonBody<{ message?: string }>(req);
    state.failNextSeal = body?.message ?? null;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "fail-next-commit" && req.method === "POST") {
    const body = await readJsonBody<{ message?: string }>(req);
    state.failNextCommit = body?.message ?? null;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "ai-server-tools" && req.method === "POST") {
    const body = await readJsonBody<{ enabled?: boolean }>(req);
    state.aiServerTools = body?.enabled !== false;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "quick-preview" && req.method === "POST") {
    // Val Build makes quick previews for this project, each taking `delayMs`.
    const body = await readJsonBody<{
      enabled?: boolean;
      delayMs?: number;
      fail?: string;
    }>(req);
    state.quickPreview =
      body?.enabled === false
        ? null
        : {
            delayMs: body?.delayMs ?? 0,
            fail: typeof body?.fail === "string" ? body.fail : null,
          };
    json(res, 200, { ok: true });
    return;
  }
  if (action === "server-builds" && req.method === "POST") {
    // Val Build builds this project's proposals, each taking `delayMs`.
    const body = await readJsonBody<{
      enabled?: boolean;
      delayMs?: number;
      fail?: string;
    }>(req);
    state.serverBuild =
      body?.enabled === false
        ? null
        : {
            delayMs: body?.delayMs ?? 0,
            fail: typeof body?.fail === "string" ? body.fail : null,
          };
    json(res, 200, { ok: true });
    return;
  }
  if (action === "server-builds" && req.method === "GET") {
    json(res, 200, { made: state.serverBuildsMade });
    return;
  }
  if (action === "quick-previews" && req.method === "GET") {
    json(res, 200, { made: state.quickPreviewsMade });
    return;
  }
  if (action === "site-code" && req.method === "POST") {
    // Code mode on the site: `</>` there opens `proposal`, served at
    // `address`. A `proposal` of null turns it off again.
    const body = await readJsonBody<{
      proposal?: string | null;
      address?: string;
    }>(req);
    if (
      typeof body?.proposal === "string" &&
      typeof body.address === "string"
    ) {
      state.siteCode = { proposal: body.proposal, address: body.address };
    } else {
      state.siteCode = null;
    }
    json(res, 200, { siteCode: state.siteCode });
    return;
  }
  if (action === "site-url" && req.method === "POST") {
    // The site's address, as a project in home has one: null is none.
    const body = await readJsonBody<{ url?: string | null }>(req);
    state.siteUrl = typeof body?.url === "string" ? body.url : null;
    json(res, 200, { ok: true, siteUrl: state.siteUrl });
    return;
  }
  if (action === "proposals-enabled" && req.method === "POST") {
    // Turn proposals on for this project, as a project setting does in home.
    const body = await readJsonBody<{ enabled?: boolean }>(req);
    state.proposalsEnabled = body?.enabled !== false;
    json(res, 200, { ok: true, enabled: state.proposalsEnabled });
    return;
  }
  if (action === "proposals" && req.method === "POST") {
    /*
     * A proposal that already exists on content, with what its saves left:
     * for a test that starts at the address of one rather than opening it.
     */
    const body = await readJsonBody<{
      name?: string;
      branch?: string;
      commit?: string | null;
      modules?: Record<string, unknown>;
      files?: Record<string, string>;
      /** Merged or closed at `at`, as home has a finished one. */
      status?: "merged" | "closed";
      at?: string;
    }>(req);
    if (
      typeof body?.name !== "string" ||
      !/^[0-9a-f]{20}$/.test(body.name) ||
      typeof body.branch !== "string"
    ) {
      json(res, 400, { message: "name (20 hex) and branch are required" });
      return;
    }
    const now = nowIso();
    const commit = body.commit ?? null;
    state.proposalsEnabled = true;
    state.proposals.set(body.name, {
      name: body.name,
      branch: body.branch,
      displayName: body.name,
      description: null,
      ownerId: null,
      status: body.status ?? "open",
      createdAt: now,
      updatedAt: body.at ?? now,
      finishedAt: body.status !== undefined ? (body.at ?? now) : null,
      requestId: body.name,
      base: state.headCommitSha,
      saved: { commit, modules: body.modules ?? {}, files: body.files ?? {} },
      commits: commit === null ? [] : [commit],
      staged: [],
      ...freshProposalState(),
    });
    json(res, 200, { ok: true });
    return;
  }
  const pushed = /^proposals\/([0-9a-f]{20})\/push$/.exec(action);
  if (pushed !== null && req.method === "POST") {
    /*
     * Somebody else pushes to the proposal's branch, as a developer does from
     * a laptop: Val has not seen it, so its next Commit is refused
     * (`someone-pushed`). `files`: what the push changes (project paths,
     * `null` deletes), which taking it in stages. A second push before it is
     * taken in moves the tip on top of the first: both pushes' files are
     * what is taken in. `{ clear: true }` takes it back.
     */
    const proposal = state.proposals.get(pushed[1]);
    if (proposal === undefined) {
      json(res, 404, { message: "No such proposal" });
      return;
    }
    const body = await readJsonBody<{
      clear?: boolean;
      message?: string;
      author?: { name?: string; login?: string };
      at?: string;
      files?: Record<string, string | null>;
    }>(req);
    if (body?.clear === true) {
      proposal.git.theirs = null;
      json(res, 200, { ok: true });
      return;
    }
    const before = proposal.git.theirs;
    const theirSha = sha(
      `theirs:${proposal.branch}:${before?.sha ?? ""}:${nowIso()}`,
    ).slice(0, 40);
    proposal.git.theirs = {
      sha: theirSha,
      url: `${MOCK_REPO_URL}/commit/${theirSha}`,
      message: body?.message ?? null,
      author: {
        name: body?.author?.name ?? null,
        email: null,
        login: body?.author?.login ?? null,
        avatarUrl: null,
      },
      at: body?.at ?? nowIso(),
      files: { ...(before?.files ?? {}), ...(body?.files ?? {}) },
    };
    json(res, 200, { ok: true, sha: theirSha });
    return;
  }
  const overlay = /^proposals\/([0-9a-f]{20})\/overlay$/.exec(action);
  if (overlay !== null && req.method === "GET") {
    const proposal = state.proposals.get(overlay[1]);
    if (proposal === undefined) {
      json(res, 404, { message: "No such proposal" });
      return;
    }
    json(res, 200, proposalOverlay(proposal));
    return;
  }
  /*
   * What the platform hands the isolate at the proposal's address, as the
   * loader's `dynamicEnv` names it: the proposal, its overlay as JSON, and
   * which staging the build serving it was made of (`VAL_BUILD_INPUTS`, the
   * overlay's `codeInputs` in home), when a build of its own serves it. Read
   * by the scenario world with Val's `proposalFromEnv`.
   */
  const env = /^proposals\/([0-9a-f]{20})\/env$/.exec(action);
  if (env !== null && req.method === "GET") {
    const proposal = state.proposals.get(env[1]);
    if (proposal === undefined) {
      json(res, 404, { message: "No such proposal" });
      return;
    }
    const {
      name: _name,
      branch: _branch,
      ...handed
    } = proposalOverlay(proposal);
    json(res, 200, {
      VAL_PROPOSAL: proposal.name,
      VAL_BRANCH: proposal.branch,
      VAL_OVERLAY: JSON.stringify(handed),
      ...(proposal.built !== null
        ? { VAL_BUILD_INPUTS: proposal.built.inputs }
        : {}),
    });
    return;
  }
  /*
   * The platform built what is staged NOW and serves it at the address: what
   * a build a test does not run through `POST /proposals/:name/build` (the
   * Studio's Build) leaves content holding. `hash` names the build.
   */
  const built = /^proposals\/([0-9a-f]{20})\/built$/.exec(action);
  if (built !== null && req.method === "POST") {
    const proposal = state.proposals.get(built[1]);
    if (proposal === undefined) {
      json(res, 404, { message: "No such proposal" });
      return;
    }
    const body = await readJsonBody<{ hash?: string }>(req);
    const inputs = stagedJson(proposal).inputs;
    // A build of these inputs already served (the Studio's Build) stays.
    if (proposal.built?.inputs !== inputs || body?.hash !== undefined) {
      proposal.built =
        inputs === null
          ? null
          : {
              hash: body?.hash ?? sha(`built:${inputs}`).slice(0, 12),
              inputs,
            };
    }
    if (proposal.built !== null && proposal.git.takenIn !== null) {
      proposal.git.takenIn.building = false;
    }
    json(res, 200, { ok: true, built: proposal.built });
    return;
  }
  if (action === "patch-save-delay" && req.method === "PUT") {
    const body = await readJsonBody<{ delayMs?: number }>(req);
    state.patchSaveDelayMs = body?.delayMs ?? 0;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "project-source" && req.method === "PUT") {
    // What a publish leaves the platform holding: the live build's files.
    const body = await readJsonBody<{
      files?: Record<string, string> | null;
      delayMs?: number;
    }>(req);
    state.projectSource = body?.files ?? null;
    state.projectSourceDelayMs = body?.delayMs ?? 0;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "content-version" && req.method === "GET") {
    json(res, 200, siteContentVersion());
    return;
  }
  if (action === "state" && req.method === "GET") {
    json(res, 200, {
      patches: [...state.patches.values()].map((patch) => ({
        patchId: patch.patchId,
        path: patch.path,
        authorId: patch.authorId,
        sessionId: patch.sessionId,
        applied: patch.applied,
        parentPatchId: patch.parentPatchId,
      })),
      /**
       * Every uploaded file, whatever state its patch is in.
       *
       * Top-level rather than nested under its patch so a test can assert on an
       * upload without first waiting for the patch to be saved — and the `remote`
       * flag is here because it is the only way to tell a remote upload from a
       * local one: both arrive on the same endpoint with the same body.
       */
      patchFiles: [...state.patchFiles.entries()].flatMap(([patchId, files]) =>
        [...files.entries()].map(([filePath, file]) => ({
          patchId,
          filePath,
          type: file.type,
          remote: file.remote,
          bytes: file.bytes.byteLength,
          source: file.source,
        })),
      ),
      commits: state.commits,
      deployments: state.deployments,
      repoOverlay: [...state.repoOverlay.keys()],
      remoteFiles: [...state.remoteFiles.keys()],
      /** Publish jobs, without what their prepare was sent. */
      publishJobs: [...state.publishJobs.values()].map((job) => ({
        id: job.id,
        step: job.step,
        done: job.done,
        patches: job.patches,
        requestIds: job.requestIds,
        binaryFiles: job.prepared?.patchedBinaryFilesDescriptors ?? null,
      })),
      publishRequests: [...state.publishRequests.values()],
      /** Which commits history can read in full. See `State.archives`. */
      archives: [...state.archives.keys()],
      headCommitSha: state.headCommitSha,
      subscribers: sockets.size,
      socketsAccepted,
    });
    return;
  }
  if (action === "archive" && req.method === "GET") {
    /*
     * The archive one commit was recorded with, for asserting on what a publish
     * actually stored — which is the boundary history depends on. A test that
     * only reads the app's `/history/commit` cannot tell "the client never sent
     * the pre-commit text" from "the server never recorded it"; this can.
     */
    const commitSha = url.searchParams.get("commit");
    if (!commitSha) {
      json(res, 400, { message: "commit is required" });
      return;
    }
    const archive = state.archives.get(commitSha);
    json(res, 200, {
      archive: archive
        ? {
            ...archive,
            patches: archive.patches.map((patch) => ({
              patchId: patch.patchId,
              path: patch.path,
              patch: patch.patch,
              coreVersion: patch.coreVersion,
            })),
          }
        : null,
    });
    return;
  }
  if (action === "fail-patches" && req.method === "POST") {
    /*
     * Make the patch endpoints throw, or stop. Each key that is given is set;
     * one left out is left as it is. See `State.failPatches`.
     */
    const body = await readJsonBody<{ save?: boolean; read?: boolean }>(req);
    state.failPatches = {
      save: body?.save ?? state.failPatches.save,
      read: body?.read ?? state.failPatches.read,
    };
    json(res, 200, { ok: true, failPatches: state.failPatches });
    return;
  }
  if (action === "ai-script" && req.method === "POST") {
    const body = await readJsonBody<AiScript>(req);
    if (!body || !Array.isArray(body.steps)) {
      json(res, 400, { message: "An ai script needs a steps array" });
      return;
    }
    state.aiScripts.push(body);
    json(res, 200, { queued: state.aiScripts.length });
    return;
  }
  if (action === "proposal-build" && req.method === "POST") {
    /*
     * A proposal's own build, as Val Build left it: a build asked for and
     * not served (`pending`), the build it serves (`built`), or neither --
     * how a site made on val.build arrives, its first version building.
     */
    const body = await readJsonBody<{
      name?: string;
      pending?: boolean;
      built?: boolean;
    }>(req);
    const proposal =
      typeof body?.name === "string" ? state.proposals.get(body.name) : null;
    if (!proposal) {
      json(res, 404, { message: "No such proposal" });
      return;
    }
    proposal.serverBuild =
      body?.pending === true
        ? { state: "pending", inputs: "first", error: null }
        : null;
    proposal.built =
      body?.built === true ? { hash: "first-build", inputs: "first" } : null;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "setup" && req.method === "POST") {
    const body = await readJsonBody<Omit<MockSetup, "segments">>(req);
    if (!body || typeof body.id !== "string") {
      json(res, 400, { message: "A setup needs an id" });
      return;
    }
    state.setups.set(body.id, { ...body, segments: [] });
    json(res, 200, { ok: true });
    return;
  }
  if (action === "credits" && req.method === "POST") {
    const body = await readJsonBody<{ credits?: unknown; delayMs?: number }>(
      req,
    );
    state.credits = body?.credits ?? null;
    state.creditsDelayMs = body?.delayMs ?? 0;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "setup-updates-lost" && req.method === "POST") {
    const body = await readJsonBody<{ count?: number }>(req);
    state.setupUpdatesToLose = body?.count ?? 0;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "relay-turns" && req.method === "POST") {
    state.relayTurns = true;
    json(res, 200, { ok: true });
    return;
  }
  if (action === "ai-release" && req.method === "POST") {
    const body = await readJsonBody<{ name?: string }>(req);
    if (typeof body?.name !== "string") {
      json(res, 400, { message: "name is required" });
      return;
    }
    state.aiReleased.add(body.name);
    json(res, 200, { ok: true });
    return;
  }
  if (action === "sketchpad-next-id" && req.method === "POST") {
    const body = await readJsonBody<{ id?: string }>(req);
    nextSketchpadId = typeof body?.id === "string" ? body.id : null;
    json(res, 200, { id: nextSketchpadId });
    return;
  }
  if (action === "tour" && req.method === "POST") {
    const body = await readJsonBody<{
      tour: { state: "completed" | "dismissed"; at: string } | null | false;
    }>(req);
    state.tour = body?.tour ?? null;
    json(res, 200, { tour: state.tour });
    return;
  }
  if (action === "tour" && req.method === "GET") {
    json(res, 200, { tour: state.tour });
    return;
  }
  if (action === "setup" && req.method === "GET") {
    json(res, 200, { setups: [...state.setups.values()] });
    return;
  }
  if (action === "proposal-address" && req.method === "POST") {
    const body = await readJsonBody<{ name?: string; address?: string }>(req);
    if (
      !body ||
      typeof body.name !== "string" ||
      typeof body.address !== "string"
    ) {
      json(res, 400, { message: "name and address are required" });
      return;
    }
    state.proposalAddresses.set(body.name, body.address);
    json(res, 200, { ok: true });
    return;
  }
  if (action === "ai-hidden-script" && req.method === "POST") {
    const body = await readJsonBody<AiScript>(req);
    if (!body || !Array.isArray(body.steps)) {
      json(res, 400, { message: "An ai script needs a steps array" });
      return;
    }
    state.aiHiddenScripts.push(body);
    json(res, 200, { queued: state.aiHiddenScripts.length });
    return;
  }
  if (action === "ai-session-sha256" && req.method === "POST") {
    const body = await readJsonBody<{ enabled?: boolean }>(req);
    state.aiSessionSha256 = body?.enabled !== false;
    json(res, 200, { enabled: state.aiSessionSha256 });
    return;
  }
  if (action === "ai-offline" && req.method === "POST") {
    const body = await readJsonBody<{ offline?: boolean; drop?: boolean }>(req);
    state.aiOffline = body?.offline !== false;
    if (body?.drop === true) {
      for (const socket of aiWss.clients) socket.terminate();
    }
    json(res, 200, { offline: state.aiOffline });
    return;
  }
  if (action === "ai-state" && req.method === "GET") {
    json(res, 200, {
      prompts: state.aiPrompts,
      toolCalls: state.aiToolCalls,
      sessions: [...state.aiSessions.values()],
      images: [...state.aiImages.values()].map((image) => ({
        key: image.key,
        sessionId: image.sessionId,
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        bytes: image.data.byteLength,
      })),
      queuedScripts: state.aiScripts.length,
      runningTurns: [...runningTurns].map(([sessionId, turn]) => ({
        sessionId,
        promptId: turn.promptId,
        waitingOn: turn.waitingOn,
      })),
      queuedHiddenScripts: state.aiHiddenScripts.length,
    });
    return;
  }
  if (action === "committed-source" && req.method === "GET") {
    const key = url.searchParams.get("path");
    if (!key) {
      json(res, 400, { message: "path is required" });
      return;
    }
    const overlaid = state.repoOverlay.get(key);
    json(res, 200, {
      // Text only: this endpoint exists for asserting on committed source, and
      // an image's bytes are stored base64 — handing those back as `content`
      // would be neither readable nor safe to compare.
      content: overlaid && overlaid.encoding === "utf8" ? overlaid.value : null,
      /**
       * How big the committed file is, whatever its encoding.
       *
       * The only thing a test can check about committed BYTES, and it is worth
       * checking: a commit that carries the wrong bytes still puts the path in
       * the overlay, so asserting on the path alone passed while the file was a
       * UUID where a PNG should have been.
       */
      bytes:
        overlaid === undefined || overlaid === null
          ? null
          : Buffer.from(
              overlaid.value,
              overlaid.encoding === "base64" ? "base64" : "utf-8",
            ).byteLength,
    });
    return;
  }
  if (action === "deployment" && req.method === "POST") {
    const body = await readJsonBody<{
      commitSha?: string;
      deploymentId?: string;
      deploymentState?: string;
      /**
       * Whether to push this down the socket.
       *
       * Off is not a hypothetical: the socket only carries what the content
       * service's database trigger fires while a Studio happens to be
       * connected, so a reconnect, a dropped frame or a deployment that moved
       * before anyone opened the Studio all reach the browser only on the next
       * `/stat`. A test can say so with this.
       */
      broadcast?: boolean;
      /**
       * The branch it deployed, as `home` asks GitHub for it: the branch
       * whose chain version a `success` moves. The project's by default.
       */
      branch?: string;
      /**
       * The build this deployment serves, as a Val server there names it
       * (`publishBuild`, the platform's `VAL_BUILD`): what `home` reads off a
       * counted publish (`build_hash`). Absent: the build is known by its
       * commit, as a GitHub deployment's is.
       */
      build?: string;
    }>(req);
    const deploymentId = body?.deploymentId ?? randomUUID();
    const commitSha = body?.commitSha ?? state.headCommitSha;
    const deploymentState = body?.deploymentState ?? "pending";
    const branch = body?.branch ?? PROJECT_BRANCH;
    // The build it serves, as `home` names a counted deployment's: a publish's
    // build hash when the test says one, else the commit GitHub reported.
    const build =
      body?.build !== undefined ? `build:${body.build}` : `commit:${commitSha}`;
    const existing = state.deployments.find(
      (d) => d.deploymentId === deploymentId,
    );
    const record: MockDeployment = existing
      ? Object.assign(existing, { deploymentState, updatedAt: nowIso() })
      : {
          deploymentId,
          commitSha,
          deploymentState,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
    if (!existing) {
      state.deployments.push(record);
    }
    if (body?.broadcast !== false) {
      broadcast({ type: "deployment", deployment: record });
    }
    // Live: a new build answers for the branch. After the deployment's own
    // message, as `home`'s two notifications commit in that order.
    const moved =
      deploymentState === "success" &&
      countDeploymentLive(branch, deploymentId, build);
    if (moved && body?.broadcast !== false) {
      broadcastChain(branch);
    }
    json(res, 200, {
      deployment: record,
      ...(moved ? { headVersion: chainVersionOf(branch) } : {}),
    });
    return;
  }
  if (action === "commit" && req.method === "POST") {
    const body = await readJsonBody<{
      commitMessage?: string;
      creator?: string;
      branch?: string;
    }>(req);
    const parentCommitSha = state.headCommitSha;
    const commitSha = sha(
      `push:${parentCommitSha}:${state.commits.length}`,
    ).slice(0, 40);
    const record: MockCommit = {
      commitSha,
      clientCommitSha: commitSha,
      parentCommitSha,
      commitMessage: body?.commitMessage ?? "A commit someone pushed",
      branch: body?.branch ?? "main",
      creator: body?.creator ?? "someone-else",
      createdAt: nowIso(),
    };
    state.commits.push(record);
    state.headCommitSha = commitSha;
    // A pushed commit changed nothing Val manages, so the files at it are the
    // files at its parent. Snapshotted so `/commits/{sha}/file` can answer for
    // it; deliberately NOT archived, so it stands in for a commit from before
    // archiving shipped — `hasArchive: false`, no pre-commit sources.
    state.snapshots.set(commitSha, new Map(state.repoOverlay));
    broadcast({ type: "commit", commit: record });
    json(res, 200, { commit: record });
    return;
  }
  json(res, 404, { message: `Unknown control action: ${action}` });
};

// #endregion

// #region routing

const server = createServer((req, res) => {
  const origin = req.headers.origin;
  if (typeof origin === "string") {
    requestOrigins.set(res, origin);
  }
  void handle(req, res).catch((err) => {
    console.error("[mock-content-host] unhandled error", err);
    if (!res.headersSent) {
      json(res, 500, {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
});

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(res));
    res.end();
    return;
  }
  if (url.pathname === "/__test__/ping") {
    json(res, 200, { ok: true, project: PROJECT });
    return;
  }
  if (url.pathname.startsWith("/__test__/")) {
    await controlPlane(req, res, url);
    return;
  }
  // The publish API: a publish token names the project, so its routes do not.
  if (
    /^\/v1\/(publish-requests|publish-jobs|ci-runs)(\/|$)/.test(url.pathname) ||
    url.pathname === "/v1/project-source"
  ) {
    await publishApi(req, res, url.pathname.slice("/v1".length));
    return;
  }
  if (
    /^\/v1\/studio\/orgs\/[^/]+\/projects\/[^/]+\/requests(\/|$)/.test(
      url.pathname,
    )
  ) {
    await studioRequestsApi(req, res, url);
    return;
  }
  const prefix = `/v1/${PROJECT}`;
  if (!url.pathname.startsWith(prefix)) {
    json(res, 404, { message: `Not a route on this mock: ${url.pathname}` });
    return;
  }
  if (!authorized(req)) {
    json(res, 401, { message: "Unauthorized: bad or missing api key / nonce" });
    return;
  }
  const rest = url.pathname.slice(prefix.length) || "/";
  const route = `${req.method} ${rest}`;
  // Patch-file routes carry the patch id in the path, so they are matched by
  // shape rather than by an exact string.
  if (/^\/patches\/[^/]+\/files$/.test(rest)) {
    if (req.method === "POST") {
      await savePatchFile(req, res, url);
      return;
    }
    if (req.method === "GET") {
      getPatchFileMetadata(req, res, url);
      return;
    }
  }
  if (
    req.method === "POST" &&
    /^\/patches\/[^/]+\/files\/from-session-file$/.test(rest)
  ) {
    await aiSessionFileToPatchFile(req, res, url);
    return;
  }
  if (/^\/ai\/sessions\/[^/]+$/.test(rest) && req.method === "PATCH") {
    await aiRenameSession(req, res, url);
    return;
  }
  if (/^\/ai\/sessions\/[^/]+\/messages$/.test(rest) && req.method === "GET") {
    aiSessionMessages(req, res, url);
    return;
  }
  if (
    /^\/ai\/sessions\/[^/]+\/transcript$/.test(rest) &&
    req.method === "GET"
  ) {
    aiSessionTranscript(req, res, url);
    return;
  }
  if (req.method === "PUT" && rest.startsWith("/remote/files/")) {
    await putRemoteFile(req, res, url);
    return;
  }
  if (req.method === "GET" && commitShaInPath(rest) !== null) {
    if (rest.endsWith("/patches")) {
      commitPatches(req, res, url);
    } else if (rest.endsWith("/modules")) {
      commitModules(req, res, url);
    } else if (rest.endsWith("/affected-files")) {
      commitAffectedFiles(req, res, url);
    } else {
      await commitFile(req, res, url);
    }
    return;
  }
  if (rest === "/sketchpads" || rest.startsWith("/sketchpads/")) {
    await sketchpadsRoute(req, res, url, rest);
    return;
  }
  if (rest === "/proposals" || rest.startsWith("/proposals/")) {
    await proposalsRoute(req, res, rest);
    return;
  }
  switch (route) {
    case "GET /applicable/patches":
      getApplicablePatches(req, res, url);
      return;
    case "GET /chain/version":
      getChainVersion(req, res, url);
      return;
    case "POST /patches":
      await savePatch(req, res, url);
      return;
    case "DELETE /patches":
      await deletePatches(req, res, url);
      return;
    case "PUT /files":
      await getFiles(req, res, url);
      return;
    case "POST /publish-token":
      publishToken(req, res, url);
      return;
    case "POST /commit":
      await commit(req, res, url);
      return;
    case "POST /commit-summary":
      commitSummary(req, res, url);
      return;
    case "GET /commits":
      listCommits(req, res, url);
      return;
    case "POST /presigned-auth-nonce":
      presignedAuthNonce(req, res, url);
      return;
    case "POST /websocket/nonces":
      websocketNonce(req, res, url);
      return;
    case "GET /settings":
      settings(req, res, url);
      return;
    case "GET /profiles":
      profiles(req, res, url);
      return;
    case "POST /ai/initialize":
      aiInitialize(req, res, url);
      return;
    case "GET /ai/sessions":
      aiSessions(req, res, url);
      return;
    case "POST /ai/images":
      await aiUploadImage(req, res, url);
      return;
    case "GET /ai/images":
      aiDownloadImage(req, res, url);
      return;
    default:
      json(res, 404, { message: `Unhandled content-host route: ${route}` });
  }
}

/**
 * The socket the Studio opens for itself.
 *
 * It sends one `subscribe` with the nonce from `/stat` and then only listens.
 * The `subscribed` reply matters: without it the client sits waiting and its
 * long-poll interval never lengthens.
 */
const wss = new WebSocketServer({ noServer: true });
wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const message = parsed as { type?: string; nonce?: string };
    if (message.type !== "subscribe") {
      return;
    }
    if (typeof message.nonce !== "string" || !state.nonces.has(message.nonce)) {
      socket.close(1008, "Unknown nonce");
      return;
    }
    sockets.add(socket);
    socketBranch.set(
      socket,
      socketBranchOfNonce.get(message.nonce) ?? PROJECT_BRANCH,
    );
    /*
     * Counted, not just held.
     *
     * `subscribers` is a live size, so it cannot tell "this page's socket is
     * registered" from "a socket some earlier test left open". A broadcast only
     * reaches sockets already in this set, so a test that fires an event before
     * its own page is in here loses it — see `openHttpStudio`, which waits on
     * this number going up.
     */
    socketsAccepted += 1;
    socket.send(JSON.stringify({ type: "subscribed" }));
  });
  socket.on("close", () => {
    sockets.delete(socket);
  });
});

/**
 * A session made by a prompt with `setup` or `continues`, linked as the next
 * part of that setup's conversation, as home links it: only when the prompt
 * creates its session, only the first `setup`, and only a `continues` of the
 * last part.
 */
function linkToSetup(
  prompt: {
    sessionId?: string;
    phase?: unknown;
    setup?: unknown;
    continues?: unknown;
  },
  sessionId: string,
): void {
  const phase = prompt.phase === "content" ? "content" : "code";
  const known = [...state.setups.values()].some((setup) =>
    setup.segments.some((segment) => segment.sessionId === sessionId),
  );
  if (known) return;
  if (typeof prompt.setup === "string") {
    const setup = state.setups.get(prompt.setup);
    if (setup !== undefined && setup.segments.length === 0) {
      setup.segments.push({ phase, sessionId });
    }
    return;
  }
  if (typeof prompt.continues === "string") {
    for (const setup of state.setups.values()) {
      if (setup.segments.at(-1)?.sessionId === prompt.continues) {
        setup.segments.push({ phase, sessionId });
      }
    }
  }
}

/**
 * `ai_setup_update`: forward only -- a card once closed stays closed, a
 * first version once ready stays ready -- and the setup as it is now, or
 * `null` for a setup this content does not know. (The service answers
 * `null` to anyone but the setup's owner too; the mock has one person.)
 */
function updateSetup(update: {
  setupId?: unknown;
  closed?: unknown;
  firstVersion?: unknown;
}): unknown {
  const setup =
    typeof update.setupId === "string"
      ? state.setups.get(update.setupId)
      : undefined;
  if (setup === undefined) return null;
  if (update.closed === true && setup.card !== undefined) {
    setup.card = { closed: true };
  }
  if (update.firstVersion === "ready" && setup.firstVersion !== undefined) {
    setup.firstVersion = { ...setup.firstVersion, status: "ready" };
  }
  const { segments: _segments, ...withoutSegments } = setup;
  return withoutSegments;
}

/**
 * `ai_get_thread`: the setup a setup id or a session id is in, or the one
 * that builds its first version in a proposal; or `null`.
 */
function threadOf(query: {
  setupId?: unknown;
  sessionId?: unknown;
  proposal?: unknown;
}): unknown {
  const setups = [...state.setups.values()];
  const setup =
    typeof query.setupId === "string"
      ? state.setups.get(query.setupId)
      : typeof query.sessionId === "string"
        ? setups.find((each) =>
            each.segments.some(
              (segment) => segment.sessionId === query.sessionId,
            ),
          )
        : typeof query.proposal === "string"
          ? setups.find(
              (each) => each.firstVersion?.proposal === query.proposal,
            )
          : undefined;
  if (setup === undefined) return null;
  const { segments, ...withoutSegments } = setup;
  return { setup: withoutSegments, segments };
}

/**
 * The assistant socket, on the url the Studio's server derives from `contentUrl`.
 *
 * A prompt plays the next queued script; a tool result unblocks whichever step is
 * waiting for it; `ai_get_thread` is answered from the setups a test gave
 * (`mock.setup`). Nothing else is answered — the real service also speaks
 * `ai_get_sessions` and friends over this socket, but the Studio asks for those
 * over HTTP, so implementing them here would be inventing traffic.
 */
const aiWss = new WebSocketServer({ noServer: true });
aiWss.on("connection", (socket) => {
  // A closed tab's turns are detached, as home detaches them since #449.
  socket.on("close", () => detachTurnsOf(socket));
  socket.on("message", (raw) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const message = parsed as {
      type?: string;
      id?: string;
      toolCallId?: string;
      result?: unknown;
      isError?: boolean;
    };
    // Stop: only the socket that asked may stop its turn, as in the service.
    if (message.type === "ai_cancel" && typeof message.id === "string") {
      for (const turn of runningTurns.values()) {
        if (turn.promptId === message.id && turn.socket === socket) {
          turn.controller.abort("cancelled" satisfies TurnStop);
        }
      }
      return;
    }
    if (message.type === "ai_watch_session") {
      watchSession(socket, parsed as { sessionId?: unknown; resume?: unknown });
      return;
    }
    if (
      (message.type === "ai_get_tour" || message.type === "ai_tour_update") &&
      typeof message.id === "string"
    ) {
      if (state.tour === false) {
        // As a content service without the tour's messages answers: its
        // socket schema refuses the message before reading an id.
        socket.send(
          JSON.stringify({ type: "error", message: "Invalid message" }),
        );
        return;
      }
      const asked = (parsed as { state?: unknown }).state;
      if (
        message.type === "ai_tour_update" &&
        (asked === "completed" || asked === "dismissed") &&
        // Forward only: completed is never turned back into dismissed.
        state.tour?.state !== "completed"
      ) {
        state.tour = { state: asked, at: new Date().toISOString() };
      }
      socket.send(
        JSON.stringify({ type: "ai_tour", id: message.id, tour: state.tour }),
      );
      return;
    }
    if (message.type === "ai_setup_update" && typeof message.id === "string") {
      if (state.setupUpdatesToLose > 0) {
        state.setupUpdatesToLose -= 1;
        return;
      }
      socket.send(
        JSON.stringify({
          type: "ai_setup",
          id: message.id,
          setup: updateSetup(
            parsed as {
              setupId?: unknown;
              closed?: unknown;
              firstVersion?: unknown;
            },
          ),
        }),
      );
      return;
    }
    if (message.type === "ai_get_credits" && typeof message.id === "string") {
      const answer = JSON.stringify({
        type: "ai_credits",
        id: message.id,
        credits: state.credits,
      });
      setTimeout(() => socket.send(answer), state.creditsDelayMs);
      return;
    }
    if (message.type === "ai_get_thread" && typeof message.id === "string") {
      socket.send(
        JSON.stringify({
          type: "ai_thread",
          id: message.id,
          thread: threadOf(
            parsed as { setupId?: unknown; sessionId?: unknown },
          ),
        }),
      );
      return;
    }
    if (message.type === "ai_prompt") {
      void playAiTurn(
        socket,
        parsed as {
          id?: string;
          sessionId?: string;
          message?: unknown;
          reportUsage?: boolean;
          hidden?: boolean;
          phase?: unknown;
          setup?: unknown;
          continues?: unknown;
          agents?: { systemPrompt?: unknown; tools?: unknown }[];
        },
      ).catch((err) => {
        console.error("[mock-content-host] ai turn failed", err);
      });
      return;
    }
    if (message.type === "ai_tool_result" && message.toolCallId) {
      if (answersToLose.delete(message.toolCallId)) return;
      const waiting = pendingToolResults.get(message.toolCallId);
      if (waiting) {
        pendingToolResults.delete(message.toolCallId);
        waiting({
          result: message.result,
          isError: message.isError === true,
        });
      }
    }
  });
});

/**
 * Two socket endpoints on one http server, routed by path.
 *
 * `WebSocketServer({ server, path })` cannot do this: each instance adds its own
 * `upgrade` listener and destroys any socket whose path it does not recognise, so
 * a second one would kill the first one's connections. Routing here and handing
 * off with `noServer` is the shape `ws` documents for exactly this case.
 */
server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
    return;
  }
  if (url.pathname === `/v1/${PROJECT}/ai/connect`) {
    const nonce = url.searchParams.get("nonce");
    if (!nonce || !state.nonces.has(nonce)) {
      socket.destroy();
      return;
    }
    aiWss.handleUpgrade(req, socket, head, (ws) => {
      aiWss.emit("connection", ws, req);
    });
    return;
  }
  socket.destroy();
});

/*
 * Standalone (Playwright's `webServer`, `homeWireContract.test.ts`), it
 * listens on its port. In-process (the scenario world's `contentHost.ts`), the
 * importer sets `MOCK_CONTENT_NO_LISTEN=1` and listens on `server` itself, so
 * it decides when the host starts and stops.
 */
if (process.env.MOCK_CONTENT_NO_LISTEN !== "1") {
  server.listen(PORT, () => {
    console.log(
      `[mock-content-host] listening on http://localhost:${PORT} for project ${PROJECT}`,
    );
  });
}

/** The host's http server, for an importer that listens itself. */
export { server, handle };

// #endregion

/**
 * Requests from one member to others, as Val Build answers them (valbuild/home
 * `studio/routes.ts`): POST to ask (every person asked "sent"), GET for the
 * caller's own and those asked of them, and POST `:id/answer`.
 */
const studioRequestsApi: Handler = async (req, res, url) => {
  const caller = callerOf(req);
  if (caller === null) {
    json(res, 401, { message: "Sign in to Val Build again." });
    return;
  }
  const rest = url.pathname.replace(
    /^\/v1\/studio\/orgs\/[^/]+\/projects\/[^/]+\/requests/,
    "",
  );
  if (req.method === "POST" && rest === "") {
    const body = await readJsonBody<{
      to?: unknown;
      kind?: unknown;
      title?: unknown;
      message?: unknown;
      link?: { label?: unknown; path?: unknown };
      want?: unknown;
    }>(req);
    const to = (Array.isArray(body?.to) ? body.to : []).filter(
      (each): each is string =>
        typeof each === "string" &&
        each !== caller &&
        PROFILES.some((profile) => profile.profileId === each),
    );
    const row: StudioRequestRow = {
      id: `request-${studioRequests.length + 1}`,
      kind: typeof body?.kind === "string" ? body.kind : "other",
      title: typeof body?.title === "string" ? body.title : "",
      message: typeof body?.message === "string" ? body.message : "",
      link: {
        label: typeof body?.link?.label === "string" ? body.link.label : "",
        path: typeof body?.link?.path === "string" ? body.link.path : "/",
      },
      want: body?.want ?? null,
      status: "open",
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      requester: caller,
      recipients: to,
    };
    studioRequests.push(row);
    json(res, 200, { id: row.id, sent: to.map(personOf), failed: [] });
    return;
  }
  if (req.method === "GET" && rest === "") {
    json(res, 200, {
      requests: studioRequests
        .filter(
          (row) => row.requester === caller || row.recipients.includes(caller),
        )
        .reverse()
        .map((row) => ({
          id: row.id,
          kind: row.kind,
          title: row.title,
          message: row.message,
          link: row.link,
          want: row.want,
          status: row.status,
          createdAt: row.createdAt,
          resolvedAt: row.resolvedAt,
          requester: personOf(row.requester),
          recipients: row.recipients.map(personOf),
          mine: row.requester === caller,
          askedMe: row.recipients.includes(caller),
        })),
    });
    return;
  }
  const answer = /^\/([^/]+)\/answer$/.exec(rest);
  if (req.method === "POST" && answer !== null) {
    const row = studioRequests.find((each) => each.id === answer[1]);
    if (row === undefined) {
      json(res, 404, { code: "no-such-request", message: "No such request." });
      return;
    }
    const body = await readJsonBody<{ status?: unknown }>(req);
    const status = body?.status;
    const requester = row.requester === caller;
    const recipient = row.recipients.includes(caller);
    const allowed =
      status === "declined"
        ? recipient
        : status === "withdrawn"
          ? requester
          : status === "granted"
            ? requester || recipient
            : false;
    if (!allowed) {
      json(res, 403, { message: "You cannot answer this request." });
      return;
    }
    if (row.status !== "open") {
      json(res, 409, { message: "Someone answered it already." });
      return;
    }
    if (
      status === "declined" ||
      status === "withdrawn" ||
      status === "granted"
    ) {
      row.status = status;
    }
    row.resolvedAt = new Date().toISOString();
    json(res, 200, { ok: true });
    return;
  }
  json(res, 404, { message: `Not a route on this mock: ${url.pathname}` });
};
