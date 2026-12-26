import { z } from "zod";
import type { SerializedSchema } from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";
import {
  JSONValue as JSONValueSchema,
  parseBuildTarget,
  type BuildTargetResponse,
  type SchemaError,
} from "@valbuild/shared/internal";
import {
  StudioPublishError,
  type ServerBuildProgress,
} from "@valbuild/shared/publish";
import type {
  ProposalJobState,
  ProposalPerson,
  ProposalSummary,
} from "../components/proposals/types";
import { proposalStaged } from "./proposalBuildStore";

/**
 * Proposals, as a Studio tab speaks them: through this deployment's
 * `/proposals-api`, which checks the session and carries content's answer
 * back unread (`ValOpsHttp.proposalsApi`). valbuild/home
 * `docs/features/proposals.md`, "Lifecycle".
 *
 * Only what the Studio reads is parsed, and leniently where content may be
 * older than this Studio: an `address` or a `changes` it does not send yet is
 * "no address" and "no count", not a failure to list.
 */

const Job = z.object({
  status: z.enum(["pending", "running", "succeeded", "failed"]),
  lastError: z.string().nullable().optional(),
});

/**
 * What a proposal builds on (valbuild/home `docs/technical/builds.md`, "The
 * proposal's layer"): the site's dependencies; its own, built (`own`), being
 * built (`pending`) or not (`failed`); or none yet, because they changed
 * without a lockfile to match (`lockfile`), which {@link
 * ProposalsClient.computeLockfile} computes. A state this Studio does not know
 * reads as the site's.
 */
const Dependencies = z
  .union([
    z.object({ state: z.enum(["site", "own", "pending"]) }),
    z.object({ state: z.literal("failed"), error: z.string().nullable() }),
    z.object({
      state: z.literal("lockfile"),
      computing: z.boolean(),
      error: z.string().nullable(),
    }),
  ])
  .catch({ state: "site" });
export type ProposalDependencies = z.infer<typeof Dependencies>;

/**
 * An upgrade proposal's upgrade (valbuild/home
 * `docs/technical/upgrade-lifecycle.md`, "The jobs"): `computing` while adept
 * works it out, `staged` once its files are, or `nothing` to upgrade, or
 * `failed` and why.
 */
const UpgradeJson = z.object({
  path: z.enum(["cves", "latest", "majors"]),
  state: z.enum(["computing", "staged", "nothing", "failed"]),
  changes: z.array(
    z.object({
      name: z.string(),
      from: z.string().nullable(),
      to: z.string().nullable(),
      // The specifier, before and after: pnpm moves a range up to the
      // version already installed, a change with no new version. Absent
      // from a Val Build that does not send them yet.
      fromRange: z.string().nullish(),
      toRange: z.string().nullish(),
      kind: z.enum(["major", "minor", "patch"]).nullable().catch(null),
    }),
  ),
  vulnerableBefore: z.number().nullable(),
  vulnerableAfter: z.number().nullable(),
  error: z.string().nullable(),
});
export type ProposalUpgrade = z.infer<typeof UpgradeJson>;

const TypeErrorJson = z.object({
  file: z.string(),
  line: z.number(),
  column: z.number(),
  code: z.number(),
  message: z.string(),
});
/** A type error the base does not have (decision 20). */
export type ProposalTypeError = z.infer<typeof TypeErrorJson>;

/**
 * The typecheck reported for a proposal: of which staged inputs, how many
 * new errors in all, and the first of them.
 */
const TypecheckJson = z.object({
  inputs: z.string(),
  newErrors: z.number(),
  errors: z.array(TypeErrorJson),
  checkedAt: z.string(),
});
export type ProposalTypecheck = z.infer<typeof TypecheckJson>;

const CodeModeJson = z.object({
  on: z.boolean(),
  /** Profile id of who last turned it on or off. */
  changedBy: z.string().nullable(),
  /** ISO time of that. */
  changedAt: z.string().nullable(),
});
/** Code mode, as content keeps it on a proposal. */
export type ProposalCodeModeJson = z.infer<typeof CodeModeJson>;

const GitJson = z.object({
  /** `val/p/<name>`. */
  branch: z.string(),
  branchUrl: z.string(),
  /** The last Commit Val made to the branch; `null` before the first. */
  committed: z
    .object({
      sha: z.string(),
      url: z.string(),
      save: z.string().nullable(),
      by: z.string().nullable(),
      at: z.string().nullable(),
    })
    .nullable(),
  /** Its last save or staging; `null` before the first. */
  head: z.string().nullable(),
  /** Saved or staged since the last Commit: Commit has something to push. */
  uncommitted: z.boolean(),
  /**
   * The last push of somebody else's that was taken in ("Build on their
   * push"); `null` when none was. `building`: their files are staged and the
   * proposal's build does not have them yet, so Publish waits for one.
   * Absent from content older than taking a push in.
   */
  takenIn: z
    .object({
      sha: z.string(),
      url: z.string(),
      by: z.string().nullable(),
      at: z.string().nullable(),
      building: z.boolean(),
    })
    .nullable()
    .optional()
    .catch(undefined),
});
export type ProposalGitJson = z.infer<typeof GitJson>;

const ProposalJson = z.object({
  name: z.string(),
  branch: z.string(),
  displayName: z.string(),
  description: z.string().nullable().optional(),
  ownerId: z.string().nullable().optional(),
  /**
   * Everyone who owns it, `ownerId` first: the authors of changes moved into
   * it together own it together (step 8.2). Absent from older content.
   */
  ownerIds: z.array(z.string()).optional(),
  status: z.enum([
    "open",
    "updating",
    "needs-resolution",
    "merging",
    "merged",
    "closed",
  ]),
  updatedAt: z.string(),
  /** When it was closed. Absent from older content. */
  closedAt: z.string().nullable().optional(),
  closedBy: z.string().nullable().optional(),
  /** When its merge landed. Absent from older content. */
  mergedAt: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  changes: z.number().optional(),
  /** Merged, and what was written during the merge has gone where it goes. */
  carriedOver: z.boolean().optional(),
  /** The proposal what was written during its merge continues in. */
  continuedIn: z.string().nullable().optional(),
  setup: Job.nullable().optional(),
  overlay: Job.nullable().optional(),
  renderCheck: Job.nullable().optional(),
  /** Its own build, once one is made: the address serves it. */
  built: z
    .object({ hash: z.string(), inputs: z.string() })
    .nullable()
    .optional(),
  /**
   * A build Val Build was asked for and has not served: `pending`, or
   * `failed` with why. Absent from content that does not build.
   */
  serverBuild: z
    .object({
      state: z.enum(["pending", "failed"]),
      inputs: z.string(),
      error: z.string().nullable(),
    })
    .nullable()
    .optional(),
  /** What it holds of the project's code. Only on a read of one. */
  staged: z
    .object({
      files: z.array(z.string()),
      inputs: z.string().nullable(),
      buildRequired: z.boolean(),
    })
    .optional(),
  /** What it builds on. Only on a read of one, and absent from older content. */
  dependencies: Dependencies.optional(),
  /** How it was started. A kind this Studio does not know is an editor's. */
  kind: z.string().optional(),
  /** An upgrade proposal's upgrade: what it moves, and where it is. */
  upgrade: UpgradeJson.optional(),
  /** The last typecheck reported for it. Only on a read of one. */
  typecheck: TypecheckJson.nullable().optional(),
  /**
   * Code mode: the proposal's, shared by everyone in it. Who last turned it
   * on or off, and when. Absent from older content, which has none.
   */
  codeMode: CodeModeJson.optional().catch(undefined),
  /**
   * Its git branch, in a connected project: what Val last committed there,
   * and whether anything was saved since. `null` in a project with no
   * repository. Only on a read of one, and absent from older content.
   */
  git: GitJson.nullable().optional().catch(undefined),
});
export type ProposalJson = z.infer<typeof ProposalJson>;

const Staged = z.object({
  files: z.array(z.string()),
  inputs: z.string().nullable(),
  buildRequired: z.boolean(),
});
/** A proposal's staged files, and whether its address needs a build of them. */
export type ProposalStaged = z.infer<typeof Staged>;
const FilesAnswer = z.object({
  files: z.record(z.string(), z.string().nullable()),
  staged: Staged,
});
const StagedAnswer = z.object({
  commit: z.string(),
  staged: Staged,
  /**
   * Whether Val's server saved pending content changes before it staged
   * (`beforeProposalCodeWrite`): a save writes `.val.ts` files the caller
   * did not, so what it holds of the proposal's files is no longer all of
   * them (`projectSnapshot.ts`). Absent where the server did not say.
   */
  savedFirst: z.boolean().optional(),
});
/** What a staging answers. */
export type ProposalStagedAnswer = z.infer<typeof StagedAnswer>;

const ListAnswer = z.object({
  proposals: z.array(ProposalJson),
  siteUrl: z.string().nullable().optional(),
  /**
   * Whether `</>` on the site changes the site's code, in the project's
   * site-code proposal (valbuild/home `docs/technical/proposals.md`, "Code mode
   * on the site"). Absent from content older than it, which has no such
   * proposal: `</>` then lists proposals, as it did.
   */
  siteCodeMode: z.boolean().optional(),
});
const OneAnswer = z.object({ proposal: ProposalJson });
const BuildProgressAnswer = z.object({
  progress: z
    .object({
      inputs: z.string().nullable(),
      queued: z.number().nullable(),
      step: z
        .object({ label: z.string(), index: z.number(), of: z.number() })
        .nullable(),
      built: z.boolean(),
    })
    .nullable(),
});
const LockfileAnswer = z.object({ dependencies: Dependencies });

/**
 * How far content is with what a proposal's code needs before it can be
 * built (`GET /proposals/:name/preparation`, valbuild/home): its setup, an
 * upgrade, its dependencies -- with adept's own account of the job it is at.
 * Every field of `adept` is optional here: a content that says less is read
 * as saying less.
 */
const Preparation = z.object({
  stage: z.string(),
  error: z.string().nullable(),
  adept: z
    .object({
      step: z.string().nullable().optional(),
      queued: z.number().nullable().optional(),
      finished: z.boolean().optional(),
      phase: z
        .object({ index: z.number(), of: z.number() })
        .nullable()
        .optional(),
      packages: z
        .object({ done: z.number(), expected: z.number() })
        .nullable()
        .optional(),
      downloaded: z
        .object({ packages: z.number(), bytes: z.number() })
        .nullable()
        .optional(),
      builder: z
        .object({ label: z.string(), index: z.number(), of: z.number() })
        .nullable()
        .optional(),
      pnpm: z
        .object({ elapsedMs: z.number(), typicalMs: z.number() })
        .nullable()
        .optional(),
    })
    .nullable(),
});
export type ProposalPreparation = z.infer<typeof Preparation>;
const TypecheckAnswer = z.object({ typecheck: TypecheckJson });
/**
 * "Publish when checks pass" on a proposal, as content keeps it (valbuild/home
 * `docs/plans/checks.md`, decision 9). `passed`: the person who set it
 * publishes, from their Studio.
 */
const ChecksWait = z.object({
  state: z.enum([
    "waiting",
    "passed",
    "failed",
    "saved",
    "cancelled",
    "published",
  ]),
  by: z.string(),
  byMe: z.boolean(),
  since: z.string(),
  message: z.string().nullable(),
});
export type ChecksWaitJson = z.infer<typeof ChecksWait>;

/**
 * The `checks` merge check's own part (valbuild/home `docs/plans/checks.md`,
 * phase 3): what the Publish dialog shows of the site's checks, and may
 * offer. See content's `ChecksGateJson`.
 */
const ChecksGate = z.object({
  state: z.enum([
    "not-run",
    "queued",
    "running",
    "comparing",
    "done",
    "could-not-run",
    "out-of-runs",
    "none",
  ]),
  suite: z.string().nullable(),
  reason: z.string().nullable(),
  queue: z.object({ ahead: z.number(), seconds: z.number() }).nullable(),
  summary: z.object({
    passed: z.number(),
    failed: z.number(),
    flaky: z.number(),
    notRun: z.number(),
    total: z.number(),
  }),
  failing: z.array(
    z.object({
      name: z.string(),
      run: z.string(),
      message: z.string(),
      screenshot: z.string().nullable(),
      onSite: z.enum(["passed", "failed", "none"]),
      verdict: z.enum(["blocks", "already-failing"]),
      writes: z.boolean(),
    }),
  ),
  notRun: z.array(z.string()),
  removed: z.array(z.string()),
  runsBackAt: z.string().nullable(),
  overrides: z.boolean(),
  canPublishAnyway: z.boolean(),
  canSkipWait: z.boolean(),
  overriders: z.array(z.string()),
  owners: z.array(z.string()),
  // Who can act on a failing check, for Ask; never the person reading.
  askable: z
    .array(
      z.object({
        profileId: z.string(),
        name: z.string(),
        role: z.enum(["owner", "developer"]),
      }),
    )
    .default([]),
  wait: ChecksWait.nullable(),
});
export type ChecksGateJson = z.infer<typeof ChecksGate>;

/**
 * A site publish's checks before its seal (valbuild/home
 * `docs/plans/checks.md`, decision 13): where they are, and the failure as
 * the Publish dialog shows it. See content's `PublishChecksJson`.
 */
const PublishChecks = z.object({
  job: z.string(),
  state: z.enum([
    "checking",
    "waiting",
    "passed",
    "skipped",
    "anyway",
    "cancelled",
    "moved",
    "ended",
  ]),
  message: z.string().nullable(),
  // A gate this Studio cannot read is shown as its message alone.
  gate: ChecksGate.nullable().catch(null),
  answeredBy: z.string().nullable(),
  waitingSince: z.string().nullable(),
  movesAt: z.string().nullable(),
});
export type PublishChecksJson = z.infer<typeof PublishChecks>;
export type PublishChecksAnswer = "publish-anyway" | "cancel" | "run-again";

const MergeCheck = z.object({
  id: z.string(),
  ok: z.boolean(),
  message: z.string(),
  /** What clears it, when something here does. Unknown actions are none. */
  action: z
    .enum([
      "update-from-site",
      "compute-lockfile",
      "typecheck",
      "build",
      "run-checks",
    ])
    .optional()
    .catch(undefined),
  /** The `checks` check's own part; one this Studio cannot read is none. */
  checks: ChecksGate.optional().catch(undefined),
});
export type MergeCheckJson = z.infer<typeof MergeCheck>;
const MergeChecksAnswer = z.object({
  checks: z.array(MergeCheck),
  canMerge: z.boolean(),
});

/**
 * Something the site and the proposal both changed since it started, as Val's
 * merge reports it (valbuild/home `docs/technical/proposals.md`, "Update from
 * the site").
 * `invalid`: content the merge combined that its schema does not allow.
 */
const UpdateConflict = z.union([
  z.object({
    kind: z.literal("field"),
    moduleFilePath: z.string(),
    path: z.array(z.string()),
    base: z.unknown(),
    site: z.unknown(),
    proposal: z.unknown(),
  }),
  z.object({
    kind: z.literal("invalid"),
    moduleFilePath: z.string(),
    path: z.array(z.string()),
    value: z.unknown(),
    message: z.string(),
  }),
  /** A file both sides changed: a component, or a `.val.ts`'s schema. */
  z.object({
    kind: z.literal("code"),
    file: z.string(),
    base: z.string().nullable(),
    site: z.string().nullable(),
    proposal: z.string().nullable(),
  }),
]);
export type UpdateConflict = z.infer<typeof UpdateConflict>;
const UpdateContentAnswer = z.union([
  z.object({ status: z.literal("updated"), commit: z.string() }),
  z.object({ status: z.literal("up-to-date") }),
  z.object({
    status: z.literal("conflicts"),
    conflicts: z.array(UpdateConflict),
    /** Where the site and the proposal were: sent back with the decisions. */
    siteHead: z.string().nullable(),
    proposalHead: z.string().nullable(),
  }),
]);
export type UpdateContentAnswer = z.infer<typeof UpdateContentAnswer>;
/** A decision about one conflict: which side's value the proposal keeps. */
export type UpdateResolution = {
  moduleFilePath: string;
  path: string[];
  keep: "site" | "proposal";
};
/** The same for a file: which side's code the proposal keeps. */
export type CodeResolution = { file: string; keep: "site" | "proposal" };
/** Where the site and the proposal were when content conflicts were found. */
export type ContentHeads = {
  siteHead: string | null;
  proposalHead: string | null;
};

/** Content's trees, for the builder tab to evaluate: see `MergeTrees`. */
const MergeTreesAnswer = z.object({
  base: z.string().nullable(),
  siteHead: z.string().nullable(),
  proposalHead: z.string().nullable(),
  upToDate: z.boolean(),
  builds: z.object({ base: z.string(), site: z.string() }),
  trees: z.object({
    site: z.record(z.string(), z.string()),
    base: z.record(z.string(), z.string().nullable()),
    proposal: z.record(z.string(), z.string().nullable()),
  }),
  modules: z.record(
    z.string(),
    z.object({
      base: z.string().nullable(),
      site: z.string().nullable(),
      proposal: z.string().nullable(),
    }),
  ),
  sources: z.record(z.string(), JSONValueSchema),
});
const UpdateCodeAnswer = z.union([
  z.object({
    status: z.literal("updated"),
    commit: z.string(),
    proposal: ProposalJson,
  }),
  z.object({ status: z.literal("up-to-date") }),
  z.object({
    status: z.literal("conflicts"),
    conflicts: z.array(UpdateConflict),
  }),
  z.object({
    status: z.literal("evaluate"),
    id: z.string(),
    files: z.record(z.string(), z.string().nullable()),
    sources: z.record(z.string(), JSONValueSchema.nullable()),
  }),
]);
export type UpdateCodeAnswer = z.infer<typeof UpdateCodeAnswer>;
/** A module as evaluating its tree gave it: see `EvaluatedModule`. */
export type EvaluatedModules = Record<
  string,
  {
    schema: SerializedSchema;
    written: JSONValue;
    errors: SchemaError[];
  }
>;
export type UpdateCodeRequest = {
  siteHead: string | null;
  proposalHead: string | null;
  builds: { base: string; site: string };
  evaluated: Record<"base" | "site" | "proposal", EvaluatedModules>;
  resolutions: (UpdateResolution | CodeResolution)[];
  merged?: { id: string; evaluated: EvaluatedModules };
};

/** An answer that was not a success: content's status and its words. */
export class ProposalsApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "ProposalsApiError";
  }

  /**
   * The proposal content named when it refused to create one that exists:
   * a 409 carries it in `details.proposal`.
   */
  existing(): ProposalJson | null {
    if (this.status !== 409) return null;
    const parsed = z
      .object({ details: z.object({ proposal: ProposalJson }) })
      .safeParse(this.body);
    return parsed.success ? parsed.data.details.proposal : null;
  }
}

/**
 * Why content refused to open the site's code mode, by its `details.code`:
 * `off`, the project turned it off (403); `publishing`, a publish is working
 * on the site (409), which Try again outlasts. `null` for any other answer.
 */
export function siteCodeRefusalOf(error: unknown): "off" | "publishing" | null {
  if (!(error instanceof ProposalsApiError)) return null;
  const code = z
    .object({ details: z.object({ code: z.string() }) })
    .safeParse(error.body);
  if (!code.success) return null;
  if (error.status === 403 && code.data.details.code === "site-code-mode-off")
    return "off";
  if (error.status === 409 && code.data.details.code === "publishing")
    return "publishing";
  return null;
}

/**
 * Whether a refused content-only update is one the update with code makes:
 * Val's server says the proposal or the site changed code (`needs-build`), or
 * changed a `.jsonValues()` record in a way only the full merge reads
 * (`needs-full-merge`).
 */
export function needsCodeUpdate(error: unknown): boolean {
  return (
    error instanceof ProposalsApiError &&
    error.status === 409 &&
    z
      .object({ status: z.enum(["needs-build", "needs-full-merge"]) })
      .safeParse(error.body).success
  );
}

const CommitAnswer = z.object({
  commit: z.object({
    sha: z.string(),
    url: z.string(),
    save: z.string(),
    /** `false`: nothing was saved since the last Commit, and nothing was pushed. */
    pushed: z.boolean(),
  }),
  proposal: ProposalJson,
});
export type ProposalCommitAnswer = z.infer<typeof CommitAnswer>;

/**
 * Somebody else pushed to the proposal's branch since Val last did, so Val
 * will not commit over it (content's 409 `someone-pushed`): who, when, and
 * their commit.
 */
const SomeonePushed = z.object({
  code: z.literal("someone-pushed"),
  branch: z.string(),
  branchUrl: z.string(),
  theirs: z.object({
    sha: z.string(),
    url: z.string(),
    message: z.string().nullable().catch(null),
    author: z
      .object({
        name: z.string().nullable().catch(null),
        login: z.string().nullable().catch(null),
        avatarUrl: z.string().nullable().catch(null),
      })
      .nullable()
      .catch(null),
    at: z.string().nullable().catch(null),
  }),
});
export type ProposalSomeonePushed = z.infer<typeof SomeonePushed>;

/**
 * Their push taken into the proposal (valbuild/home's take-push contract):
 * what came in, what kept the proposal's version, and what a proposal cannot
 * hold. Their commit is now what the next Commit is made on top of.
 */
const TakePushAnswer = z.object({
  theirs: SomeonePushed.shape.theirs,
  /** The staging that holds their files; `null` when nothing needed one. */
  commit: z.string().nullable(),
  /** Project paths their push changed that the proposal now holds. */
  taken: z.array(
    z.object({
      path: z.string(),
      change: z.enum(["added", "modified", "deleted"]).catch("modified"),
      /** Held as their git blob: in git and in Publish, not in the preview. */
      binary: z.boolean().catch(false),
    }),
  ),
  /**
   * Files both changed, where the proposal's version stays and the next
   * Commit writes it over theirs. `val-content`: a `.val.ts` whose content
   * the proposal saved.
   */
  keptOurs: z.array(
    z.object({
      path: z.string(),
      reason: z.enum(["both-changed", "val-content"]).catch("both-changed"),
    }),
  ),
  /**
   * What their push changed that a proposal cannot hold (repository paths):
   * the next Commit leaves these as the proposal's base has them.
   */
  notTaken: z.array(z.object({ path: z.string(), reason: z.string() })),
  /** Their tip does not contain what Val expected: history was rewritten. */
  rewritten: z.boolean(),
  merges: z.array(z.string()),
  /** Taken in already, by an earlier press: the lists are that one's. */
  already: z.boolean(),
  proposal: ProposalJson,
});
export type ProposalTakePushAnswer = z.infer<typeof TakePushAnswer>;

/**
 * Why content refused a Commit (or the Commit a Publish makes first), by its
 * `details.code`, for the Studio to offer what helps: their commit to open
 * when someone else pushed, Try again only where trying again can work.
 * `null` for an answer that is not a refused commit.
 *
 * A refused Publish comes back through the publish client's error
 * (`StudioPublishError`, `pressMerge`), with the same body: content refuses
 * it with `/commit`'s status, code and fields.
 */
export function commitRefusalOf(error: unknown):
  | { kind: "someone-pushed"; message: string; pushed: ProposalSomeonePushed }
  | {
      kind:
        | "committing"
        | "github-unavailable"
        | "repository-refused"
        | "no-git-root"
        | "nothing-saved"
        | "saved-since"
        | "other";
      message: string;
      branchUrl: string | null;
    }
  | null {
  const answer =
    error instanceof ProposalsApiError
      ? { status: error.status, body: error.body }
      : error instanceof StudioPublishError
        ? { status: error.statusCode, body: error.body }
        : null;
  if (answer === null || !(error instanceof Error)) return null;
  if (answer.status !== 409 && answer.status !== 502) return null;
  const details = z
    .object({ details: z.object({ code: z.string() }).passthrough() })
    .safeParse(answer.body);
  if (!details.success) return null;
  const pushed = SomeonePushed.safeParse(details.data.details);
  if (pushed.success) {
    return {
      kind: "someone-pushed",
      message: error.message,
      pushed: pushed.data,
    };
  }
  const code = details.data.details.code;
  const branchUrl = z
    .object({ branchUrl: z.string() })
    .safeParse(details.data.details);
  return {
    kind:
      code === "committing" ||
      code === "github-unavailable" ||
      code === "repository-refused" ||
      code === "no-git-root" ||
      code === "nothing-saved" ||
      code === "saved-since"
        ? code
        : "other",
    message: error.message,
    // Home sends "" when it does not know the repository.
    branchUrl:
      branchUrl.success && branchUrl.data.branchUrl !== ""
        ? branchUrl.data.branchUrl
        : null,
  };
}

export type ProposalsClient = {
  list(): Promise<{
    proposals: ProposalJson[];
    siteUrl: string | null;
    siteCodeMode: boolean;
  }>;
  get(name: string, signal?: AbortSignal): Promise<ProposalJson>;
  create(input: {
    displayName: string;
    description?: string;
    /**
     * The create's own id, one per New proposal: sent again, it answers the
     * proposal the first one made rather than making a second.
     */
    requestId: string;
    /**
     * Pending changes on the site to move into it as it is made: all of them,
     * or the create is refused. A restore on the site opens a proposal this way
     * (valbuild/home `docs/technical/proposals.md`, "Restore and going back").
     */
    patchIds?: string[];
    /**
     * An upgrade proposal (valbuild/home `docs/technical/upgrade-lifecycle.md`,
     * "The jobs"): content has adept compute the upgrade and stages it. `skip`:
     * for majors, the packages not to move.
     */
    kind?: "upgrade";
    upgrade?: { path: "cves" | "latest" | "majors"; skip?: string[] };
  }): Promise<ProposalJson>;
  /**
   * Code mode on the site (valbuild/home `docs/technical/proposals.md`, "Code
   * mode on the site"): the project's site-code proposal, made if there is
   * none, with every change pending on the site moved into it. Refused (403
   * `site-code-mode-off`) where the project turned it off, and (409
   * `publishing`) while a publish is working on the site.
   */
  openSiteCode(input: {
    displayName: string;
    requestId: string;
  }): Promise<ProposalJson>;
  rename(name: string, displayName: string): Promise<ProposalJson>;
  /**
   * Turn code mode on or off, for everyone in the proposal. At the
   * proposal's own address, Val's server saves every pending change first
   * when it is turned on. Nothing is discarded when it is turned off.
   */
  setCodeMode(
    name: string,
    on: boolean,
    signal?: AbortSignal,
  ): Promise<ProposalJson>;
  /**
   * Commit the proposal as it was last saved to its git branch, as one
   * commit, in a connected project. `save`: the last save the person saw
   * (`git.head`); refused when there is a newer one. See
   * {@link commitRefusalOf} for why it can be refused.
   */
  commit(
    name: string,
    input: { message: string; save?: string },
  ): Promise<ProposalCommitAnswer>;
  /**
   * Build on their push: bring somebody else's push to the proposal's branch
   * into the proposal (their changed files staged, the proposal's version
   * kept where both changed) and make their commit the next Commit's parent.
   * `sha` is their commit, as the `someone-pushed` refusal named it: refused
   * with a `someone-pushed` of its own when the branch moved again since.
   * At the proposal's own address, Val's server saves every pending change
   * first. See `buildOnTheirPush` for every way it can be refused.
   */
  takePush(name: string, sha: string): Promise<ProposalTakePushAnswer>;
  close(name: string): Promise<ProposalJson>;
  reopen(name: string): Promise<ProposalJson>;
  retrySetup(name: string): Promise<ProposalJson>;
  /** Whether it may be merged into the site now, and if not, who to ask. */
  mergeChecks(
    name: string,
  ): Promise<{ checks: MergeCheckJson[]; canMerge: boolean }>;
  /**
   * "Publish when checks pass" (valbuild/home `docs/plans/checks.md`,
   * decision 9), for what the proposal has saved now. How it stands is in
   * the `checks` merge check's `checks.wait`.
   */
  setChecksWait(name: string): Promise<ChecksWaitJson | null>;
  /** Cancel it: nothing is published. */
  cancelChecksWait(name: string): Promise<boolean>;
  /**
   * A site publish's checks before its seal, by its job: what the Studio
   * that published shows while they run or a failure waits. Reading them is
   * also how Val Build knows the editor is still there.
   */
  publishChecks(job: string): Promise<PublishChecksJson>;
  /**
   * Answer a site publish's failing checks: Publish anyway (only for those
   * who hold Publish past failing checks), Cancel, or Run again.
   */
  answerPublishChecks(
    job: string,
    answer: PublishChecksAnswer,
  ): Promise<PublishChecksJson>;
  /**
   * What it holds of the project's files -- every path its saves and
   * stagings wrote, `null` for a delete -- and what is staged. Over the
   * site's source, the proposal's project. valbuild/home
   * `docs/technical/proposals.md`, "Staged files".
   */
  files(name: string): Promise<z.infer<typeof FilesAnswer>>;
  /**
   * Stage files in it: change the project's code there. `null` deletes.
   * `basedOn`: what each path was read as when these were made from it
   * (`stagedTextSha` of the proposal's own text, `null` for none of its
   * own); content refuses the staging (409 `file-moved`) when one has
   * changed since, rather than overwrite someone else's change.
   */
  stageFiles(
    name: string,
    files: Record<string, string | null>,
    message?: string,
    basedOn?: Record<string, string | null>,
  ): Promise<z.infer<typeof StagedAnswer>>;
  /**
   * Onto the site as it is now: its base build becomes the site's, and its
   * staged code needs building again. The site-code check's action.
   */
  updateFromSite(name: string): Promise<ProposalJson>;
  /** How far its dependencies are, in adept's words: see `Preparation`. */
  preparation(name: string): Promise<ProposalPreparation>;
  /**
   * Update from the site for a proposal that changes only content: the
   * site's published changes merged into it, at its own address. Conflicts
   * come back for a person; the same call with their `resolutions`, and the
   * heads the conflicts answer named, merges -- unless the site or the
   * proposal moved since, when the conflicts come back as they are now.
   * The published-since check's action.
   */
  updateContent(
    name: string,
    resolutions: UpdateResolution[],
    heads?: ContentHeads,
  ): Promise<UpdateContentAnswer>;
  /**
   * Update from the site with code: content's three trees, for the builder
   * tab to evaluate (valbuild/home `docs/technical/proposals.md`, "Update from
   * the site").
   */
  mergeTrees(name: string): Promise<z.infer<typeof MergeTreesAnswer>>;
  /**
   * The merge of those trees, at the proposal's own address: first the merge
   * for the tab to evaluate (`evaluate`), then -- sent again with that
   * evaluation as `merged` -- committed.
   */
  updateCode(name: string, body: UpdateCodeRequest): Promise<UpdateCodeAnswer>;
  /**
   * "Go back to this point" with the code: the files of the build the site
   * served at `commit` (a commit of the site's history) staged in it, and that
   * build served at its address. valbuild/home `docs/technical/proposals.md`,
   * "Restore and going back".
   */
  restoreCode(name: string, commit: string): Promise<ProposalJson>;
  /**
   * What a build of it targets: the site's, or -- when it changed the project's
   * dependencies -- its own framework and layer, which content had adept build
   * (valbuild/home `docs/technical/builds.md`, "The proposal's layer"). A 409
   * while they are being built or when they could not be, which says so.
   */
  buildTarget(name: string): Promise<ProposalBuildTarget>;
  /**
   * Report the typecheck of its staged `inputs`: the errors the site's code
   * does not have (decision 20). A proposal with dependencies of its own is
   * not published until one is reported, with none.
   */
  reportTypecheck(
    name: string,
    report: {
      inputs: string;
      newErrors: ProposalTypeError[];
      count?: number;
    },
  ): Promise<ProposalTypecheck>;
  /**
   * Compute the lockfile of a proposal whose dependencies changed without one
   * to match: content has adept work it out and stages it, which builds the
   * dependencies from it. Answers at once, with what the proposal now builds
   * on; a 409 when there is nothing to compute.
   */
  computeLockfile(name: string): Promise<ProposalDependencies>;
  /** Serve a build of its staged files, uploaded as `publishId`, at its address. */
  serveBuild(
    name: string,
    build: { publishId: string; inputs: string },
  ): Promise<ProposalJson>;
  /**
   * Ask Val Build to build its staged files `inputs` names and serve the
   * build (`buildProposalOnServer`): answered at once, with `serverBuild`
   * pending. A 409 with `details.code: "server-builds-off"` for a project it
   * does not build yet.
   */
  askBuild(name: string, inputs: string): Promise<ProposalJson>;
  /**
   * How far Val Build's build of the staged files `inputs` names is
   * (valbuild/home `GET /proposals/:name/build-progress`), or `null` when it
   * cannot be told: no build runs, a build of other files, or content from
   * before it said (404).
   */
  buildProgress(
    name: string,
    inputs: string,
  ): Promise<ServerBuildProgress | null>;
  /**
   * Ask Val Build for a quick preview of its staged files `inputs` names
   * (`quickPreviewOnServer`): the browser half of their build, for the
   * page's quick preview worker, answered when it is built. Nothing is
   * served. A 409 with `details.code: "server-builds-off"` for a project it
   * does not build yet.
   */
  quickPreview(name: string, inputs: string): Promise<QuickPreviewAnswer>;
};

/** What Val Build answers a quick preview with. */
export type QuickPreviewAnswer = z.infer<typeof QuickPreviewAnswer>;
const QuickPreviewAnswer = z.object({
  inputs: z.string(),
  files: z.record(
    z.string(),
    z.object({
      body: z.string(),
      contentType: z.string(),
      base64: z.literal(true).optional(),
    }),
  ),
  timings: z.object({ prepare: z.number(), total: z.number() }).optional(),
});

/**
 * A proposal's build target, and whose layer it is: `own` when the proposal
 * changed the dependencies and builds on the layer content had built for it,
 * `site` otherwise.
 */
export type ProposalBuildTarget = {
  target: BuildTargetResponse;
  layer: "site" | "own";
};

const LayerOf = z.object({ layer: z.enum(["site", "own"]).optional() });

export function createProposalsClient(options: {
  /** This deployment's Val API, e.g. `/api/val`. */
  api: string;
  fetchImpl?: typeof fetch;
}): ProposalsClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = `${options.api.replace(/\/+$/, "")}/proposals-api`;
  const call = async (
    path: string,
    method: "GET" | "POST" | "PATCH",
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      // The session cookie is the whole credential this end has.
      credentials: "same-origin",
      ...(signal === undefined ? {} : { signal }),
      ...(body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = text === "" ? undefined : JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (!res.ok) {
      throw new ProposalsApiError(res.status, messageOf(parsed, res), parsed);
    }
    return parsed;
  };
  const one = async (
    path: string,
    method: "GET" | "POST" | "PATCH",
    body?: unknown,
    signal?: AbortSignal,
  ) => OneAnswer.parse(await call(path, method, body, signal)).proposal;
  const at = (name: string) => `/${encodeURIComponent(name)}`;
  return {
    list: async () => {
      const answer = ListAnswer.parse(await call("", "GET"));
      return {
        proposals: answer.proposals,
        siteUrl: answer.siteUrl ?? null,
        siteCodeMode: answer.siteCodeMode ?? false,
      };
    },
    get: (name, signal) => one(at(name), "GET", undefined, signal),
    create: (input) => one("", "POST", input),
    openSiteCode: (input) => one("", "POST", { ...input, kind: "site-code" }),
    rename: (name, displayName) => one(at(name), "PATCH", { displayName }),
    setCodeMode: (name, on, signal) =>
      one(`${at(name)}/code-mode`, "POST", { on }, signal),
    commit: async (name, input) =>
      CommitAnswer.parse(await call(`${at(name)}/commit`, "POST", input)),
    takePush: async (name, sha) =>
      TakePushAnswer.parse(
        await call(`${at(name)}/take-push`, "POST", { sha }),
      ),
    close: (name) => one(`${at(name)}/close`, "POST", {}),
    reopen: (name) => one(`${at(name)}/reopen`, "POST", {}),
    retrySetup: (name) => one(`${at(name)}/setup/retry`, "POST", {}),
    mergeChecks: async (name) =>
      MergeChecksAnswer.parse(await call(`${at(name)}/merge-checks`, "GET")),
    setChecksWait: async (name) =>
      z
        .object({ wait: ChecksWait.nullable() })
        .parse(await call(`${at(name)}/checks-wait`, "POST", {})).wait,
    cancelChecksWait: async (name) =>
      z
        .object({ cancelled: z.boolean() })
        .parse(await call(`${at(name)}/checks-wait/cancel`, "POST", {}))
        .cancelled,
    publishChecks: async (job) =>
      z
        .object({ checks: PublishChecks })
        .parse(
          await call(`/publish-jobs/${encodeURIComponent(job)}/checks`, "GET"),
        ).checks,
    answerPublishChecks: async (job, answer) =>
      z
        .object({ checks: PublishChecks })
        .parse(
          await call(
            `/publish-jobs/${encodeURIComponent(job)}/checks-answer`,
            "POST",
            { answer },
          ),
        ).checks,
    files: async (name) =>
      FilesAnswer.parse(await call(`${at(name)}/files`, "GET")),
    stageFiles: async (name, files, message, basedOn) => {
      const answer = StagedAnswer.parse(
        await call(`${at(name)}/files`, "POST", {
          files,
          ...(message !== undefined ? { message } : {}),
          ...(basedOn !== undefined ? { basedOn } : {}),
        }),
      );
      // Announced from here, so every staging this Studio makes is: what
      // shows the change starts from this answer, not from another read.
      proposalStaged(name, answer.staged);
      return answer;
    },
    buildTarget: async (name) => {
      const answer = await call(`${at(name)}/build-target`, "GET");
      return {
        target: parseBuildTarget(answer),
        layer: LayerOf.parse(answer).layer ?? "site",
      };
    },
    reportTypecheck: async (name, report) =>
      TypecheckAnswer.parse(await call(`${at(name)}/typecheck`, "POST", report))
        .typecheck,
    computeLockfile: async (name) =>
      LockfileAnswer.parse(await call(`${at(name)}/lockfile`, "POST", {}))
        .dependencies,
    serveBuild: (name, build) => one(`${at(name)}/build`, "POST", build),
    askBuild: (name, inputs) => one(`${at(name)}/build`, "POST", { inputs }),
    buildProgress: async (name, inputs) => {
      const answer = BuildProgressAnswer.safeParse(
        await call(`${at(name)}/build-progress`, "GET").catch(() => null),
      );
      const progress = answer.success ? answer.data.progress : null;
      return progress === null || progress.inputs !== inputs
        ? null
        : {
            queued: progress.queued,
            step: progress.step,
            built: progress.built,
          };
    },
    quickPreview: async (name, inputs) =>
      QuickPreviewAnswer.parse(
        await call(`${at(name)}/quick-preview`, "POST", { inputs }),
      ),
    updateFromSite: (name) => one(`${at(name)}/update-from-site`, "POST", {}),
    preparation: async (name) =>
      Preparation.parse(await call(`${at(name)}/preparation`, "GET")),
    updateContent: async (name, resolutions, heads) =>
      UpdateContentAnswer.parse(
        await call(`${at(name)}/update-content`, "POST", {
          resolutions,
          ...heads,
        }),
      ),
    restoreCode: (name, commit) =>
      one(`${at(name)}/restore-code`, "POST", { commit }),
    mergeTrees: async (name) =>
      MergeTreesAnswer.parse(await call(`${at(name)}/merge-trees`, "GET")),
    updateCode: async (name, body) =>
      UpdateCodeAnswer.parse(
        await call(`${at(name)}/update-code`, "POST", body),
      ),
  };
}

function messageOf(parsed: unknown, res: Response): string {
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "message" in parsed &&
    typeof parsed.message === "string"
  ) {
    return parsed.message;
  }
  return `The proposals API answered ${res.status}.`;
}

/**
 * Whether an answer means "this project has no proposals here" rather than
 * "something went wrong": proposals turned off (404), a server with no
 * content service (501). A server too old to know the route is a 404 too.
 */
export function meansNoProposals(error: unknown): boolean {
  return (
    error instanceof ProposalsApiError &&
    (error.status === 404 || error.status === 501)
  );
}

/** A job as the bar and the list show it. */
export function jobState(
  job: z.infer<typeof Job> | null | undefined,
): ProposalJobState | null {
  if (!job) return null;
  if (job.status === "failed") {
    return { status: "failed", error: job.lastError ?? null };
  }
  return { status: job.status };
}

/**
 * A proposal as the screens show it. `viewer` is the profile id of the person
 * looking, so lists can say "You"; `people` names the rest.
 */
/**
 * The proposal `</>` on the site opens (valbuild/home
 * `docs/technical/proposals.md`, "Code mode on the site"): the Studio shows it
 * as the site in code mode, not as a proposal someone named.
 */
export function isSiteCode(json: Pick<ProposalJson, "kind">): boolean {
  return json.kind === "site-code";
}

export function toSummary(
  json: ProposalJson,
  viewer: string | null,
  people: (id: string) => ProposalPerson | null,
): ProposalSummary {
  const owner = json.ownerId ? people(json.ownerId) : null;
  return {
    name: json.name,
    displayName: json.displayName,
    description: json.description ? json.description : null,
    /*
     * The screens know three states. Updating, needing resolution and
     * merging are all still OPEN -- the work going on in them arrives with
     * merging and with the git sessions, which will say so in their own words.
     */
    status:
      json.status === "merged" || json.status === "closed"
        ? json.status
        : "open",
    owner,
    ownedByViewer:
      viewer !== null &&
      (json.ownerIds ?? (json.ownerId ? [json.ownerId] : [])).includes(viewer),
    changes: json.changes ?? 0,
    ...(json.upgrade !== undefined ? { upgrade: true } : {}),
    ...(isSiteCode(json) ? { siteCode: true } : {}),
    updatedAt: json.updatedAt,
    ...(json.setup !== undefined ? { setup: jobState(json.setup) } : {}),
    ...(json.closedBy ? { closedBy: people(json.closedBy) } : {}),
  };
}

/**
 * Where to send the browser to be in a proposal -- or on the site -- on the
 * same Studio page it is on now: the proposal is a copy of the site, so the
 * page this editor is looking at is there too.
 */
export function sameStudioPageAt(
  origin: string,
  here: Pick<Location, "pathname" | "search" | "hash">,
): string {
  return new URL(`${here.pathname}${here.search}${here.hash}`, origin).href;
}
