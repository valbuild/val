import type { CommentStore } from "../components/comments/commentStore";
import { OFFER_COPY } from "../components/OfferCard";
import {
  editingTourRun,
  tourPlaceOf,
  type EditingTourStep,
} from "../components/shell/editingTour";
import { OfferSketchpadArgs, StartTourArgs } from "./onboardingOffers";
import {
  createOpenOffers,
  offerResult,
  saidJustBuild,
} from "./assistantOffers";
import { markTour, mayOfferTour, tourSeenNow } from "./tourSeen";
import { isTourOffered, readStudioSettings } from "./studioSettings";
import type { AssistantComment } from "../components/comments/assistantComments";
import { finishedHere } from "../proposals/finishedProposal";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Json, PatchId, ValidationErrors } from "@valbuild/core";
import {
  applyPatch,
  deepClone,
  JSONOps,
  type JSONValue,
} from "@valbuild/core/patch";
import { result } from "@valbuild/core/fp";
import type { AITranscriptEntry, ParentRef } from "@valbuild/shared/internal";

/**
 * The JSON patch applier, shared by every speculative validation below.
 *
 * Module scope because it is stateless and constructing one per call would be
 * an allocation per AI tool call for no reason.
 */
const ops = new JSONOps();

/**
 * How long after a check finishes, or a turn ends, the follow-up waits
 * before it looks: the chat has rendered the turn's end, and checks that
 * finish together are weighed together.
 */
const FOLLOW_UP_SETTLE_MS = 500;
import { useValSystem } from "../stores/react/SystemContext";
import { latestRender, mintRender } from "../proposals/renders";
import {
  codeModeContinuation,
  continuationOf,
  markContinued,
  wasContinued,
  withoutContinuation,
} from "../proposals/continueHandoff";

/** How long a carried conversation waits for code mode before it gives up. */
const CONTINUE_WAIT_MS = 2 * 60_000;
import { savedSeqOf } from "../stores/savedSeq";
import { takeToolNotices, withToolNotices } from "../proposals/toolNotices";
import { createTurnTimer, describeTurnTiming } from "./turnTiming";
import { usePageCheckSession } from "./usePageCheckSession";
import {
  createChecksFollowUp,
  withRideAlong,
} from "../proposals/checksFollowUp";
import { subscribeBackgroundLint } from "../proposals/backgroundLint";
import {
  askPageCheck,
  subscribePageCheck,
  MESSAGE_VERIFIER_TOOL,
  pickPageCheckModel,
  VERIFY_TOOL,
} from "../proposals/pageCheck";
import {
  scheduleBackgroundChecks,
  stagedInputsOf,
} from "../proposals/backgroundChecks";
import { createCodeClients } from "../proposals/codeClients";
import { studioCodeToolDeps } from "../proposals/studioCodeTools";
import type {
  AIChatHandle,
  AskUserQuestionAnswer,
  ChatMessage,
  ChatMessageAttachment,
  SendContext,
} from "../components/AIChat";
import type { ProposalParticipant } from "../components/proposals/types";
import {
  toolCallDetail,
  toolCallDetailOfArguments,
} from "../components/aiToolCallWriting";
import {
  applyWatchedEvent,
  runningAsker,
  someoneElseAdded,
} from "./sharedChat";
import {
  WRITE_TOOLS,
  answeredBefore,
  redeliveredWrite,
  rememberAnswer,
  rememberWrite,
  tabStorage,
} from "./redeliveredWrites";
import {
  CodeModeCardResult,
  toolErrorText,
  chatMessagesOf,
  snapshotEntries,
  type TurnSnapshot,
} from "./transcriptMessages";
import { AskUserQuestionArgs } from "./askUserQuestion";
import {
  needsWebSearchConfirmation,
  webSearchConfirmationOf,
  webSearchConfirmationQuestions,
} from "./webSearchGate";
import {
  pageSubmitConfirmationOf,
  refusePageApproval,
  runGatedInteractPage,
} from "./pageSubmitGate";
import {
  patchChangesWebSearchSetting,
  readWebSearchSetting,
  REQUEST_WEB_SEARCH_TOOL_NAME,
  webSearchRequestOutcome,
  webSearchRequestQuestions,
  webSearchSettingOps,
  hasAssistantSection,
  type WebSearchRequestOutcome,
  type WebSearchAsk,
} from "./webSearchSetting";
import type { ChatDocument } from "../components/AIChatEditor";
import {
  SessionImageToPatchError,
  useAIModelSelection,
  useAvailableAIModel,
  useCurrentAuthorId,
  useCurrentProfile,
  useCurrentProposal,
  useProfilesByAuthorId,
  useValMode,
  useAIContext,
  useClient,
  type AIMessagesResponse,
} from "../components/ValProvider";
import { createSketchpadClient } from "../components/sketchpad/sketchpadClient";
import {
  CONVERT_SESSION_IMAGE_TOOL,
  runConvertSessionImage,
} from "../utils/convertSessionImage";
import { encodeImage } from "../utils/encodeImage";
import {
  refusedEntryChanges,
  refusedEntryChangesMessage,
} from "../utils/refusedEntryChanges";
import { knownSketchMedia } from "../components/sketchpad/sketchMediaLibrary";
import { useSketchpadsState } from "../components/sketchpad/SketchpadsState";
import {
  isSketchpadToolName,
  runSketchpadTool,
} from "../components/sketchpad/sketchpadTools";
import { useGetDirectFileUploadSettings } from "../components/ValFieldProvider";
import type {
  AIModel,
  AISession,
  AIServerMessage,
  AIToolCallMessage,
  AIPromptMessage,
  AISteerMessage,
  AIToolResultMessage,
} from "./useAIWebSocket";
import { reportWaitingOnPerson } from "./aiTurnTrace";
import {
  promptContentBlocks,
  routeSteerStatus,
  steerContentBlocks,
  withComments,
  createSteerLedger,
} from "./steerWire";
import {
  AssistantSettings,
  NO_ASSISTANT_SETTINGS,
  readAssistantSettings,
  settingsModuleFilePath,
} from "./assistantSettings";
import { useAISearch } from "./useAISearch";
import { randomUUID } from "../utils/randomUUID";
import { createAskedTurns, type AskedTurn } from "./askedTurns";
import { retryWithBackoff } from "../utils/retryWithBackoff";
import {
  conversationThread,
  useConversationThread,
  noteThreadSessionBorn,
  promptThreadFields,
  proposalFactsNow,
} from "./conversationThread";
import {
  noteBuildCall,
  noteTurnEnded,
  noteTurnEndMissed,
  settleMissedEnd,
  setupTurnOpen,
  BUILD_STOPPED,
  noteWatchedTurn,
  reportWatched,
  reportBuildSteps,
  reportSetupTurnRunning,
  setupBuildingNow,
  setupTabState,
  setupTurnsSeen,
} from "./setupMode";
import {
  noteSetupEvent,
  noteSetupMessage,
  replaySetup,
  setupTakeover,
  type SetupTakeover,
  reportAssistantConnected,
} from "./setupLog";
import { toast } from "../components/designSystem/sonner";
import { useAssistantAvailability } from "./useAssistantAvailability";
import { useAIValidation } from "./useAIValidation";
import type {
  ImageMetadata,
  ModuleFilePath,
  SerializedSchema,
  Source,
  SourcePath,
  ValidationError,
} from "@valbuild/core";
import { getSourcePathFromRoute, Internal } from "@valbuild/core";
import { Patch } from "@valbuild/shared/internal";
import { localeWriteCheck } from "../components/access/localeWrite";
import { useNavigation } from "../components/ValRouter";
import { getNavPathFromAll } from "../components/getNavPath";
import { filterBlockingValidationErrors } from "@valbuild/shared/internal";
import { readImageFromFile } from "../utils/readImage";
import {
  useRemoteUploadSettings,
  type RemoteUploadReadiness,
} from "../components/ValRemoteProvider";
import { nameSessionImageRemote } from "../utils/sessionImageToRemote";
import { galleryEntrySchemaOf } from "../utils/uploadLocalMedia";
import { z } from "zod";
import {
  buildImageGalleryPatch,
  buildRemoveImageGalleryEntryPatch,
  isRemoteSchema,
  type BuildResult,
} from "@valbuild/shared/internal";
import {
  buildDuplicatePatch,
  buildEmptyAtPathPatch,
  describeContainerAtPath,
} from "@valbuild/shared/internal";
import {
  expandSessionKeysInPatch,
  type ExpandResult,
  type SessionKeyRemoteNamer,
} from "./expandSessionKeysInPatch";
import { useProjectLocales } from "./useProjectLocales";
import { useAccess } from "./useAccess";
import {
  stagedCode,
  isCodeTool,
  runCodeTool,
  runQuickPreviewTool,
} from "../proposals/proposalCode";
import { quickPreviewRunner } from "../proposals/quickPreviewControl";
import {
  NO_PREVIEW,
  READ_PAGE_LOG_TOOL,
  INTERACT_PAGE_TOOL,
  runReadPage,
  runReadPageLog,
  runScreenshotPage,
} from "./pageTools";
import {
  takePointedAt,
  type AssistantPage,
} from "../components/shell/canvas/AssistantPage";
import type { PageApproval, PickedElement } from "@valbuild/shared/internal";
import {
  markTypeErrorsTold,
  scheduleTypecheck,
  subscribeProposalTypecheck,
  typecheckProposal,
  typecheckStatusOf,
} from "../proposals/useProposalTypecheck";
import {
  proposalCodeChanged,
  proposalBuildControl,
  setAssistantWorking,
  useProposalBuild,
} from "../proposals/useProposalBuild";
import {
  codeModeState,
  useCodeModeState,
  openSiteCodeMode,
  requestCodeModeMenu,
  turnOnCodeMode,
  whenCodeModeOn,
} from "../proposals/codeMode";
import type { CodeModeRequest } from "../components/CodeModeRequestCard";
import {
  ShowGuideArgs,
  createGuideCall,
  guideResult,
  guideTargetsOnScreen,
  guideTourSteps,
  type GuideCall,
} from "../components/shell/assistantGuide";
import { useShellTour } from "../components/shell/shellTour";
import type { GuideCardActions } from "../components/AIChatToolActivities";
import { isInCodeMode } from "./assistantPersona";
import {
  createProjectContextHolder,
  PROJECT_CONTEXT_WAIT_MS,
  readProjectContext,
  type ProjectContext,
} from "../proposals/projectContext";
import { codeIntelFor } from "../proposals/codeIntelForProject";
import { createDirectoryInstructionsGiven } from "../proposals/directoryInstructions";
import {
  pickedElementContext,
  type PickedSources,
} from "../proposals/projectMap";
import { assistantSystemPrompt } from "./assistantSystemPrompt";
import { capToolResult, cappedToolResult } from "./capToolResult";
import { patchPathHint, valueAtPath } from "./sourceAtPath";
import { allSchemaAnswer } from "./allSchemaAnswer";
import {
  assistantTools,
  createOfferedTools,
  SERVER_TOOLS,
} from "./assistantTools";

type AskUserQuestions = z.infer<typeof AskUserQuestionArgs>["questions"];

export type UseAIOptions = {
  /** Initial session id to load on mount (e.g. read from URL). When null, the chat starts in an unborn state. */
  initialSessionId?: string | null;
  /** Called when the session transitions from unborn → born (first send) or when an existing session is loaded. */
  onSessionBorn?: (id: string) => void;
  /** Called when the session returns to the unborn state (newSession, or loadSession failure). */
  onSessionCleared?: () => void;
  /**
   * The page in the Studio's preview: what the Assistant's Select pointed at,
   * which goes with the next message, and the page `read_page` reads.
   * Absent outside the Studio.
   */
  page?: AssistantPage | null;
  /**
   * The comments for the assistant, written around the Studio. A message
   * carries its own (taken off the tray by the chat when it was written);
   * this is only told when a new chat gets its id, so the drafts written
   * for it move with it. Absent outside the Studio.
   */
  comments?: CommentStore | null;
};

/**
 * How the assistant's tools name a session image in remote storage. Needs the
 * project's remote settings, so a remote image fails here, saying why, until
 * they have loaded.
 */
function nameRemoteWith(
  remoteUpload: RemoteUploadReadiness,
): SessionKeyRemoteNamer {
  return async ({ localPath, patchId, remoteSchema, metadata, sha256 }) => {
    if (remoteUpload.status !== "ready") {
      return {
        status: "error",
        message: `Remote files are not ready: ${remoteUpload.message}`,
      };
    }
    return nameSessionImageRemote({
      localPath,
      patchId,
      schema: remoteSchema,
      metadata,
      sha256,
      remote: remoteUpload.settings,
    });
  };
}

export function useAI(
  chatRef: React.RefObject<AIChatHandle | null>,
  opts?: UseAIOptions,
) {
  const {
    subscribeToWsMessages,
    sendWsMessage,
    isWsConnected,
    aiAuthError,
    aiGetSessions,
    aiGetSessionMessages,
    aiGetSessionTranscript,
    aiSetSessionName,
    aiSessionImagesToPatchFile,
  } = useAIContext();
  /**
   * The chats where the person said Just build it: no more sketch offers.
   * Recorded as they press it, and from the transcript whenever a chat is
   * read, so a reload or another tab's answer counts too.
   */
  const justBuildRef = useRef<Set<string>>(new Set());
  const noteJustBuild = useCallback(
    (sessionId: string, entries: readonly AITranscriptEntry[]) => {
      if (saidJustBuild(entries)) justBuildRef.current.add(sessionId);
    },
    [],
  );
  /**
   * A chat as the content service has it: its messages, which the shared
   * chat's bookkeeping reads (`takeServerMessages`), and what to show of it
   * (`chatMessagesOf`): its transcript, in the order it happened, when there
   * is one. A transcript that cannot be read is not a chat that cannot be:
   * the messages are shown instead.
   */
  const readChat = useCallback(
    async (
      sessionId: string,
      /** The chat's running turn, which this Studio re-attached to. */
      snapshot?: TurnSnapshot,
      takeover?: SetupTakeover,
    ): Promise<{
      messages: ServerMessage[];
      shown: ChatMessage[];
      /** The chat's log; `null` where there is none, or it was not read. */
      log: readonly AITranscriptEntry[] | null;
    }> => {
      const turnsSeen = setupTurnsSeen();
      const [res, transcript] = await Promise.all([
        aiGetSessionMessages(sessionId),
        aiGetSessionTranscript(sessionId)
          .then((res) => {
            // The first version's steps, what was done of them, and how the
            // turn that builds it ended, when this is a part of its
            // conversation.
            if (takeover === undefined) replaySetup(sessionId, res, turnsSeen);
            else takeover.read(res, turnsSeen);
            return res;
          })
          .catch((err: unknown) => {
            Internal.log.debug("Could not read the chat's transcript:", err);
            takeover?.read(null, turnsSeen);
            return null;
          }),
      ]);
      if (transcript !== null) noteJustBuild(sessionId, transcript.entries);
      if (
        transcript !== null &&
        sessionIdRef.current === sessionId &&
        inFlightPromptIdRef.current === null
      ) {
        askedTurnsRef.current.logRead(transcript.entries);
      }
      return {
        messages: res.messages,
        log: transcript?.entries ?? null,
        shown: chatMessagesOf(
          sessionId,
          transcript,
          res.messages,
          participantOfRef.current,
          snapshot,
        ),
      };
    },
    [aiGetSessionMessages, aiGetSessionTranscript, noteJustBuild],
  );
  const readChatMessages = useCallback(
    async (sessionId: string): Promise<ChatMessage[]> =>
      (await readChat(sessionId)).shown,
    [readChat],
  );
  const valSystem = useValSystem();
  // For the socket's handlers, which outlive a render: the system as it is now.
  const valSystemRef = useRef(valSystem);
  valSystemRef.current = valSystem;
  /*
   * The sketchpad tools (`components/sketchpad/sketchpadTools.ts`): the
   * server's sketchpads, and the shell's state of them when there is one, so
   * what the assistant makes is opened for the person. Refs, like the code
   * tools below, because the message handler is subscribed once.
   */
  const valClient = useClient();
  const sketchpadClient = useMemo(
    () => createSketchpadClient(valClient),
    [valClient],
  );
  const sketchpadClientRef = useRef(sketchpadClient);
  sketchpadClientRef.current = sketchpadClient;
  const sketchpadsState = useSketchpadsState();
  const sketchpadsStateRef = useRef(sketchpadsState);
  sketchpadsStateRef.current = sketchpadsState;
  // "Send to AI" in the Sketchpad: a message in this chat, as the person's.
  useEffect(
    () =>
      sketchpadsState?.registerAssistant((message) => {
        if (!chatRef.current) {
          return false;
        }
        chatRef.current.sendUserMessage(message);
        return true;
      }),
    [sketchpadsState, chatRef],
  );
  /*
   * The code tools (valbuild/home `docs/technical/proposals.md`, "Staged
   * files"): the proposal this Studio is in, its build, and the two APIs they
   * read. Refs, because the message handler below is subscribed once.
   */
  const studioProposal = useCurrentProposal();
  const currentProposal = studioProposal;
  const currentProposalRef = useRef(currentProposal);
  currentProposalRef.current = currentProposal;
  const valMode = useValMode();
  const valModeRef = useRef(valMode);
  valModeRef.current = valMode;
  const proposalBuild = useProposalBuild().build;
  const proposalBuildRef = useRef(proposalBuild);
  /**
   * `uploadAiImage`, for the message handler above where it is declared:
   * `screenshot_page` uploads its picture as an image of the chat.
   */
  const uploadAiImageRef = useRef<
    ((file: File) => Promise<{ key: string }>) | null
  >(null);
  /** The files this tab put in the chat, by key: `convert_session_image`. */
  const sessionFilesRef = useRef(new Map<string, File>());
  const pageRef = useRef(opts?.page ?? null);
  pageRef.current = opts?.page ?? null;
  const commentStoreRef = useRef(opts?.comments ?? null);
  commentStoreRef.current = opts?.comments ?? null;
  /**
   * The element the last message carried. The pick is cleared once it is
   * sent, and the turn that message starts is when `read_page`'s `picked` is
   * asked for: it means this one.
   */
  const lastPointedAtRef = useRef<PickedElement | null>(null);
  /** The picked element, taken for a message that waits in the queue. */
  const captureSendContext = useCallback(
    (): SendContext => ({
      pointedAt: takePointedAt(undefined, pageRef.current),
    }),
    [],
  );
  proposalBuildRef.current = proposalBuild;
  const codeClients = useMemo(
    () =>
      createCodeClients({
        api: "/api/val",
        seq: () => valSystemRef.current?.system.manifest.seq() ?? null,
      }),
    [],
  );
  // After a staging of this tab's the project is read again as soon as the
  // `seq` it moved is heard, not when the model next asks for a file.
  useEffect(
    () =>
      valSystem?.system.manifest.onSeq(() => codeClients.snapshot.seqMoved()),
    [valSystem, codeClients],
  );
  // Same answer the fields get, for the same reason: `empty_at_path` on a
  // locale-keyed record scaffolds one entry per language, and the languages are
  // in another module. See `ProjectLocalesProvider`.
  const projectLocales = useProjectLocales();
  /**
   * What this hook reads out of the store system.
   *
   * Gathered into one object rather than reached for at each of ~30 call sites,
   * because they are all the same handful of questions and the alternative is
   * `valSystem?.system.x.y()` with a null check thirty times. Nothing here holds
   * state — every method reads the stores when called, which is what the AI flow
   * needs: a tool call answers about the project as it is at that moment, not as
   * it was when the socket handler was created.
   */
  const { asSeen, asSeenAll, access } = useAccess();
  const valReads = useMemo(() => {
    const system = valSystem?.system ?? null;
    return {
      /**
       * As this person sees them: the assistant acts for the person at the
       * keyboard, so a field read-only for them is read-only for it.
       */
      getAllSchemasSnapshot(): Record<ModuleFilePath, SerializedSchema> {
        return system === null ? {} : asSeenAll(system.schemaStore.all());
      },
      getAllSourcesSnapshot(): Record<ModuleFilePath, Json> {
        return system?.sourceStore.allSources() ?? {};
      },
      /**
       * The paths a patch writes that are in a language this person may not
       * write (`localeWriteCheck`): for them, the assistant is a pair of hands
       * that keeps to the same languages.
       */
      pathsOutsideLocaleScope(
        moduleFilePath: ModuleFilePath,
        patch: readonly { op: string; path: string[]; from?: string[] }[],
      ): SourcePath[] {
        if (system === null) return [];
        const mayWrite = localeWriteCheck(
          access,
          projectLocales,
          system.schemaStore.all(),
          system.sourceStore.allSources(),
        );
        if (mayWrite === null) return [];
        const refused: SourcePath[] = [];
        for (const op of patch) {
          // A move takes from one place as well as writing another; a copy
          // only reads where it copies from.
          const written =
            op.op === "move" && op.from !== undefined
              ? [op.from, op.path]
              : [op.path];
          for (const patchPath of written) {
            const path = Internal.joinModuleFilePathAndModulePath(
              moduleFilePath,
              Internal.patchPathToModulePath(patchPath),
            );
            if (!mayWrite(path) && !refused.includes(path)) {
              refused.push(path);
            }
          }
        }
        return refused;
      },
      /**
       * The project's own settings for the assistant.
       *
       * Read when the prompt is built rather than held: an editor who changes
       * the tone of voice and sends a message expects the next message to use
       * it, not the next time the Studio is reloaded.
       */
      /** Whether the project offers the tour (`studio.tour`). */
      isTourOffered(): boolean {
        const moduleFilePath = settingsModuleFilePath(
          system?.schemaStore.all() ?? {},
        );
        return isTourOffered(
          readStudioSettings(
            moduleFilePath === null
              ? undefined
              : system?.sourceStore.moduleSource(moduleFilePath),
          ),
        );
      },
      getAssistantSettings(): AssistantSettings {
        const moduleFilePath = settingsModuleFilePath(
          system?.schemaStore.all() ?? {},
        );
        if (moduleFilePath === null) {
          return NO_ASSISTANT_SETTINGS;
        }
        return readAssistantSettings(
          system?.sourceStore.moduleSource(moduleFilePath),
        );
      },
      /**
       * `assistant.webSearch` as the project has it: on, off, or not decided.
       * See `webSearchSetting.ts`.
       */
      getWebSearchSetting(): WebSearchAsk {
        const moduleFilePath = settingsModuleFilePath(
          system?.schemaStore.all() ?? {},
        );
        if (
          moduleFilePath === null ||
          system?.schemaStore.get(moduleFilePath)?.readonly === true
        ) {
          return "cannot-save";
        }
        return readWebSearchSetting(
          system?.sourceStore.moduleSource(moduleFilePath),
        );
      },
      getSourceSnapshot(
        moduleFilePath: ModuleFilePath,
      ): { status: "success"; data: Json } | { status: "not-found" } {
        const source = system?.sourceStore.moduleSource(moduleFilePath);
        return source === undefined
          ? { status: "not-found" }
          : { status: "success", data: source };
      },
      /** Whether the store has this patch, saved or still local. */
      isStaged(patchId: string): boolean {
        return (
          system?.patchStore
            .allRecords()
            .some((record) => record.patchId === patchId) ?? false
        );
      },
      createPatchId(): PatchId {
        if (system === null) {
          throw new Error("Cannot mint a patch id: no store system is mounted");
        }
        return system.patchStore.mintPatchId();
      },
      getParentRef(): ParentRef | null {
        return system?.patchSync.currentParentRef() ?? null;
      },
      /**
       * Would the module still validate if this patch were applied?
       *
       * Speculative — the patch is applied to a COPY and nothing reaches the
       * store, so a proposal that would break the module is rejected before it
       * becomes an edit the user has to notice and discard.
       */
      validatePatchResult(
        moduleFilePath: ModuleFilePath,
        patch: Patch,
      ):
        | ValidationErrors
        | {
            status: "no-source" | "no-schema" | "not-allowed" | "patch-error";
            message: string;
          } {
        if (system === null) {
          return {
            status: "no-source",
            message: "No store system is mounted",
          };
        }
        const currentSource = system.sourceStore.moduleSource(moduleFilePath);
        if (currentSource === undefined) {
          return {
            status: "no-source",
            message: `Content at '${moduleFilePath}' is not yet initialized`,
          };
        }
        const schema = system.schemaStore.get(moduleFilePath);
        if (schema === undefined) {
          return {
            status: "no-schema",
            message: `Schema not found for '${moduleFilePath}'`,
          };
        }
        const refused = refusedEntryChanges(
          currentSource,
          asSeen(schema),
          patch,
        );
        if (refused.length > 0) {
          return {
            status: "not-allowed",
            message: refusedEntryChangesMessage(moduleFilePath, refused),
          };
        }
        // File ops carry bytes, not a value the JSON patch can apply.
        // Copied: applying an op puts its own value in the document, where the
        // ops after it would change it, and this patch is still to be made.
        const patchableOps = patch
          .filter((op) => op.op !== "file")
          .map((op) =>
            op.op === "add" || op.op === "replace"
              ? { ...op, value: deepClone(op.value) }
              : op,
          );
        const patchRes = applyPatch(
          JSON.parse(JSON.stringify(currentSource)) as JSONValue,
          ops,
          patchableOps,
        );
        if (result.isErr(patchRes)) {
          return { status: "patch-error", message: patchRes.error.message };
        }
        const validated = system.host.validateSpeculative(
          moduleFilePath,
          patchRes.value,
        );
        if (validated.status === "unknown-module") {
          return {
            status: "no-schema",
            message: `No schema instance for '${moduleFilePath}'`,
          };
        }
        return validated.errors;
      },
      /** References into external records, answered by their stores. */
      async settle(
        errors: Record<SourcePath, ValidationError[]>,
      ): Promise<Record<SourcePath, ValidationError[]>> {
        if (system === null) return errors;
        return (await system.validationStore.settle(errors)) || {};
      },
      getAllPatchesSnapshot(): Record<
        PatchId,
        {
          moduleFilePath: ModuleFilePath;
          createdAt: string;
          isPending: boolean;
          authorId: string | null;
        }
      > {
        if (system === null) return {};
        const patches: Record<
          PatchId,
          {
            moduleFilePath: ModuleFilePath;
            createdAt: string;
            isPending: boolean;
            authorId: string | null;
          }
        > = {};
        for (const record of system.patchStore.allRecords()) {
          patches[record.patchId] = {
            moduleFilePath: record.moduleFilePath,
            createdAt: record.createdAt ?? "",
            isPending: system.patchStore.isPending(record.patchId),
            authorId: record.authorId ?? null,
          };
        }
        return patches;
      },
    };
  }, [valSystem, asSeen, asSeenAll, access, projectLocales]);
  /**
   * The editing tour as the screen is now: which Studio this is, the heading
   * the preview shows, and whether the Sketchpad is open (`editingTour.ts`).
   */
  const editingTourNow = useCallback(
    (step: EditingTourStep | undefined) =>
      editingTourRun({
        place: tourPlaceOf(valModeRef.current, currentProposalRef.current),
        readSource: (moduleFilePath) => {
          const snapshot = valReads.getSourceSnapshot(moduleFilePath);
          return snapshot.status === "success" ? snapshot.data : undefined;
        },
        sketchpadOpen: sketchpadsStateRef.current?.getSnapshot().openId != null,
        step,
      }),
    [valReads],
  );
  /**
   * An AI write, through the store.
   *
   * These four call sites used to call `valReads.addPatchAwaitable` directly,
   * bypassing `useAddPatch` — which is why they were the one place the write flip
   * left behind. With the engine's `PUT` disabled they applied locally and were
   * never saved: an AI edit that appeared on screen and reached no server, with
   * the tool reporting success.
   *
   * Same shape as `useAddPatch`'s `writePatch`: the store mints the id and issues
   * the write, then the engine applies it locally so every un-ported component
   * sees it. The session id is passed per patch, because the server records it per
   * patch and `PatchSync` batches only patches that share one.
   *
   * The return shape keeps `patch-synced` so the four sites — which report the
   * patch id back over the websocket — do not each need rewriting.
   */
  const writeAIPatch = useCallback(
    async (
      moduleFilePath: ModuleFilePath,
      patch: Patch,
      sessionId: string | null,
      /**
       * Use THIS id rather than minting one.
       *
       * The image flows mint an id up front and hand it to
       * `aiSessionImagesToPatchFile`, which attaches the bytes to it server-side.
       * Without passing it here the store minted a DIFFERENT id, so the patch
       * that was created referenced a file attached to an id no patch ever had —
       * the image resolved to nothing.
       */
      withPatchId?: PatchId,
      /**
       * The bytes this patch's `file` ops name are already attached to
       * `withPatchId`, because the content service copied them there.
       *
       * True for the two image flows and nothing else. Their `file` ops carry
       * the session KEY where every other producer puts a base64 data URL, and
       * the store would otherwise upload that string as the file's contents —
       * over the image the service had just written, on the same path. The image
       * then 404'd in the Studio and a publish committed the key in place of the
       * PNG.
       */
      filesAlreadyUploaded?: boolean,
      /**
       * This write is `request_web_search` writing the person's answer. Every
       * other assistant write is refused if it moves `assistant.webSearch`:
       * see `changesWebSearchSetting`.
       */
      writesPersonsWebSearchAnswer?: boolean,
    ): Promise<
      | { status: "patch-synced"; patchId: PatchId; renderId: string }
      | { status: "patch-error"; message: string }
    > => {
      if (valSystem === null) {
        return {
          status: "patch-error",
          message: "Cannot write: no store system is mounted.",
        };
      }
      if (
        writesPersonsWebSearchAnswer !== true &&
        moduleFilePath ===
          settingsModuleFilePath(valSystem.system.schemaStore.all()) &&
        patchChangesWebSearchSetting(
          valSystem.system.sourceStore.moduleSource(moduleFilePath),
          patch,
        )
      ) {
        return {
          status: "patch-error",
          message: `Only the person can turn web search on or off. Call ${REQUEST_WEB_SEARCH_TOOL_NAME} if it is not decided yet; otherwise leave it.`,
        };
      }
      const res = await valSystem.system.patchStore.createPatch(
        moduleFilePath,
        patch,
        undefined,
        undefined,
        undefined,
        withPatchId,
        sessionId ?? undefined,
        // The store's own default, spelled out because the argument after it is
        // not. Only `ValOpsHttp` reads it, and only for an upload — which is
        // exactly what `filesAlreadyUploaded` suppresses — so an `s.file()`
        // session key being described as an image costs nothing here. It would
        // if these bytes were ever uploaded from the client.
        "image",
        filesAlreadyUploaded,
      );
      if (res.status !== "created") {
        return { status: "patch-error", message: res.message };
      }
      return {
        status: "patch-synced",
        patchId: res.record.patchId,
        // The page shows it once it shows what its save makes: see
        // `proposals/renders.ts`, and `read_page`'s `at`.
        renderId: mintRender({
          inputs: null,
          seq: savedSeqOf(valSystem.system, res.record.patchId),
        }),
      };
    },
    [valSystem],
  );
  const aiSearch = useAISearch();
  const aiValidation = useAIValidation();
  const { navigate, currentSourcePath } = useNavigation();
  const currentProfile = useCurrentProfile();
  const profiles = useProfilesByAuthorId();
  /** Names for the code tools' refusals: "Kari turned code mode off". */
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  /*
   * The code tools, and asking for code mode, only where code is changed in
   * proposals: a hosted Studio. Local development changes code in an editor.
   */
  const hostedRef = useRef(valMode === "http");
  hostedRef.current = valMode === "http";
  /**
   * The project's own instructions (`AGENTS.md`, `CLAUDE.md`) and the map
   * of its files, for the prompt in code mode: read as `read_file` reads
   * the proposal's files, so a message is never held for them. Read when
   * code mode comes on, and again after each message, so a change to the
   * files reaches the next one. The same files give the same text, so a
   * turn that moved nothing leaves the prompt as it was.
   */
  const projectContexts = useMemo(
    () =>
      createProjectContextHolder(
        (proposal) =>
          readProjectContext({
            proposal: { name: proposal },
            client: codeClients.proposals,
            siteSource: codeClients.siteSource,
            snapshot: codeClients.snapshot,
          }),
        (error) => {
          // Without them the assistant works as it would in a project that
          // has none, finding its way with list_files and read_file.
          Internal.log.debug(
            "Could not read the project's instructions and map for the assistant:",
            error,
          );
        },
      ),
    [codeClients],
  );
  const refreshProjectContext = useCallback(
    (proposal: string) => projectContexts.refresh(proposal),
    [projectContexts],
  );
  const codeModeNowHere = useCodeModeState().proposal;
  const inCodeModeNow = isInCodeMode(
    valMode === "http",
    currentProposal?.name ?? null,
    codeModeNowHere,
  );
  const inCodeModeRef = useRef(inCodeModeNow);
  inCodeModeRef.current = inCodeModeNow;
  /** The project as last read for this proposal, in code mode; else `null`. */
  const projectContextNow = useCallback((): ProjectContext | null => {
    const proposal = currentProposalRef.current?.name;
    return inCodeModeRef.current && proposal !== undefined
      ? projectContexts.current(proposal)
      : null;
  }, [projectContexts]);
  /** Which directories' instructions this turn has had: `directoryInstructions.ts`. */
  const directoryInstructionsGiven = useMemo(
    () => createDirectoryInstructionsGiven(),
    [],
  );
  /**
   * Where a picked element is in the code: the model reads those files
   * instead of searching for them (`pickedElementSources`). In code mode,
   * also the components around it and its stylesheets, with their text
   * (`pickedElementFiles`): a change to how it looks needs them, and
   * finding them one by one is most of a first change's replies.
   */
  const pickedSourcesOf = useCallback(
    (pointedAt: PickedElement | null): PickedSources => {
      const context = projectContextNow();
      if (pointedAt === null || context === null) return {};
      const inCodeMode = isInCodeMode(
        hostedRef.current,
        currentProposalRef.current?.name ?? null,
        codeModeState().proposal,
      );
      return pickedElementContext(
        pointedAt,
        context.project,
        context.map,
        inCodeMode ? { given: directoryInstructionsGiven } : null,
      );
    },
    [projectContextNow, directoryInstructionsGiven],
  );
  /**
   * The project's instructions for directories of these paths that this turn
   * has not had: they go with a code tool's answer (`directoryInstructions`).
   */
  const directoryInstructionsOf = useCallback(
    (paths: string[]) => {
      const context = projectContextNow();
      return context === null
        ? []
        : directoryInstructionsGiven.take(paths, context.project);
    },
    [projectContextNow, directoryInstructionsGiven],
  );
  /** How long each code mode turn takes, and in which tools: `turnTiming.ts`. */
  const turnTimer = useMemo(() => createTurnTimer(), []);
  useEffect(() => {
    if (inCodeModeNow && currentProposal !== null) {
      refreshProjectContext(currentProposal.name);
    }
  }, [inCodeModeNow, currentProposal?.name, refreshProjectContext]);
  const getDirectFileUploadSettings = useGetDirectFileUploadSettings();
  // Read by the image tools when they run, through a ref so a bucket being
  // picked does not re-subscribe the tool handler.
  const remoteUpload = useRemoteUploadSettings();
  const remoteUploadRef = useRef(remoteUpload);
  useEffect(() => {
    remoteUploadRef.current = remoteUpload;
  });
  const assistant = useAssistantAvailability();
  /**
   * Can the assistant be USED, as opposed to offered?
   *
   * `"unconfigured"` is not usable: the panel asks to turn it on first, and
   * nothing is sent to a model until someone accepts. See
   * `useAssistantAvailability`.
   */
  const isChatEnabled = assistant === "on";
  // The editor's pick where they have made one, and the best available model
  // until they do. `useAvailableAIModel` is the floor: it still answers when
  // the content server reports providers but no models, which is what an older
  // server does.
  const { selected: selectedModel, models: availableModels } =
    useAIModelSelection();
  const defaultModel = useAvailableAIModel();
  const pickedModel = selectedModel ?? defaultModel;
  const [isStreaming, setIsStreaming] = useState(false);
  // The one bit of the turn the preview needs: while the assistant works,
  // more writes may follow the last one (`useCodeModeQuickPreview`).
  useEffect(() => {
    setAssistantWorking(isStreaming);
    return () => setAssistantWorking(false);
  }, [isStreaming]);
  /*
   * A chat opened on a conversation (`?session=`, as the `</>` menu takes
   * one to a proposal) is loading it from the first render: the load waits
   * for the assistant to connect, and until then an empty chat with its
   * suggestions said the conversation was gone, then filled in.
   */
  const [isLoadingSession, setIsLoadingSession] = useState(
    () => opts?.initialSessionId != null,
  );
  const [sessions, setSessions] = useState<AISession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  /**
   * The model the open chat is held to, once it has started.
   *
   * A chat keeps the model it began with: changing it halfway through hands the
   * rest of the conversation to a model that did not write the first half, and
   * the picker is shared by every surface (the panel, the
   * on-page window), so a pick made for a new chat in one of them would
   * otherwise move a chat already running in another. Kept here because the
   * content server does not say which model a chat used: a chat loaded from the
   * list is held to the model it continues on.
   *
   * A ref beside the state because `sendMessage` locks on the first send and
   * must read the lock in the same call, before a render has happened.
   */
  const [sessionModel, setSessionModel] = useState<AIModel | null>(null);
  const sessionModelRef = useRef<AIModel | null>(null);
  const lockModel = useCallback((model: AIModel | null) => {
    sessionModelRef.current = model;
    setSessionModel(model);
  }, []);
  const chatModel = sessionModel ?? pickedModel;
  /**
   * The page check (`usePageCheckSession`): a hidden session that reads the
   * preview after a code change, beside the chat rather than in it, on the
   * smallest model the project reaches. Only in code mode.
   */
  const pageCheck = usePageCheckSession({
    sendWsMessage,
    subscribeToWsMessages,
    proposalName: () => currentProposalRef.current?.name ?? null,
    page: () => (inCodeModeRef.current ? pageRef.current : null),
    chatSessionId: () => sessionIdRef.current,
    model: pickPageCheckModel(availableModels, chatModel),
    proposals: codeClients.proposals,
    siteSource: codeClients.siteSource,
  });
  const pageCheckRef = useRef(pageCheck);
  pageCheckRef.current = pageCheck;
  /**
   * What a check found while the assistant is idle goes to it in a turn of
   * its own, within a budget only the person refills (`checksFollowUp.ts`).
   */
  const followUp = useMemo(
    () =>
      createChecksFollowUp({
        proposalName: () =>
          inCodeModeRef.current
            ? (currentProposalRef.current?.name ?? null)
            : null,
        idle: () => inFlightPromptIdRef.current === null,
        stagedInputs: (name) => stagedInputsOf(codeClients.proposals, name),
        send: (text) => chatRef.current?.sendChecksMessage(text) ?? false,
      }),
    [codeClients, chatRef],
  );
  const followUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** After a check or a turn: once things have settled, not on each change. */
  const considerFollowUp = useCallback(() => {
    if (followUpTimerRef.current !== null) {
      clearTimeout(followUpTimerRef.current);
    }
    followUpTimerRef.current = setTimeout(() => {
      followUpTimerRef.current = null;
      void followUp.consider();
    }, FOLLOW_UP_SETTLE_MS);
  }, [followUp]);
  const considerFollowUpRef = useRef(considerFollowUp);
  considerFollowUpRef.current = considerFollowUp;
  const haltFollowUpRef = useRef(() => followUp.halt());
  haltFollowUpRef.current = () => followUp.halt();
  useEffect(() => {
    const unsubscribe = [
      subscribeProposalTypecheck(considerFollowUp),
      subscribeBackgroundLint(considerFollowUp),
      subscribePageCheck(considerFollowUp),
    ];
    return () => {
      for (const stop of unsubscribe) stop();
      if (followUpTimerRef.current !== null) {
        clearTimeout(followUpTimerRef.current);
      }
    };
  }, [considerFollowUp]);
  // A chat that exists is held, however it came to exist: a first message, an
  // image attached before one, or a chat loaded from the list or the URL —
  // which may happen before the models are known, hence the wait for one.
  useEffect(() => {
    if (currentSessionId === null) {
      if (sessionModelRef.current !== null) lockModel(null);
      return;
    }
    if (sessionModelRef.current === null && pickedModel !== null) {
      lockModel(pickedModel);
    }
  }, [currentSessionId, pickedModel, lockModel]);
  // Keep callbacks in a ref so we don't have to thread them through every useCallback dep array.
  const onSessionBornRef = useRef(opts?.onSessionBorn);
  const onSessionClearedRef = useRef(opts?.onSessionCleared);
  useEffect(() => {
    onSessionBornRef.current = opts?.onSessionBorn;
    onSessionClearedRef.current = opts?.onSessionCleared;
  });
  /**
   * The chat the URL was last told about (`onSessionBorn`). An id minted
   * for a first message is not one until the server has something under
   * it: a send or an upload that worked.
   */
  const reportedSessionRef = useRef<string | null>(
    opts?.initialSessionId ?? null,
  );
  /**
   * A minted id has something under it now: the URL learns it, and the
   * drafts written for the chat before it had one move to it -- with it,
   * never before, so a failed first send leaves them where the URL says.
   */
  const bornNow = useCallback((sid: string) => {
    if (reportedSessionRef.current === sid) return;
    reportedSessionRef.current = sid;
    commentStoreRef.current?.adopt(sid);
    onSessionBornRef.current?.(sid);
  }, []);
  // Track active streaming ID — startAssistantMessage always appends a new
  // message (NOT idempotent), so we must only call it once per message ID.
  const activeIdRef = useRef<string | null>(null);
  // The prompt currently running on the server, so it can be cancelled. Set on
  // a successful send and cleared by whichever of response/error/cancelled
  // settles it.
  const inFlightPromptIdRef = useRef<string | null>(null);
  /**
   * The prompt that was running when the connection was last lost: only of
   * that one does "nothing runs" mean its end went by unseen. A prompt sent
   * since may not have reached the server's books yet.
   */
  const strandedPromptRef = useRef<string | null>(null);
  const askedTurnsRef = useRef(createAskedTurns());
  /**
   * Whether that prompt is running, as state: from the send, not from its
   * first event, as `isStreaming` is. What says a chat must not be moved
   * under its turn (`useThreadInChat`). Set with the ref, always.
   */
  const [promptInFlight, setPromptInFlight] = useState(false);
  const setInFlightPrompt = useCallback((id: string | null) => {
    inFlightPromptIdRef.current = id;
    setPromptInFlight(id !== null);
  }, []);

  /*
   * A proposal's chats are everyone's on the project (valbuild/home
   * `docs/technical/proposals.md`, "Chats in a proposal").
   */
  const sharedProposalName = studioProposal?.name ?? null;
  const sharedProposalNameRef = useRef(sharedProposalName);
  sharedProposalNameRef.current = sharedProposalName;
  const viewerId = useCurrentAuthorId();
  const viewerIdRef = useRef(viewerId);
  viewerIdRef.current = viewerId;
  /** The open chat as the server last had it: who asked what. */
  const [serverMessages, setServerMessages] = useState<ServerMessage[]>([]);
  const serverMessagesRef = useRef<ServerMessage[]>([]);
  /** Who asked the question running in the open chat, when it is not you. */
  const [turnBy, setTurnBy] = useState<ProposalParticipant | null>(null);
  /** When the unanswered question was first seen: see `STALE_TURN_MS`. */
  const pendingSinceRef = useRef<{ key: string; since: number } | null>(null);
  const participantOf = useCallback(
    (id: string): ProposalParticipant => {
      const profile =
        profiles[id] ?? (id === viewerId ? currentProfile : undefined);
      return {
        id,
        name: profile?.fullName || "Someone on the project",
        ...(profile?.avatar?.url ? { avatarUrl: profile.avatar.url } : {}),
      };
    },
    [profiles, viewerId, currentProfile],
  );
  const participantOfRef = useRef(participantOf);
  participantOfRef.current = participantOf;
  /**
   * The open chat, once the content server has said it relays it here
   * (`ai_watching`). From then on others' turns stream in as they are written
   * and whose turn runs is what the server says, not a guess.
   */
  const [watchedSessionId, setWatchedSessionId] = useState<string | null>(null);
  const watchedSessionIdRef = useRef<string | null>(null);
  /** The watched turn whose answer is on screen as it streams. */
  const watchedActiveIdRef = useRef<string | null>(null);
  /** Watched turns whose question was seen asked, rather than joined midway. */
  const watchedStartedRef = useRef<Set<string>>(new Set());
  /** Who asked each watched turn: see `WatchedChat.askers`. */
  const watchedAskersRef = useRef<Map<string, ProposalParticipant>>(new Map());
  /** Remember the open chat as the server has it, and whose turn is running. */
  const takeServerMessages = useCallback(
    (sessionId: string, messages: ServerMessage[]) => {
      serverMessagesRef.current = messages;
      setServerMessages(messages);
      // Watched, the server says whose turn runs; the messages can only guess.
      if (watchedSessionIdRef.current === sessionId) return;
      const asker = runningAsker(messages, viewerIdRef.current);
      if (asker === null) {
        pendingSinceRef.current = null;
        setTurnBy(null);
        return;
      }
      const key = `${sessionId}:${messages.length}`;
      if (pendingSinceRef.current?.key !== key) {
        pendingSinceRef.current = { key, since: Date.now() };
      }
      const running =
        Date.now() - pendingSinceRef.current.since < STALE_TURN_MS;
      setTurnBy((prev) =>
        !running
          ? null
          : prev?.id === asker
            ? prev
            : participantOfRef.current(asker),
      );
    },
    [],
  );
  /**
   * The prompts this chat started.
   *
   * Every session shares one socket, and the publish flow now runs its own
   * hidden prompt over it. Without this the chat treated that prompt's stream
   * as a turn of its own: the commit message appeared as an assistant bubble in
   * whatever conversation was open, and cancelling it appended a "Stopped."
   * bubble to a chat that had asked for nothing.
   */
  const ownedPromptIdsRef = useRef<Set<string>>(new Set());
  /**
   * The turn this Studio took over after a reload (`ai_watching`'s
   * `runningPromptId`), and the events of it that came before its snapshot
   * was drawn: held, then played in order, so the step in flight is drawn
   * once and the calls sent again land on it. `held` is null once drawn.
   */
  /** Each tool call's name, by id: to know a write's answer from a read's. */
  const callNamesRef = useRef<Map<string, string>>(new Map());
  const resumeRef = useRef<{
    promptId: string;
    sessionId: string;
    held: AIServerMessage[] | null;
    /** The setup's log of it, once its snapshot came. */
    log: SetupTakeover | null;
  } | null>(null);
  // Pending ask_user_question tool calls, as toolCallId -> the id of the
  // assistant message that opened the card. Needed to reject them on session
  // change, and to fail that specific turn if the result cannot be delivered.
  const pendingQuestionsRef = useRef<Map<string, string>>(new Map());
  // The tools each prompt this tab sent offered: see `createOfferedTools`.
  const offeredToolsRef = useRef(createOfferedTools());
  // The `request_code_mode` cards shown, by tool call: what each asked.
  const codeModeRequestsRef = useRef<Map<string, CodeModeRequest>>(new Map());
  /**
   * The shell's guided tour, which `show_guide` runs. Null outside a shell,
   * where the tool is not offered at all.
   */
  const shellTour = useShellTour();
  const shellTourRef = useRef(shellTour);
  shellTourRef.current = shellTour;
  // The `show_guide` cards open, by tool call. See `GuideCall`.
  const guidesRef = useRef<Map<string, GuideCall>>(new Map());
  /**
   * The offer cards open (`start_tour` with an offer, `offer_sketchpad`), by
   * tool call: their buttons come through `guideActions`.
   */
  const offersRef = useRef(createOpenOffers());
  /**
   * The turn is over with these still waiting on the person: close them, so
   * nothing left on screen starts a tour or answers a call nobody is waiting
   * on. Called BEFORE the turn is settled: `AIChat` moves a settled message
   * among the finished ones from inside a state update, so a change to one of
   * its calls made right after finds it in neither place, and is lost.
   */
  const retireOffers = useCallback(
    (messageId: string) => {
      for (const toolCallId of offersRef.current.retire(messageId)) {
        pendingQuestionsRef.current.delete(toolCallId);
        chatRef.current?.setOffer(messageId, toolCallId, null);
      }
    },
    [chatRef],
  );
  // Prompts whose turn has searched the web: see `webSearchGate.ts`.
  const webSearchedPromptsRef = useRef<Set<string>>(new Set());
  // Tool calls held for the person, by tool call, and which gate holds each:
  // after a web search (`webSearchGate.ts`), or a form `interact_page` would
  // submit (`pageSubmitGate.ts`). And the ones they allowed, which run again
  // without asking -- an allowed `interact_page` may submit.
  const gatedCallsRef = useRef<
    Map<
      string,
      | { call: AIToolCallMessage; gate: "web-search" }
      // What the page held, which the answer sends or refuses.
      | { call: AIToolCallMessage; gate: "page-submit"; approval: PageApproval }
    >
  >(new Map());
  const allowedCallsRef = useRef<Set<string>>(new Set());
  // `interact_page` calls the person answered, to run again as exactly that
  // answer: send (or refuse) what the page held (`pageSubmitGate.ts`).
  const pageReleasesRef = useRef<
    Map<string, { approval: PageApproval; allow: boolean }>
  >(new Map());
  // Bumped when a turn is stopped or the session changes: an `interact_page`
  // still running from before neither asks nor answers (`isCurrent`).
  const turnStopsRef = useRef(0);
  /**
   * Drop every `interact_page` waiting on the person, and tell its page to
   * refuse what it held: the turn that asked is gone.
   */
  const refuseHeldPageRequests = useCallback(() => {
    turnStopsRef.current += 1;
    pageReleasesRef.current.clear();
    for (const [toolCallId, held] of Array.from(gatedCallsRef.current)) {
      if (held.gate !== "page-submit") continue;
      gatedCallsRef.current.delete(toolCallId);
      // Its card closes with the turn: an Allow left on screen would do
      // nothing, which reads as having allowed something.
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      if (messageId !== undefined) {
        chatRef.current?.errorToolCall(messageId, toolCallId);
      }
      pendingQuestionsRef.current.delete(toolCallId);
      refusePageApproval(
        pageRef.current?.interactPage() ?? null,
        held.approval,
      );
    }
  }, [chatRef]);
  // `request_web_search` cards waiting on the person, by tool call: the id of
  // the assistant message that opened each.
  const webSearchRequestsRef = useRef<Map<string, string>>(new Map());
  // The message handler, so an allowed call can be run by the same code that
  // runs every other.
  const handleServerMessageRef = useRef<
    ((message: AIServerMessage) => void) | null
  >(null);

  /**
   * The messages this chat steered into its running turn, by `steerId`. A
   * status for one is the chat's whatever the turn has done since: `too_late`
   * comes after the turn's answer, when the prompt is no longer owned.
   */
  const ownSteerIdsRef = useRef<Set<string>>(new Set());
  /** Those not settled yet, to send again after a reconnect. */
  const steerLedgerRef = useRef(createSteerLedger());

  useEffect(() => {
    /**
     * Every answer to a tool call goes through here, so what the background
     * checks found (`toolNotices.ts`) goes with it, whichever tool it is: the
     * assistant hears without having stopped to ask. A tool's answer is never
     * lost to a notice that could not be read.
     */
    const sendToolResult = (toolResult: AIToolResultMessage): void => {
      // The failed call's own words, for its row: shown quietly under it.
      const error = toolResult.isError
        ? toolErrorText(toolResult.result)
        : undefined;
      if (error !== undefined) {
        chatRef.current?.noteToolError(toolResult.toolCallId, error);
      }
      noteSetupEvent(
        {
          type: "call-ended",
          id: toolResult.toolCallId,
          ok: toolResult.isError !== true,
        },
        sessionIdRef.current,
      );
      // A write's answer is kept, so a reload before it reaches the content
      // service sends it again rather than run the write again.
      rememberAnswer(
        tabStorage(),
        callNamesRef.current.get(toolResult.toolCallId) ?? "",
        toolResult.toolCallId,
        { result: toolResult.result, isError: toolResult.isError === true },
      );
      const name = currentProposalRef.current?.name ?? null;
      if (name === null) {
        turnTimer.toolAnswered(toolResult.toolCallId);
        sendWsMessage(toolResult);
        return;
      }
      void takeToolNotices(name, () => {
        // What is staged, as the chat's snapshot of the proposal holds it
        // (a code tool's own staging just wrote it): asked for only when
        // nothing is held.
        const held = codeClients.snapshot.staged(name);
        return held !== undefined
          ? Promise.resolve(held.inputs)
          : stagedInputsOf(codeClients.proposals, name);
      })
        .catch((error: unknown) => {
          Internal.log.error("Could not read the background checks:", error);
          return {};
        })
        .then((notices) => {
          turnTimer.toolAnswered(toolResult.toolCallId);
          sendWsMessage({
            ...toolResult,
            result: withToolNotices(toolResult.result, notices),
          });
        });
    };
    /**
     * A code-mode tool's answer (`tools/toolOutcome.ts`), sent, and its row
     * in the chat ended by how it went: the one place that happens, so a
     * failed call shows as failed whichever tool it was.
     */
    /**
     * A write sent again after a reload (`redelivered`) whose patch the store
     * has already: answered as done, and not applied a second time. True when
     * it was answered so.
     */
    const answeredAsStaged = (call: {
      id: string;
      toolCallId: string;
      redelivered?: boolean;
    }): boolean => {
      const decision = redeliveredWrite(tabStorage(), {
        toolCallId: call.toolCallId,
        redelivered: call.redelivered === true,
        isStaged: (patchId) => valReads.isStaged(patchId),
      });
      if (decision.status === "run") return false;
      sendToolResult({
        type: "ai_tool_result",
        toolCallId: call.toolCallId,
        result: {
          success: true,
          patchId: decision.patchId,
          message:
            "Applied before the page was reloaded: the patch is staged, and was not applied again.",
        },
      });
      chatRef.current?.completeToolCall(call.id, call.toolCallId);
      return true;
    };
    const answerToolCall = (
      messageId: string,
      toolCallId: string,
      answer: { result: unknown; isError: boolean; images?: string[] },
    ): void => {
      sendToolResult({
        type: "ai_tool_result",
        toolCallId,
        result: answer.result,
        ...(answer.isError ? { isError: true } : {}),
        ...(answer.images !== undefined ? { images: answer.images } : {}),
      });
      if (answer.isError) {
        chatRef.current?.errorToolCall(messageId, toolCallId);
      } else {
        chatRef.current?.completeToolCall(messageId, toolCallId);
      }
    };
    /** A chat's name, as the chat list shows it. */
    const renameSession = (sessionId: string, name: string): void => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, name } : s)),
      );
    };
    const handler = (message: AIServerMessage) => {
      const resuming = resumeRef.current;
      if (
        resuming !== null &&
        resuming.held !== null &&
        message.type !== "ai_turn_snapshot" &&
        "id" in message &&
        message.id === resuming.promptId
      ) {
        resuming.held.push(message);
        return;
      }
      if (message.type === "ai_turn_snapshot") {
        if (
          resuming === null ||
          resuming.promptId !== message.id ||
          message.sessionId !== sessionIdRef.current
        ) {
          return;
        }
        const snapshot: TurnSnapshot = {
          id: message.id,
          turnId: message.turnId,
          afterSeq: message.afterSeq,
          entries: snapshotEntries(message.entries),
          streaming: message.streaming,
        };
        const sessionId = message.sessionId;
        // The log as it is now: what it has of the turn up to `afterSeq` was
        // written after the chat was first read, perhaps.
        // One that comes when the turn's events went on already is drawn
        // still, as after a reconnect; the log keeps what it has.
        const takeover = setupTakeover(
          sessionId,
          snapshot,
          resuming.held !== null,
        );
        resuming.log = takeover;
        readChat(sessionId, snapshot, takeover)
          .then((res) => {
            if (sessionIdRef.current !== sessionId) return;
            chatRef.current?.loadMessages(res.shown, message.id);
            takeServerMessages(sessionId, res.messages);
          })
          .catch((err: unknown) => {
            Internal.log.debug("Could not draw the resumed turn:", err);
          })
          .finally(() => {
            // The messages can fail before the transcript is read.
            takeover.goOn();
            playHeld(resuming);
            takeover.played();
          });
        return;
      }
      if (message.type === "ai_steer_status") {
        const route = routeSteerStatus(
          message,
          ownSteerIdsRef.current,
          watchedSessionIdRef.current !== null &&
            watchedSessionIdRef.current === sessionIdRef.current,
        );
        if (route.to === "chat") {
          steerLedgerRef.current.status(message.steerId, route.status);
          chatRef.current?.steerStatus(
            message.steerId,
            route.status,
            message.reason,
          );
        } else if (route.to === "watched") {
          applyWatchedEvent(message, {
            chat: chatRef.current,
            activeId: watchedActiveIdRef,
            started: watchedStartedRef.current,
            askers: watchedAskersRef.current,
            participantOf: participantOfRef.current,
            setTurnBy,
            // Not the end of a turn: nothing to read again yet.
            turnEnded: () => {},
            sessionNamed: renameSession,
          });
        }
        return;
      }
      if (message.type === "ai_watching") {
        if (message.sessionId !== sessionIdRef.current) return;
        const resumed = message.runningPromptId;
        if (resumed !== undefined && !ownedPromptIdsRef.current.has(resumed)) {
          // This Studio's own turn, left running by the tab before a reload:
          // it is ours now. Its snapshot comes next; until it is drawn, the
          // turn's events wait (`resumeRef`).
          ownedPromptIdsRef.current.add(resumed);
          setInFlightPrompt(resumed);
          activeIdRef.current = resumed;
          setIsStreaming(true);
          const taken: NonNullable<typeof resumeRef.current> = {
            promptId: resumed,
            sessionId: message.sessionId,
            held: [],
            log: null,
          };
          resumeRef.current = taken;
          // A content service that sends no snapshot (before #450): the
          // turn's events go on anyway, as a message of their own.
          setTimeout(() => {
            if (taken.held === null) return;
            if (activeIdRef.current === resumed) activeIdRef.current = null;
            taken.log?.goOn();
            playHeld(taken);
            taken.log?.played();
          }, SNAPSHOT_WAIT_MS);
        }
        // The setup's turn may have moved on while this tab did not watch:
        // from another tab, or between its reading the chat and now.
        reportWatched({
          sessionId: message.sessionId,
          running:
            message.runningAuthorId !== null ||
            message.runningPromptId !== undefined,
        });
        const stranded = strandedPromptRef.current;
        if (
          stranded !== null &&
          stranded === inFlightPromptIdRef.current &&
          message.runningAuthorId === null &&
          message.runningPromptId === undefined
        ) {
          recoverMissedEnd(message.sessionId, stranded);
        } else if (setupBuildingNow() && !setupTabState().awaitingFirstTurn) {
          readChat(message.sessionId).catch((err: unknown) => {
            Internal.log.debug("Could not read the setup's chat:", err);
          });
        }
        // A plain watch of a chat that is not a proposal's: nothing relays.
        if (sharedProposalNameRef.current === null) return;
        watchedSessionIdRef.current = message.sessionId;
        setWatchedSessionId(message.sessionId);
        // The viewer's own turn is nobody else's, as with `runningAsker`.
        const by = message.runningAuthorId;
        setTurnBy(
          by === null || by === viewerIdRef.current
            ? null
            : participantOfRef.current(by),
        );
        return;
      }
      if (message.type === "ai_watched") {
        if (message.sessionId !== sessionIdRef.current) return;
        const sessionId = message.sessionId;
        // The first version, built from another tab: this one tells of it too.
        noteSetupMessage(message.event, sessionId);
        noteWatchedTurn(message.event, sessionId);
        // Still this tab's lost connection's, for the server, so its end
        // comes as another's.
        const stranded = strandedPromptRef.current;
        if (
          message.event.type === "ai_turn_ended" &&
          message.event.id === stranded &&
          stranded === inFlightPromptIdRef.current
        ) {
          recoverMissedEnd(sessionId, stranded);
        }
        applyWatchedEvent(message.event, {
          chat: chatRef.current,
          activeId: watchedActiveIdRef,
          started: watchedStartedRef.current,
          askers: watchedAskersRef.current,
          participantOf: participantOfRef.current,
          setTurnBy,
          sessionNamed: renameSession,
          turnEnded: (joinedMidway) => {
            readChat(sessionId)
              .then((res) => {
                if (sessionIdRef.current !== sessionId) return;
                if (joinedMidway) {
                  chatRef.current?.loadMessages(res.shown);
                }
                takeServerMessages(sessionId, res.messages);
              })
              .catch((err) => {
                // Only who is in the chat is stale, until the next turn ends.
                Internal.log.debug(
                  "Could not read the shared chat again:",
                  err,
                );
              });
          },
        });
        return;
      }
      if (message.type === "ai_session_named") {
        // The server ran `set_session_name` for this Studio (`serverTools`).
        renameSession(message.sessionId, message.name);
        return;
      }
      // Not ours: another part of the Studio is driving its own prompt on this
      // socket. `ai_session_unhidden` carries a request id rather than a prompt
      // id and is nobody's turn, so it is filtered the same way.
      if ("id" in message && !ownedPromptIdsRef.current.has(message.id)) {
        return;
      }
      noteSetupMessage(message, sessionIdRef.current);
      if (message.type === "ai_tool_activity") {
        // A tool of this turn the server ran itself, as this Studio let it
        // (`SERVER_TOOLS`): a row to draw, never a call to answer.
        if (message.status === "pending") {
          turnTimer.toolCalled(message.id, message.toolCallId, message.name);
          if (chatRef.current) {
            if (activeIdRef.current !== message.id) {
              activeIdRef.current = message.id;
              chatRef.current.startAssistantMessage(message.id);
              setIsStreaming(true);
            }
            chatRef.current.addToolCall(
              message.id,
              message.toolCallId,
              message.name,
            );
          }
        } else {
          turnTimer.toolAnswered(message.toolCallId);
          if (message.status === "complete") {
            chatRef.current?.completeToolCall(message.id, message.toolCallId);
          } else {
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          }
        }
        return;
      }
      if (message.type === "ai_tool_call") {
        turnTimer.toolCalled(message.id, message.toolCallId, message.name);
      } else if (
        message.type === "ai_response" ||
        message.type === "ai_error" ||
        message.type === "ai_cancelled"
      ) {
        const timing = turnTimer.end(message.id);
        if (timing !== null) Internal.log.info(describeTurnTiming(timing));
        // One refused before it began is in no log.
        if (message.type !== "ai_error" || activeIdRef.current === message.id) {
          askedTurnsRef.current.answered(message.id);
        }
        // The first version's turn, if it is this one (`setupMode.ts`):
        // sent here, or taken over after a reload (`ai_watching`).
        if (ownedPromptIdsRef.current.has(message.id)) {
          noteTurnEnded(
            message.type === "ai_response"
              ? { status: "ok" }
              : {
                  status: "failed",
                  reason:
                    message.type === "ai_error"
                      ? message.message
                      : BUILD_STOPPED,
                },
            sessionIdRef.current,
          );
        }
        // A change not checked yet is checked now, beside what comes next.
        if (message.type === "ai_response") {
          pageCheckRef.current.turnEnded();
          considerFollowUpRef.current();
        } else {
          // Stopped, or failed: the person decides what happens next.
          haltFollowUpRef.current();
        }
      }
      if (message.type === "ai_streaming") {
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        chatRef.current.appendAssistantChunk(message.id, message.chunk);
      } else if (message.type === "ai_response") {
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          chatRef.current.startAssistantMessage(message.id);
          chatRef.current.appendAssistantChunk(message.id, message.response);
        }
        chatRef.current.completeAssistantMessage(message.id, {
          outputTokens: message.metadata?.outputTokens,
        });
        activeIdRef.current = null;
        if (inFlightPromptIdRef.current === message.id) {
          setInFlightPrompt(null);
        }
        ownedPromptIdsRef.current.delete(message.id);
        setIsStreaming(false);
      } else if (message.type === "ai_thinking") {
        // What the model is thinking, summarised: shown while it has said
        // nothing yet, so it opens the message as a first chunk does.
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        chatRef.current.appendThinking(message.id, message.chunk);
      } else if (message.type === "ai_tool_call_progress") {
        // A call the model is still writing: a row for it now, rather than
        // nothing until the whole file is written. Nothing runs from this;
        // `ai_tool_call` is the call.
        if (!chatRef.current) return;
        if (message.status === "dropped") {
          chatRef.current.dropToolCallWriting(message.id, message.toolCallId);
          return;
        }
        if (message.status !== "writing") return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        chatRef.current.noteToolCallWriting(
          message.id,
          message.toolCallId,
          message.name,
          toolCallDetail(message),
        );
      } else if (message.type === "ai_usage") {
        // A model thinking before it says anything still produces tokens, and
        // a count is the only sign of it, so a report opens the message the
        // way a first chunk or tool call does.
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        chatRef.current.reportOutputTokens(
          message.id,
          message.outputTokens,
          !message.estimated,
        );
      } else if (message.type === "ai_web_search") {
        // The rest of this turn is tainted: see `webSearchGate.ts`.
        webSearchedPromptsRef.current.add(message.id);
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        // The provider ran it, so it has no tool call id of its own and is
        // already done: a row that says so, so the person can see it happened.
        const rowId = `web_search:${randomUUID()}`;
        chatRef.current.addToolCall(message.id, rowId, "web_search");
        chatRef.current.completeToolCall(message.id, rowId);
      } else if (
        message.type === "ai_tool_call" &&
        message.name === REQUEST_WEB_SEARCH_TOOL_NAME
      ) {
        // Someone may have decided since the prompt was sent: answer from what
        // the project says now, and ask only if it is still undecided.
        const setting = valReads.getWebSearchSetting();
        if (setting !== null || !chatRef.current) {
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result:
              setting === true
                ? {
                    success: true,
                    note: "Web search is already on for this project. It works from the person's next message.",
                  }
                : {
                    success: false,
                    error:
                      setting === false
                        ? "Web search is off for this project, by the person's choice. Answer without it, and do not ask."
                        : setting === "cannot-save"
                          ? "Web search cannot be turned on here: this project's settings cannot be changed from the Studio. Answer without it."
                          : "The chat is not available to ask. Answer without web search.",
                  },
            ...(setting === true ? {} : { isError: true }),
          });
          return;
        }
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        const reason = z
          .object({ reason: z.string() })
          .safeParse(message.arguments);
        // Val's question on the tool's row, answered through
        // `answerToolQuestions`, which writes the setting.
        chatRef.current.addToolCall(
          message.id,
          message.toolCallId,
          message.name,
          webSearchRequestQuestions(
            reason.success ? reason.data.reason.trim() || null : null,
          ),
        );
        webSearchRequestsRef.current.set(message.toolCallId, message.id);
        pendingQuestionsRef.current.set(message.toolCallId, message.id);
      } else if (
        message.type === "ai_tool_call" &&
        offeredToolsRef.current.refusal(message.id, message.name) !== null
      ) {
        // A tool this turn did not offer: refused, naming the ones it did,
        // before anything runs. See `createOfferedTools`.
        const refused = offeredToolsRef.current.refusal(
          message.id,
          message.name,
        );
        if (refused === null) return;
        Internal.log.debug(
          "The assistant called a tool its turn did not offer",
          message.name,
        );
        sendToolResult({
          type: "ai_tool_result",
          toolCallId: message.toolCallId,
          result: refused.result,
          isError: true,
        });
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        chatRef.current.addToolCall(
          message.id,
          message.toolCallId,
          message.name,
        );
        chatRef.current.errorToolCall(message.id, message.toolCallId);
      } else if (
        message.type === "ai_tool_call" &&
        !allowedCallsRef.current.has(message.toolCallId) &&
        needsWebSearchConfirmation(
          message.name,
          webSearchedPromptsRef.current.has(message.id),
        )
      ) {
        if (!chatRef.current) {
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: {
              success: false,
              error:
                "This needs the person's permission after a web search, and the chat is not available to ask. Do not change code in this answer.",
            },
            isError: true,
          });
          return;
        }
        if (activeIdRef.current !== message.id) {
          activeIdRef.current = message.id;
          chatRef.current.startAssistantMessage(message.id);
          setIsStreaming(true);
        }
        // The Studio's own question, on the tool's row. Answered through
        // `answerToolQuestions`, which runs the call if it is allowed.
        chatRef.current.addToolCall(
          message.id,
          message.toolCallId,
          message.name,
          webSearchConfirmationQuestions(message.name),
        );
        gatedCallsRef.current.set(message.toolCallId, {
          call: message,
          gate: "web-search",
        });
        pendingQuestionsRef.current.set(message.toolCallId, message.id);
        reportWaitingOnPerson(message.toolCallId);
      } else if (message.type === "ai_tool_call") {
        callNamesRef.current.set(message.toolCallId, message.name);
        if (sessionIdRef.current !== null) {
          noteBuildCall(message.name, message.arguments, sessionIdRef.current);
        }
        // Sent again after a reload, and answered before it by this tab: the
        // same answer again, never the write a second time.
        if (message.redelivered === true && WRITE_TOOLS.has(message.name)) {
          const before = answeredBefore(tabStorage(), message.toolCallId);
          if (before !== null) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: before.result,
              ...(before.isError ? { isError: true } : {}),
            });
            if (before.isError) {
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
            } else {
              chatRef.current?.completeToolCall(message.id, message.toolCallId);
            }
            return;
          }
        }
        // ask_user_question renders a question card instead of the plain tool
        // indicator, so it needs a validated question payload up front.
        let askQuestions: AskUserQuestions | undefined;
        if (message.name === "ask_user_question") {
          const parsed = AskUserQuestionArgs.safeParse(message.arguments);
          // Anything that stops the card from rendering has to be reported
          // back: the tool sends no result of its own, and timeoutMs: null
          // means the server would otherwise wait for one forever.
          let blockedReason: string | null = null;
          if (!parsed.success) {
            blockedReason = `Malformed arguments: ${z.prettifyError(parsed.error)}`;
          } else if (!chatRef.current) {
            blockedReason =
              "The chat UI is not available to show the question.";
          } else {
            askQuestions = parsed.data.questions;
          }
          if (blockedReason) {
            Internal.log.error(
              "Cannot show ask_user_question card:",
              blockedReason,
            );
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: `${blockedReason} Ask the user in plain text instead.`,
              },
              isError: true,
            });
            return;
          }
        }
        // Ensure assistant message is active so tool indicators can be shown.
        // A call the person allowed after a web search has its row already.
        if (
          chatRef.current &&
          !allowedCallsRef.current.has(message.toolCallId)
        ) {
          if (activeIdRef.current !== message.id) {
            activeIdRef.current = message.id;
            chatRef.current.startAssistantMessage(message.id);
            setIsStreaming(true);
          }
          chatRef.current.addToolCall(
            message.id,
            message.toolCallId,
            message.name,
            askQuestions,
            toolCallDetailOfArguments(message.arguments),
          );
        }
        if (message.name === "request_code_mode") {
          const reason = z
            .object({ reason: z.string() })
            .safeParse(message.arguments);
          const inProposal = codeModeState().proposal;
          if (inProposal?.on === true) {
            // Nothing to ask: it is on already.
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: true,
                note: "Code mode is already on in this proposal: change its code.",
              },
            });
            chatRef.current?.completeToolCall(message.id, message.toolCallId);
          } else if (!chatRef.current) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error:
                  "The chat UI is not available to show the request. Ask the person in plain text to turn on code mode with the </> beside the proposal's name.",
              },
              isError: true,
            });
          } else {
            const request: CodeModeRequest = {
              reason: reason.success
                ? reason.data.reason
                : "The assistant needs to change the code for this.",
              where:
                inProposal !== null
                  ? { kind: "proposal", displayName: inProposal.displayName }
                  : { kind: "site", siteCode: codeModeState().siteCode },
              state: "asking",
            };
            chatRef.current.setCodeModeRequest(
              message.id,
              message.toolCallId,
              request,
            );
            codeModeRequestsRef.current.set(message.toolCallId, request);
            // Waits on the person, as a question does: answered by the card.
            pendingQuestionsRef.current.set(message.toolCallId, message.id);
          }
        } else if (message.name === "start_tour") {
          const refuse = (error: string) => {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          };
          const parsed = StartTourArgs.safeParse(message.arguments);
          if (!parsed.success) {
            refuse(`Malformed arguments: ${z.prettifyError(parsed.error)}`);
            return;
          }
          const tour = shellTourRef.current;
          const chat = chatRef.current;
          if (tour === null || chat === null) {
            refuse(
              "The tour cannot be shown here. Answer the question in words instead.",
            );
            return;
          }
          if (!valReads.isTourOffered()) {
            refuse(
              "This project has turned the tour off. Answer the question in words instead.",
            );
            return;
          }
          const { step, offer } = parsed.data;
          if (offer === true && !mayOfferTour(tourSeenNow())) {
            refuse(
              "The person has finished or turned down the tour, so it is not offered again. If they ask how something works, start it without offer at the step that answers them, or answer in words.",
            );
            return;
          }
          const proposalName = codeModeState().proposal?.name ?? null;
          if (
            offer === true &&
            proposalName !== null &&
            proposalFactsNow(proposalName).updating
          ) {
            refuse(
              "The preview is being updated. Offer the tour once it is up to date, if at all.",
            );
            return;
          }
          if (offer !== true) {
            tour.start(editingTourNow(step));
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: true,
                note: `The tour is open${step !== undefined ? ` at its ${step} step` : ""}. The person can still write to you while it is.`,
              },
            });
            chat.completeToolCall(message.id, message.toolCallId);
            return;
          }
          offersRef.current.open(message.toolCallId, {
            kind: "tour",
            messageId: message.id,
            step,
          });
          chat.setOffer(message.id, message.toolCallId, {
            kind: "tour",
            text: OFFER_COPY.tour.asked,
            state: "asking",
          });
          // Waits on the person, as a question does: answered by the card.
          pendingQuestionsRef.current.set(message.toolCallId, message.id);
        } else if (message.name === "offer_sketchpad") {
          const refuse = (error: string) => {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          };
          const parsed = OfferSketchpadArgs.safeParse(message.arguments);
          if (!parsed.success) {
            refuse(`Malformed arguments: ${z.prettifyError(parsed.error)}`);
            return;
          }
          const chat = chatRef.current;
          if (chat === null) {
            refuse("The offer cannot be shown here. Ask in plain text.");
            return;
          }
          const sessionId = sessionIdRef.current;
          if (sessionId !== null && justBuildRef.current.has(sessionId)) {
            refuse(
              "The person chose Just build it in this conversation: build it now, without offering a sketch.",
            );
            return;
          }
          offersRef.current.open(message.toolCallId, {
            kind: "sketchpad",
            messageId: message.id,
            sessionId,
          });
          chat.setOffer(message.id, message.toolCallId, {
            kind: "sketchpad",
            text: OFFER_COPY.sketchpad.asked,
            state: "asking",
          });
          pendingQuestionsRef.current.set(message.toolCallId, message.id);
        } else if (message.name === "show_guide") {
          const refuse = (error: string) => {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          };
          const parsed = ShowGuideArgs.safeParse(message.arguments);
          if (!parsed.success) {
            refuse(`Malformed arguments: ${z.prettifyError(parsed.error)}`);
            return;
          }
          const built = guideTourSteps(parsed.data);
          if ("error" in built) {
            refuse(built.error);
            return;
          }
          const chat = chatRef.current;
          if (shellTourRef.current === null || chat === null) {
            refuse(
              "A guide cannot be shown here. Explain the steps in words instead.",
            );
            return;
          }
          const messageId = message.id;
          const toolCallId = message.toolCallId;
          const call = createGuideCall({
            title: parsed.data.title,
            why: parsed.data.why,
            steps: built.steps,
            onChange: (request) =>
              chatRef.current?.setGuideRequest(messageId, toolCallId, request),
            onAnswer: (request) => {
              guidesRef.current.delete(toolCallId);
              pendingQuestionsRef.current.delete(toolCallId);
              const sent = sendWsMessage({
                type: "ai_tool_result",
                toolCallId,
                result: { success: true, ...guideResult(request) },
              });
              if (!sent) {
                failUndeliveredQuestion(messageId);
                return;
              }
              chatRef.current?.completeToolCall(messageId, toolCallId);
            },
          });
          guidesRef.current.set(toolCallId, call);
          chat.setGuideRequest(messageId, toolCallId, call.request());
          // Waits on the person, as a question does: answered by the card,
          // or by the tour ending.
          pendingQuestionsRef.current.set(toolCallId, messageId);
        } else if (message.name === "ask_user_question") {
          pendingQuestionsRef.current.set(message.toolCallId, message.id);
          // Do NOT send ai_tool_result. Wait for the user to submit or cancel
          // via answerToolQuestions / cancelToolQuestion.
        } else if (message.name === "get_all_schema") {
          const schemas = valReads.getAllSchemasSnapshot() ?? {};
          const schemaArgs: unknown = message.arguments;
          const asked =
            typeof schemaArgs === "object" &&
            schemaArgs !== null &&
            "module_file_paths" in schemaArgs
              ? schemaArgs.module_file_paths
              : undefined;
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: allSchemaAnswer(schemas, asked),
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "get_source") {
          const args = message.arguments as {
            module_file_path: string;
            path?: unknown;
          };
          const moduleFilePath = args.module_file_path as ModuleFilePath;
          const snapshot = valReads.getSourceSnapshot(moduleFilePath);
          const at =
            snapshot.status === "success"
              ? valueAtPath(snapshot.data, args.path)
              : null;
          if (at !== null && at.status === "invalid") {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error: at.message },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          } else if (at !== null) {
            const capped = capToolResult(at.value, {
              narrow:
                "Read what was left out with get_source and path: the path you asked with (if any) followed by an omitted path, e.g. path: ['posts', '12'].",
            });
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: true,
                ...(Array.isArray(args.path) ? { path: args.path } : {}),
                source: capped.value,
                ...(capped.truncated !== undefined
                  ? { truncated: capped.truncated, omitted: capped.omitted }
                  : {}),
              },
            });
            chatRef.current?.completeToolCall(message.id, message.toolCallId);
          } else {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                // One reason now, where the engine had three snapshot statuses
                // for it. A module the store has no source for is a module the
                // project does not have: intake derives source from the host
                // app's own `ValModules`, so there is no "not loaded yet" state
                // after intake for the AI to be told to wait through.
                error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          }
        } else if (message.name === "search_content") {
          const args = message.arguments as {
            query: string;
            limit?: number;
            offset?: number;
          };

          aiSearch
            .query(args.query, args.limit, args.offset)
            .then((searchResult) => {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: cappedToolResult(
                  searchResult ?? { results: [], total: 0 },
                  {
                    narrow:
                      "Ask for fewer with limit and page with offset, or search for something more specific.",
                  },
                ),
              });
              chatRef.current?.completeToolCall(message.id, message.toolCallId);
            })
            .catch((err) => {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: false, error: String(err) },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
            });
        } else if (message.name === "validate_content") {
          const errors = aiValidation.getErrors();
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: cappedToolResult(errors, {
              narrow:
                "Fix the errors that are here and validate again; get_source with a path reads the content an error is about.",
            }),
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "create_patch") {
          const args = message.arguments as {
            module_file_path: string;
            patch: unknown[];
          };
          const exec = async () => {
            const parseResult = Patch.safeParse(args.patch);
            if (!parseResult.success) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `Invalid patch operations. Zod error: ${JSON.stringify(parseResult.error)}`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            const inputPatch = parseResult.data;
            const moduleFilePath = args.module_file_path as ModuleFilePath;
            const schemas = valReads.getAllSchemasSnapshot();
            const moduleSchema = schemas?.[moduleFilePath];
            if (!moduleSchema) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            const moduleSourceSnap = valReads.getSourceSnapshot(moduleFilePath);
            const moduleSourceData =
              moduleSourceSnap.status === "success"
                ? (moduleSourceSnap.data as Source | undefined)
                : undefined;
            const outsideScope = valReads.pathsOutsideLocaleScope(
              moduleFilePath,
              inputPatch,
            );
            if (outsideScope.length > 0) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `The person you are working for may not change content in this language, so neither may you: ${outsideScope.join(", ")}. Tell them, and that the project's admins can give them access to it.`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            if (answeredAsStaged(message)) return;
            const patchId = valReads.createPatchId();
            rememberWrite(tabStorage(), message.toolCallId, patchId);
            const parentRef = valReads.getParentRef();
            if (parentRef === null) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error:
                    "Cannot apply patch yet: editor is still initializing. Ask the user to retry in a moment.",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            let expanded: ExpandResult;
            try {
              expanded = await expandSessionKeysInPatch({
                patch: inputPatch,
                moduleSchema,
                moduleSource: moduleSourceData,
                patchId,
                parentRef,
                transfer: aiSessionImagesToPatchFile,
                nameRemote: nameRemoteWith(remoteUploadRef.current),
              });
            } catch (err) {
              const availableKeys =
                err instanceof SessionImageToPatchError
                  ? err.availableKeys
                  : undefined;
              const baseMsg = err instanceof Error ? err.message : String(err);
              const hint =
                availableKeys && availableKeys.length > 0
                  ? ` Available image keys for this session: ${availableKeys
                      .map((k) => `"${k}"`)
                      .join(", ")}.`
                  : "";
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `Failed to transfer session-uploaded file: ${baseMsg}.${hint}`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            if (expanded.kind === "wrong-tool") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `${expanded.reason} Retry with ${expanded.suggestedTool}.`,
                  suggestedTool: expanded.suggestedTool,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            if (expanded.kind === "error") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: false, error: expanded.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            const patch = expanded.patch;
            const validationResult = valReads.validatePatchResult(
              moduleFilePath,
              patch,
            );
            if (validationResult && "status" in validationResult) {
              // The assistant's mistake, answered to it and shown in the
              // chat: nothing for the site's developer to act on.
              Internal.log.debug("Patch status not valid", validationResult);
              // The engines say only that a path is not there: which step,
              // and what is there instead, lets a model correct it at once.
              const hint = patchPathHint(moduleSourceData, patch);
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error:
                    hint === null
                      ? validationResult.message
                      : `${validationResult.message}. ${hint}`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
              return;
            }
            if (validationResult !== false) {
              const blockingErrors = filterBlockingValidationErrors(
                await valReads.settle(validationResult),
                valReads.getAllSchemasSnapshot(),
                valReads.getAllSourcesSnapshot(),
              );
              if (Object.keys(blockingErrors).length > 0) {
                Internal.log.error("Patch validation failed", blockingErrors);
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId: message.toolCallId,
                  result: {
                    success: false,
                    error: `Patch produces validation errors: ${JSON.stringify(blockingErrors)}`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(message.id, message.toolCallId);
                return;
              }
            }
            const res = await writeAIPatch(
              moduleFilePath,
              patch,
              sessionIdRef.current,
              // The id the bytes were attached to, above.
              patchId,
              // ...by the content service, so the store must not upload them.
              true,
            );
            if (res.status === "patch-synced") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: true,
                  patchId: res.patchId,
                  renderId: res.renderId,
                  message: "Patch applied successfully.",
                },
              });
              chatRef.current?.completeToolCall(message.id, message.toolCallId);
            } else {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: false, error: res.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
            }
          };
          // Every way out of `exec` answers the call itself, as done or as
          // failed: completing it again here turned every refusal into a tick.
          void exec();
        } else if (message.name === "add_session_image_to_gallery") {
          const toolName = message.name;
          const args = message.arguments as {
            image_key?: string;
            module_file_path?: string;
            file_path?: string;
            alt?: unknown;
            hotspot?: unknown;
          };
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          (async () => {
            if (!args.image_key || !args.module_file_path || !args.file_path) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error:
                    "Missing required arguments. Expected: image_key, module_file_path, file_path.",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }

            const moduleFilePath = args.module_file_path as ModuleFilePath;
            const schemas = valReads.getAllSchemasSnapshot();
            const moduleSchema = schemas?.[moduleFilePath];
            if (!moduleSchema) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }

            if (answeredAsStaged(message)) return;
            const patchId = valReads.createPatchId();
            rememberWrite(tabStorage(), toolCallId, patchId);
            const isRemote = isRemoteSchema(moduleSchema);
            const parentRef = valReads.getParentRef();
            if (parentRef === null) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error:
                    "Cannot add image to gallery yet: editor is still initializing. Ask the user to retry in a moment.",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            let sessionRes: {
              filePath: string;
              metadata: ImageMetadata;
              sha256?: string;
            };
            try {
              const batchRes = await aiSessionImagesToPatchFile({
                patchId,
                parentRef,
                files: [
                  {
                    filePath: args.file_path,
                    key: args.image_key,
                    isRemote,
                  },
                ],
              });
              if (batchRes.files.length === 0) {
                throw new Error(
                  "Server did not return image metadata. Ask the user to re-attach the image.",
                );
              }
              sessionRes = batchRes.files[0];
            } catch (err) {
              const availableKeys =
                err instanceof SessionImageToPatchError
                  ? err.availableKeys
                  : undefined;
              const baseMsg = err instanceof Error ? err.message : String(err);
              const hint =
                availableKeys && availableKeys.length > 0
                  ? ` Available image keys for this session: ${availableKeys
                      .map((k) => `"${k}"`)
                      .join(
                        ", ",
                      )}. Retry ${toolName} with one of these as image_key.`
                  : "";
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `Failed to transfer image from session: ${baseMsg}.${hint}`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const metadata: ImageMetadata = { ...sessionRes.metadata };
            if (typeof args.alt === "string") {
              metadata.alt = args.alt;
            }
            if (
              args.hotspot &&
              typeof args.hotspot === "object" &&
              typeof (args.hotspot as { x?: unknown }).x === "number" &&
              typeof (args.hotspot as { y?: unknown }).y === "number"
            ) {
              metadata.hotspot = args.hotspot as { x: number; y: number };
            }

            // Where the entry is keyed: the path the model named, or in a
            // remote gallery the ref its bytes hash to. The bytes are on the
            // patch either way, under the path.
            let entryKey = args.file_path;
            if (isRemote) {
              if (moduleSchema.type !== "record") {
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId,
                  result: {
                    success: false,
                    error: `Module schema is not an images gallery (got '${moduleSchema.type}').`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(messageId, toolCallId);
                return;
              }
              const named = await nameRemoteWith(remoteUploadRef.current)({
                localPath: args.file_path,
                patchId,
                remoteSchema: galleryEntrySchemaOf(moduleSchema),
                metadata,
                sha256: sessionRes.sha256,
              });
              if (named.status === "error") {
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId,
                  result: {
                    success: false,
                    error: `Could not add the image to a remote gallery: ${named.message}`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(messageId, toolCallId);
                return;
              }
              entryKey = named.ref;
            }

            const buildResult: BuildResult = buildImageGalleryPatch(
              { filePath: entryKey, imageKey: args.image_key, metadata },
              moduleSchema,
            );

            if (buildResult.kind === "wrong-tool") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `${buildResult.reason} Retry with ${buildResult.suggestedTool}.`,
                  suggestedTool: buildResult.suggestedTool,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (buildResult.kind === "error") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: buildResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const patch = buildResult.patch;

            const validationResult = valReads.validatePatchResult(
              moduleFilePath,
              patch,
            );
            if (validationResult && "status" in validationResult) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: validationResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (validationResult !== false) {
              const blockingErrors = filterBlockingValidationErrors(
                await valReads.settle(validationResult),
                valReads.getAllSchemasSnapshot(),
                valReads.getAllSourcesSnapshot(),
              );
              if (Object.keys(blockingErrors).length > 0) {
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId,
                  result: {
                    success: false,
                    error: `Patch produces validation errors: ${JSON.stringify(blockingErrors)}`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(messageId, toolCallId);
                return;
              }
            }

            const patchRes = await writeAIPatch(
              moduleFilePath,
              patch,
              sessionIdRef.current,
              // The id the bytes were attached to, above.
              patchId,
              // ...by the content service, so the store must not upload them.
              true,
            );
            if (patchRes.status === "patch-synced") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: true,
                  patchId: patchRes.patchId,
                  renderId: patchRes.renderId,
                  // The entry's key, which is a ref in a remote gallery.
                  filePath: entryKey,
                  message: "Image converted to patch successfully.",
                },
              });
              chatRef.current?.completeToolCall(messageId, toolCallId);
            } else {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: patchRes.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
            }
          })();
        } else if (message.name === "remove_image_gallery_entry") {
          const args = message.arguments as {
            module_file_path?: string;
            file_path?: string;
          };
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          (async () => {
            if (!args.module_file_path || !args.file_path) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error:
                    "Missing required arguments. Expected: module_file_path, file_path.",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const moduleFilePath = args.module_file_path as ModuleFilePath;
            const schemas = valReads.getAllSchemasSnapshot();
            const moduleSchema = schemas?.[moduleFilePath];
            if (!moduleSchema) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const sourceSnap = valReads.getSourceSnapshot(moduleFilePath);
            const sourceData =
              sourceSnap.status === "success"
                ? (sourceSnap.data as Source | undefined)
                : undefined;

            const buildResult = buildRemoveImageGalleryEntryPatch(
              { filePath: args.file_path },
              moduleSchema,
              sourceData,
            );
            if (buildResult.kind === "wrong-tool") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `${buildResult.reason} Retry with ${buildResult.suggestedTool}.`,
                  suggestedTool: buildResult.suggestedTool,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (buildResult.kind === "error") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: buildResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const patch = buildResult.patch;

            const validationResult = valReads.validatePatchResult(
              moduleFilePath,
              patch,
            );
            if (validationResult && "status" in validationResult) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: validationResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (validationResult !== false) {
              const blockingErrors = filterBlockingValidationErrors(
                await valReads.settle(validationResult),
                valReads.getAllSchemasSnapshot(),
                valReads.getAllSourcesSnapshot(),
              );
              if (Object.keys(blockingErrors).length > 0) {
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId,
                  result: {
                    success: false,
                    error: `Patch produces validation errors: ${JSON.stringify(blockingErrors)}`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(messageId, toolCallId);
                return;
              }
            }

            const patchRes = await writeAIPatch(
              moduleFilePath,
              patch,
              sessionIdRef.current,
            );
            if (patchRes.status === "patch-synced") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: true,
                  patchId: patchRes.patchId,
                  renderId: patchRes.renderId,
                  filePath: args.file_path,
                  message: "Image removed from gallery successfully.",
                },
              });
              chatRef.current?.completeToolCall(messageId, toolCallId);
            } else {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: patchRes.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
            }
          })();
        } else if (message.name === "navigate_to") {
          const args = message.arguments as { source_path: string };
          const sourcePath = args.source_path as SourcePath;
          const allSources = valReads.getAllSourcesSnapshot() as Record<
            ModuleFilePath,
            Source
          >;
          const schemas = valReads.getAllSchemasSnapshot();
          const navPath = getNavPathFromAll(sourcePath, allSources, schemas);
          if (navPath === null) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: `Invalid source path: '${args.source_path}'. Could not resolve navigation path.`,
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          } else {
            navigate(navPath as SourcePath);
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: true },
            });
            chatRef.current?.completeToolCall(message.id, message.toolCallId);
          }
        } else if (message.name === "get_current_context") {
          const schemas = valReads.getAllSchemasSnapshot();
          const browserPathname = window.location.pathname;
          const routeSourcePath = getSourcePathFromRoute(
            browserPathname,
            (schemas ?? {}) as Record<ModuleFilePath, SerializedSchema>,
          );
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: {
              author: currentProfile
                ? {
                    fullName: currentProfile.fullName,
                    email: currentProfile.email,
                    avatar: currentProfile.avatar,
                  }
                : null,
              dateTime: new Date().toISOString(),
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              valSourcePath: currentSourcePath,
              browserPathname,
              ...(routeSourcePath ? { routeSourcePath } : {}),
              // What show_guide can point at now. See `guideTargetsOnScreen`.
              ...(shellTourRef.current !== null
                ? {
                    guideTargets: guideTargetsOnScreen(
                      shellTourRef.current.targetsOnScreen(),
                    ),
                  }
                : {}),
            },
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "get_source_path_from_route") {
          const pathname = (message.arguments as { pathname?: string })
            .pathname;
          if (!pathname) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: "Missing required parameter: pathname",
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          } else {
            const schemas = valReads.getAllSchemasSnapshot();
            const found = getSourcePathFromRoute(
              pathname,
              (schemas ?? {}) as Record<ModuleFilePath, SerializedSchema>,
            );
            if (found) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: true, ...found },
              });
              chatRef.current?.completeToolCall(message.id, message.toolCallId);
            } else {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: {
                  success: false,
                  error: `No page router module found for pathname "${pathname}".`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
            }
          }
        } else if (message.name === "get_patches") {
          const args = message.arguments as {
            limit?: number;
            offset?: number;
          };
          const limit = args.limit ?? 20;
          const offset = args.offset ?? 0;
          const allPatches = valReads.getAllPatchesSnapshot() ?? {};
          const patches = Object.entries(allPatches)
            .filter(([, data]) => data !== undefined)
            .map(([patchId, data]) => {
              const profile = data!.authorId ? profiles[data!.authorId] : null;
              return {
                patchId,
                moduleFilePath: data!.moduleFilePath,
                createdAt: data!.createdAt,
                isPending: data!.isPending,
                author: profile
                  ? { fullName: profile.fullName, email: profile.email }
                  : null,
              };
            })
            .sort(
              (a, b) =>
                new Date(b.createdAt).getTime() -
                new Date(a.createdAt).getTime(),
            );
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: cappedToolResult(
              {
                patches: patches.slice(offset, offset + limit),
                total: patches.length,
              },
              { narrow: "Ask for fewer with limit and page with offset." },
            ),
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "report_build_steps") {
          // The first version's steps (`setupMode.ts`): shown at once.
          const answer = reportBuildSteps(
            message.arguments,
            sessionIdRef.current,
          );
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: answer,
            ...(answer.success ? {} : { isError: true }),
          });
          if (answer.success) {
            chatRef.current?.completeToolCall(message.id, message.toolCallId);
          } else {
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
          }
        } else if (message.name === "set_session_name") {
          const args = message.arguments as { name: string };
          const name = String(args.name ?? "").slice(0, 60);
          const sid = sessionIdRef.current;
          if (sid == null) {
            // Defensive: tool calls only run for an active session.
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error: "No active session." },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          aiSetSessionName(sid, name)
            .then(() => {
              setSessions((prev) =>
                prev.map((s) => (s.id === sid ? { ...s, name } : s)),
              );
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: true },
              });
              chatRef.current?.completeToolCall(message.id, message.toolCallId);
            })
            .catch((err) => {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId: message.toolCallId,
                result: { success: false, error: String(err) },
                isError: true,
              });
              chatRef.current?.errorToolCall(message.id, message.toolCallId);
            });
        } else if (
          message.name === VERIFY_TOOL.name ||
          message.name === MESSAGE_VERIFIER_TOOL.name
        ) {
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            ...askPageCheck(
              pageCheckRef.current,
              message.name,
              message.arguments,
            ),
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "read_page") {
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          const page = pageRef.current;
          void runReadPage(message.arguments, {
            readPage: page?.readPage() ?? null,
            // What the message this turn answers was about first: a pick
            // made since is for the NEXT message. Only a turn whose message
            // carried none reads the one waiting by the composer.
            pointedAt: lastPointedAtRef.current ?? page?.pointedAt ?? null,
            noPage: NO_PREVIEW,
            latestRender,
          }).then((answer) => answerToolCall(messageId, toolCallId, answer));
        } else if (message.name === INTERACT_PAGE_TOOL.name) {
          const { toolCallId, id: messageId } = message;
          const chat = chatRef.current;
          const turn = turnStopsRef.current;
          // The person's answer about what an earlier run held, if this is
          // that call again (`answerGatedCall`).
          const release = pageReleasesRef.current.get(toolCallId);
          pageReleasesRef.current.delete(toolCallId);
          void runGatedInteractPage(message.arguments, {
            interactPage: pageRef.current?.interactPage() ?? null,
            ...(release !== undefined ? { answered: release } : {}),
            noPage: NO_PREVIEW,
            isCurrent: () => turnStopsRef.current === turn,
            // The page tried to send something: the Studio's own question
            // on the tool's row, and the call held until it is answered.
            ask:
              chat === null
                ? null
                : (questions, approval) => {
                    chat.askToolQuestions(messageId, toolCallId, questions);
                    gatedCallsRef.current.set(toolCallId, {
                      call: message,
                      gate: "page-submit",
                      approval,
                    });
                    pendingQuestionsRef.current.set(toolCallId, messageId);
                    reportWaitingOnPerson(toolCallId);
                  },
            answer: ({ result, isError }) =>
              answerToolCall(messageId, toolCallId, { result, isError }),
          });
        } else if (message.name === READ_PAGE_LOG_TOOL.name) {
          const { toolCallId, id: messageId } = message;
          void runReadPageLog(message.arguments, {
            readPageLog: pageRef.current?.readPageLog() ?? null,
            noPage: NO_PREVIEW,
          }).then((answer) => answerToolCall(messageId, toolCallId, answer));
        } else if (message.name === "screenshot_page") {
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          void runScreenshotPage(message.arguments, {
            screenshotPage: pageRef.current?.screenshotPage() ?? null,
            noPage: NO_PREVIEW,
            uploadImage: (file) => {
              const upload = uploadAiImageRef.current;
              if (upload === null) {
                return Promise.reject(
                  new Error("The chat cannot take images yet."),
                );
              }
              return upload(file);
            },
          }).then((answer) => answerToolCall(messageId, toolCallId, answer));
        } else if (message.name === "quick_preview") {
          // Shown in the shell's canvas, which registered it.
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          const proposalName = currentProposalRef.current?.name ?? null;
          void runQuickPreviewTool(
            quickPreviewRunner(),
            proposalName === null ? null : finishedHere(proposalName),
          ).then(async ({ result, isError }) => {
            // The quick preview of what is staged: see `proposals/renders.ts`.
            const renderId =
              proposalName !== null && !isError
                ? mintRender({
                    inputs: await codeClients.proposals
                      .get(proposalName)
                      .then((proposal) => proposal.staged?.inputs ?? null)
                      .catch(() => null),
                    seq: null,
                  })
                : null;
            answerToolCall(messageId, toolCallId, {
              result:
                renderId === null ? result : { ...Object(result), renderId },
              isError,
            });
          });
        } else if (isCodeTool(message.name)) {
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          const toolName = message.name;
          const toolArgs = message.arguments;
          const proposalName = currentProposalRef.current?.name ?? null;
          const stagedInputs = async () =>
            proposalName === null
              ? null
              : ((await codeClients.proposals.get(proposalName)).staged
                  ?.inputs ?? null);
          const build = proposalBuildControl(proposalBuildRef.current);
          void runCodeTool(toolName, message.arguments, {
            directoryInstructions: directoryInstructionsOf,
            // find_references, definition, type_at: TypeScript in a worker,
            // opened on the first question and kept for this proposal.
            codeIntel: codeIntelFor(proposalName ?? "site"),
            build:
              proposalName === null
                ? build
                : {
                    ...build,
                    // A build is always typechecked: what it builds is
                    // checked beside it, and a failure reaches the assistant
                    // on its next tool call
                    start: () => {
                      void stagedInputs()
                        .catch(() => null)
                        .then((inputs) =>
                          scheduleTypecheck(
                            proposalName,
                            codeClients.proposals,
                            proposalCodeChanged,
                            0,
                            inputs,
                          ),
                        );
                      return build.start();
                    },
                  },
            typecheck: () =>
              proposalName === null
                ? Promise.resolve({ status: "nothing-staged" })
                : typecheckProposal(
                    proposalName,
                    codeClients.proposals,
                    proposalCodeChanged,
                    stagedInputs,
                  ),
            typecheckStatus: async () => {
              if (proposalName === null) return { status: "none" };
              const status = typecheckStatusOf(proposalName);
              if (status.status === "running") {
                return {
                  status: "running",
                  step:
                    status.step === null
                      ? null
                      : status.step.step === "checking"
                        ? `checking the ${status.step.which}'s code`
                        : status.step.step,
                };
              }
              if (status.status !== "done") return status;
              const now = await stagedInputs();
              if (now === status.inputs) markTypeErrorsTold(status.inputs);
              return {
                status: "done",
                errors: status.errors,
                current: now === status.inputs,
              };
            },
            ...studioCodeToolDeps(codeClients, {
              proposal: currentProposalRef.current,
              nameOf: (id) => profilesRef.current[id]?.fullName ?? null,
              system: () => valSystemRef.current?.system ?? null,
            }),
          }).then(async ({ result, isError }) => {
            if (
              (toolName === "write_files" ||
                toolName === "edit_file" ||
                toolName === "create_patch" ||
                toolName === "format_files" ||
                toolName === "lint") &&
              !isError
            ) {
              proposalCodeChanged();
            }
            const staged = stagedCode(toolName, toolArgs, { result, isError });
            /*
             * What the page will show once it is of these staged files -- a
             * quick preview of them, or a build that has them: the render id
             * `read_page`'s `at` waits for (`proposals/renders.ts`).
             */
            const renderId =
              proposalName !== null &&
              !isError &&
              (staged || toolName === "build_proposal")
                ? mintRender({
                    inputs: await stagedInputs().catch(() => null),
                    seq: null,
                  })
                : null;
            // Checked beside the conversation, not in it: what the checks
            // find reaches the assistant on a later tool answer. Only once
            // files were staged: a lint that only looked changed nothing.
            if (staged) {
              if (proposalName !== null) {
                scheduleBackgroundChecks(proposalName, {
                  client: codeClients.proposals,
                  siteSource: codeClients.siteSource,
                  // The lint reads the project the tool just wrote, held
                  snapshot: codeClients.snapshot,
                  onTypechecked: proposalCodeChanged,
                });
                pageCheckRef.current.codeChanged();
              }
            }
            answerToolCall(messageId, toolCallId, {
              result:
                renderId === null ? result : { ...Object(result), renderId },
              isError,
            });
          });
        } else if (message.name === "show_compare_view") {
          navigate("/val/compare");
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: { success: true },
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (
          message.name === "duplicate_source" ||
          message.name === "empty_at_path"
        ) {
          const toolName = message.name;
          const args = message.arguments as {
            module_file_path?: string;
            source_path?: unknown;
            destination_path?: unknown;
          };
          const toolCallId = message.toolCallId;
          const messageId = message.id;
          (async () => {
            if (!args.module_file_path) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: "Missing required argument: module_file_path.",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const isStringArray = (v: unknown): v is string[] =>
              Array.isArray(v) && v.every((p) => typeof p === "string");
            if (!isStringArray(args.destination_path)) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error:
                    "destination_path must be an array of strings (path segments).",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (
              toolName === "duplicate_source" &&
              !isStringArray(args.source_path)
            ) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error:
                    "source_path must be an array of strings (path segments).",
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const moduleFilePath = args.module_file_path as ModuleFilePath;
            const schemas = valReads.getAllSchemasSnapshot();
            const moduleSchema = schemas?.[moduleFilePath];
            if (!moduleSchema) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            // Both builders need the source: it is what tells them the
            // destination key is already taken, and writing over an existing
            // record entry destroys it.
            const sourceSnap = valReads.getSourceSnapshot(moduleFilePath);
            const sourceData =
              sourceSnap.status === "success"
                ? (sourceSnap.data as Source | undefined)
                : undefined;
            let buildResult: BuildResult;
            if (toolName === "duplicate_source") {
              buildResult = buildDuplicatePatch(
                {
                  sourcePath: args.source_path as string[],
                  destinationPath: args.destination_path,
                },
                moduleSchema,
                sourceData,
              );
            } else {
              buildResult = buildEmptyAtPathPatch(
                { destinationPath: args.destination_path },
                moduleSchema,
                sourceData,
                { locales: projectLocales },
              );
            }
            if (buildResult.kind === "wrong-tool") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: false,
                  error: `${buildResult.reason} Retry with ${buildResult.suggestedTool}.`,
                  suggestedTool: buildResult.suggestedTool,
                },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (buildResult.kind === "error") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: buildResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            const patch = buildResult.patch;
            const validationResult = valReads.validatePatchResult(
              moduleFilePath,
              patch,
            );
            if (validationResult && "status" in validationResult) {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: validationResult.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
              return;
            }
            if (validationResult !== false) {
              const blockingErrors = filterBlockingValidationErrors(
                await valReads.settle(validationResult),
                valReads.getAllSchemasSnapshot(),
                valReads.getAllSourcesSnapshot(),
              );
              if (Object.keys(blockingErrors).length > 0) {
                sendToolResult({
                  type: "ai_tool_result",
                  toolCallId,
                  result: {
                    success: false,
                    error: `Patch produces validation errors: ${JSON.stringify(
                      blockingErrors,
                    )}`,
                  },
                  isError: true,
                });
                chatRef.current?.errorToolCall(messageId, toolCallId);
                return;
              }
            }
            const patchRes = await writeAIPatch(
              moduleFilePath,
              patch,
              sessionIdRef.current,
            );
            if (patchRes.status === "patch-synced") {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: {
                  success: true,
                  patchId: patchRes.patchId,
                  renderId: patchRes.renderId,
                  message:
                    toolName === "duplicate_source"
                      ? "Duplicated successfully."
                      : "Empty value created successfully.",
                },
              });
              chatRef.current?.completeToolCall(messageId, toolCallId);
            } else {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result: { success: false, error: patchRes.message },
                isError: true,
              });
              chatRef.current?.errorToolCall(messageId, toolCallId);
            }
          })();
        } else if (message.name === CONVERT_SESSION_IMAGE_TOOL.name) {
          const { id: messageId, toolCallId } = message;
          void runConvertSessionImage(message.arguments, {
            files: sessionFilesRef.current,
            encode: (file, settings) => encodeImage(file, settings, undefined),
            upload: (file) => {
              const upload = uploadAiImageRef.current;
              if (!upload) {
                return Promise.reject(new Error("Uploads are not ready."));
              }
              return upload(file);
            },
          })
            .catch((error: unknown) => ({
              isError: true,
              result: {
                error:
                  error instanceof Error
                    ? `The image could not be converted: ${error.message}`
                    : "The image could not be converted.",
              },
            }))
            .then(({ result, isError }) => {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result,
                ...(isError ? { isError: true } : {}),
              });
              if (isError) {
                chatRef.current?.errorToolCall(messageId, toolCallId);
              } else {
                chatRef.current?.completeToolCall(messageId, toolCallId);
              }
            });
        } else if (isSketchpadToolName(message.name)) {
          const { id: messageId, toolCallId, name } = message;
          void runSketchpadTool(name, message.arguments, {
            client: sketchpadClientRef.current,
            state: sketchpadsStateRef.current,
            // A box names an image the project has, or one in the chat.
            mediaKnown: knownSketchMedia(
              valReads.getAllSchemasSnapshot(),
              valReads.getAllSourcesSnapshot(),
            ),
          })
            .catch((error: unknown) => ({
              isError: true,
              result: {
                error:
                  error instanceof Error
                    ? error.message
                    : "The sketchpads could not be reached.",
              },
            }))
            .then(({ result, isError }) => {
              sendToolResult({
                type: "ai_tool_result",
                toolCallId,
                result,
                ...(isError ? { isError: true } : {}),
              });
              if (isError) {
                chatRef.current?.errorToolCall(messageId, toolCallId);
              } else {
                chatRef.current?.completeToolCall(messageId, toolCallId);
              }
            });
        } else if (message.name === "count_entries") {
          const args = message.arguments as {
            module_file_path?: string;
            path?: unknown;
          };
          if (
            !args.module_file_path ||
            !Array.isArray(args.path) ||
            !args.path.every((p) => typeof p === "string")
          ) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error:
                  "count_entries requires module_file_path (string) and path (string[]).",
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const moduleFilePath = args.module_file_path as ModuleFilePath;
          const schemas = valReads.getAllSchemasSnapshot();
          const moduleSchema = schemas?.[moduleFilePath];
          if (!moduleSchema) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const sourceSnap = valReads.getSourceSnapshot(moduleFilePath);
          const sourceData =
            sourceSnap.status === "success"
              ? (sourceSnap.data as Source | undefined)
              : undefined;
          const described = describeContainerAtPath(
            moduleSchema,
            sourceData,
            args.path,
          );
          if (described.kind === "error") {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error: described.message },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const count = Array.isArray(described.value)
            ? described.value.length
            : Object.keys(described.value as Record<string, unknown>).length;
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: {
              success: true,
              kind: described.container,
              count,
            },
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else if (message.name === "get_record_keys") {
          const args = message.arguments as {
            module_file_path?: string;
            path?: unknown;
            limit?: number;
            offset?: number;
          };
          if (
            !args.module_file_path ||
            !Array.isArray(args.path) ||
            !args.path.every((p) => typeof p === "string")
          ) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error:
                  "get_record_keys requires module_file_path (string) and path (string[]).",
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const moduleFilePath = args.module_file_path as ModuleFilePath;
          const schemas = valReads.getAllSchemasSnapshot();
          const moduleSchema = schemas?.[moduleFilePath];
          if (!moduleSchema) {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: `Module not found: '${moduleFilePath}'. Use get_all_schema to see available modules.`,
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const sourceSnap = valReads.getSourceSnapshot(moduleFilePath);
          const sourceData =
            sourceSnap.status === "success"
              ? (sourceSnap.data as Source | undefined)
              : undefined;
          const described = describeContainerAtPath(
            moduleSchema,
            sourceData,
            args.path,
          );
          if (described.kind === "error") {
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: { success: false, error: described.message },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          // Records and objects only, as the tool description promises. A
          // gallery's keys are file paths whose files live on disk, and richtext
          // blocks are positional - neither is a key set to hand back.
          if (
            described.container !== "record" &&
            described.container !== "object"
          ) {
            const advice =
              described.container === "array"
                ? "use count_entries to get the array length"
                : described.container === "richtext"
                  ? "use count_entries to get the number of blocks"
                  : "use get_source to read the gallery's entries";
            sendToolResult({
              type: "ai_tool_result",
              toolCallId: message.toolCallId,
              result: {
                success: false,
                error: `Path points to a ${described.container}. get_record_keys only works on records and objects — ${advice}.`,
              },
              isError: true,
            });
            chatRef.current?.errorToolCall(message.id, message.toolCallId);
            return;
          }
          const allKeys = Object.keys(
            described.value as Record<string, unknown>,
          );
          // Clamp: these come from the model, and Array.prototype.slice reads a
          // negative offset from the END and a negative limit as "drop the last
          // N" - either silently returns a window that is not the page asked
          // for, with `total` alongside it implying it was.
          const toIndex = (value: unknown, fallback: number) =>
            typeof value === "number" && Number.isFinite(value)
              ? Math.max(0, Math.floor(value))
              : fallback;
          const limit = toIndex(args.limit, 100);
          const offset = toIndex(args.offset, 0);
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: {
              success: true,
              kind: described.container,
              keys: allKeys.slice(offset, offset + limit),
              total: allKeys.length,
            },
          });
          chatRef.current?.completeToolCall(message.id, message.toolCallId);
        } else {
          Internal.log.error(
            "Received unknown tool call in useAI",
            message.name,
          );
          sendToolResult({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result: { success: false, error: `Unknown tool: ${message.name}` },
            isError: true,
          });
        }
      } else if (message.type === "ai_error") {
        if (message.code === "credits_exhausted") {
          // Expected, and shown in the chat with what to do about it: nothing
          // for the site's developer to act on in their console.
          Internal.log.debug("Free AI is used up", message);
        } else {
          Internal.log.error("Received AI error message", message);
        }
        if (!chatRef.current) return;
        if (activeIdRef.current !== message.id) {
          chatRef.current.startAssistantMessage(message.id);
        }
        retireOffers(message.id);
        chatRef.current.errorAssistantMessage(
          message.id,
          message.message,
          message.code,
          message.action,
          message.details,
        );
        activeIdRef.current = null;
        if (inFlightPromptIdRef.current === message.id) {
          setInFlightPrompt(null);
        }
        ownedPromptIdsRef.current.delete(message.id);
        setIsStreaming(false);
      } else if (message.type === "ai_cancelled") {
        refuseHeldPageRequests();
        // The user asked for this, so it settles rather than fails: whatever
        // arrived before the stop stays in the transcript, and a stop before
        // any text says so instead of leaving an empty bubble behind.
        if (!chatRef.current) return;
        // Text already on screen counts, even if the server sent no partial:
        // keying only off `partialResponse` turned a streamed answer into a red
        // error, which is the opposite of settling it.
        const wasStreaming = activeIdRef.current === message.id;
        retireOffers(message.id);
        if (!wasStreaming) {
          chatRef.current.startAssistantMessage(message.id);
          if (message.partialResponse) {
            chatRef.current.appendAssistantChunk(
              message.id,
              message.partialResponse,
            );
          }
        }
        // Settled as complete, never as an error: the user asked for this, and
        // an error status paints the turn red and offers a Retry for something
        // that did not fail. With nothing to keep, "Stopped." is the body.
        if (!wasStreaming && !message.partialResponse) {
          chatRef.current.appendAssistantChunk(message.id, "Stopped.", {
            fromModel: false,
          });
        }
        chatRef.current.completeAssistantMessage(message.id, { stopped: true });
        // A question card left pending keeps the turn open: it stays
        // clickable, and it disables the chat's own turn timeout, so a stop
        // would wedge the composer with no way out but a reload. The server has
        // already abandoned these waits, so there is nothing to answer — just
        // stop tracking them.
        for (const [toolCallId, questionMessageId] of Array.from(
          pendingQuestionsRef.current.entries(),
        )) {
          if (questionMessageId === message.id) {
            pendingQuestionsRef.current.delete(toolCallId);
            codeModeRequestsRef.current.delete(toolCallId);
            // A guide of the stopped turn: offered, it can no longer be
            // started; showing, it closes. Its answer has nobody to go to.
            guidesRef.current.get(toolCallId)?.retire(shellTourRef.current);
            guidesRef.current.delete(toolCallId);
          }
        }
        if (activeIdRef.current === message.id) {
          activeIdRef.current = null;
        }
        // A late settle for an abandoned turn must not clear the tracking of a
        // newer one, or its streamed text is orphaned and Stop goes inert.
        if (inFlightPromptIdRef.current === message.id) {
          setInFlightPrompt(null);
          setIsStreaming(false);
        }
        ownedPromptIdsRef.current.delete(message.id);
      } else if (message.type === "ai_session_unhidden") {
        // Answered by whoever asked — the publish flow — and nothing for the
        // chat to do. Named rather than left to the exhaustive check so adding
        // a message type still fails the build here.
      } else if (message.type === "ai_agent_handoff") {
        // TODO: show this in the UI in some way to indicate that the AI has handed off to a human agent:
        Internal.log.debug(
          "AI agent handoff message received - agents are working",
          message,
        );
      } else if (message.type === "ai_step_timing") {
        // The turn trace reads the timings at the socket (`aiTurnTrace.ts`):
        // named so that the exhaustive check below still fails for a new type.
      } else if (message.type === "ai_credits") {
        // Kept at the socket (`useAIWebSocket`), read through `useAICredits`:
        // the pill and the composer's notices, not the chat, show it.
      } else {
        const _exhaustiveCheck: never = message;
        Internal.log.error(
          "Received unknown message type in useAI",
          _exhaustiveCheck,
        );
      }
    };

    /**
     * This tab's own turn ended while its connection was down, so nothing
     * more comes for it: the chat's log has what it did and how it ended.
     */
    function recoverMissedEnd(sessionId: string, promptId: string): void {
      strandedPromptRef.current = null;
      noteTurnEndMissed(sessionId);
      const open = () => inFlightPromptIdRef.current === promptId;
      const last: {
        read: Awaited<ReturnType<typeof readChat>> | null;
        turn: AskedTurn;
      } = { read: null, turn: "absent" };
      retryWithBackoff(
        async () => {
          if (!open()) return;
          const read = await readChat(sessionId);
          last.read = read;
          if (read.log !== null) {
            last.turn = askedTurnsRef.current.find(
              promptId,
              read.log,
              activeIdRef.current === promptId,
            );
          }
          // The end may still be on its way to the log.
          if (last.turn !== "ended" || setupTurnOpen(sessionId)) {
            throw new Error("No end of it yet");
          }
        },
        { isTransient: () => true },
      )
        .catch((err: unknown) => {
          Internal.log.debug("Could not read how the turn ended:", err);
        })
        .finally(() => {
          // Left for another chat meanwhile.
          if (!open()) return;
          settleMissedEnd(sessionId);
          retireOffers(promptId);
          turnTimer.end(promptId);
          const { read, turn } = last;
          const opened = activeIdRef.current === promptId;
          // By what the log has of it, not by what was seen of it here: the
          // connection can go before its first word. With no log to say, a
          // turn seen to begin is in the chat's messages.
          const kept =
            read !== null && (read.log === null ? opened : turn !== "absent");
          if (kept) {
            chatRef.current?.loadEndedTurn(read.shown);
            takeServerMessages(sessionId, read.messages);
          }
          if (!kept || (read.log !== null && turn !== "ended")) {
            // Not in the log, the message may not have arrived: it stays in
            // the chat, to be sent again.
            if (kept || !opened) {
              chatRef.current?.startAssistantMessage(promptId);
            }
            chatRef.current?.errorAssistantMessage(
              promptId,
              "The connection to the assistant was lost before its answer came.",
            );
          }
          // What was asked is told from what is asked next by the log as it
          // is now.
          if (kept && read.log !== null)
            askedTurnsRef.current.logRead(read.log);
          activeIdRef.current = null;
          ownedPromptIdsRef.current.delete(promptId);
          setInFlightPrompt(null);
          setIsStreaming(false);
        });
    }

    /** The resumed turn's held events, in the order they came. */
    function playHeld(resuming: { held: AIServerMessage[] | null }) {
      const held = resuming.held ?? [];
      resuming.held = null;
      for (const message of held) handler(message);
    }

    handleServerMessageRef.current = handler;
    return subscribeToWsMessages(handler);
  }, [
    subscribeToWsMessages,
    sendWsMessage,
    valReads,
    aiSearch,
    aiValidation,
    chatRef,
    navigate,
    currentProfile,
    currentSourcePath,
    profiles,
    aiGetSessionMessages,
    takeServerMessages,
  ]);

  const uploadAiImage = useCallback(
    async (file: File): Promise<{ key: string }> => {
      const readRes = await readImageFromFile(file);
      const settings = await getDirectFileUploadSettings();
      if (settings.status === "error") {
        throw new Error(settings.error);
      }
      const { contentBaseUrl, contentAuthNonce } = settings.data;
      if (!contentBaseUrl) {
        throw new Error(
          "Cannot upload AI image: content host is not configured. Set the `project` option in val.config (or VAL_PROJECT) and ensure a personal access token is available.",
        );
      }
      // Uploading an image attaches binary data to the session on the server,
      // so it counts as "using" the session — mint the id now if still unborn.
      let sid = sessionIdRef.current;
      if (sid == null) {
        sid = randomUUID();
        sessionIdRef.current = sid;
        setCurrentSessionId(sid);
      }
      const headers: Record<string, string> = {
        "Content-Type": file.type || "application/octet-stream",
        "Content-Length": String(file.size),
      };
      if (contentAuthNonce) {
        headers["x-val-auth-nonce"] = contentAuthNonce;
      }
      const queryParams = new URLSearchParams();
      queryParams.set("sessionid", encodeURIComponent(sid));
      // A chat that starts with an image is created by this upload.
      if (sharedProposalNameRef.current !== null) {
        queryParams.set("proposal", sharedProposalNameRef.current);
      }
      queryParams.set("width", encodeURIComponent(readRes.width || 0));
      queryParams.set("height", encodeURIComponent(readRes.height || 0));
      queryParams.set(
        "mimetype",
        encodeURIComponent(
          readRes.mimeType || file.type || "application/octet-stream",
        ),
      );
      const res = await fetch(
        `${contentBaseUrl}/ai/images?${queryParams.toString()}`,
        {
          method: "POST",
          headers,
          body: await file.arrayBuffer(),
        },
      );
      if (!res.ok) {
        throw new Error(`Upload failed: ${res.status} ${res.statusText}`);
      }
      const body = (await res.json()) as { key: string };
      // Not if another chat was opened while it uploaded: the URL and the
      // tray are that chat's now.
      if (sessionIdRef.current === sid) bornNow(sid);
      sessionFilesRef.current.set(body.key, file);
      // A Sketchpad's box can show it, and name it, from now on.
      sketchpadsStateRef.current?.addSessionImage({
        key: body.key,
        url: URL.createObjectURL(file),
        name: file.name,
      });
      return body;
    },
    [getDirectFileUploadSettings, bornNow],
  );
  uploadAiImageRef.current = uploadAiImage;
  // A file put in a Sketchpad's box goes into this chat's session first.
  useEffect(
    () =>
      sketchpadsState?.registerUploader((file) => {
        const upload = uploadAiImageRef.current;
        if (!upload) {
          return Promise.reject(new Error("The assistant is not ready yet."));
        }
        return upload(file);
      }),
    [sketchpadsState],
  );

  const sendMessage = useCallback(
    (
      content: string | ChatDocument,
      attachments?: ChatMessageAttachment[],
      /**
       * Taken when the message was written, for one that waited in the
       * queue: its picked element, rather than whatever is picked now.
       */
      context?: SendContext,
      /** The comments written for this message, taken off the tray. */
      comments: readonly AssistantComment[] = [],
    ): boolean => {
      // No reachable provider means no key is configured for any of them. Refuse
      // here rather than send a prompt the server will refuse: this way the chat
      // says why, instead of the turn appearing to start and then failing.
      if (chatModel === null) {
        // Started before it is errored: `errorAssistantMessage` retires a
        // message that already exists, so erroring an id nothing has created is
        // silently a no-op — which left only the composer's generic failure.
        const noticeId = randomUUID();
        chatRef.current?.startAssistantMessage(noticeId);
        chatRef.current?.errorAssistantMessage(
          noticeId,
          "No AI key is set up for this project. Add one in admin to use the assistant.",
          "provider_not_configured",
        );
        return false;
      }
      // Lazily mint the session id on the first send so unborn sessions don't
      // appear in the URL or on the server until the user actually says something.
      let sid = sessionIdRef.current;
      if (sid == null) {
        sid = randomUUID();
        sessionIdRef.current = sid;
        setCurrentSessionId(sid);
      }
      const model = sessionModelRef.current ?? chatModel;
      if (sessionModelRef.current === null) lockModel(model);
      // A new turn: every directory's instructions may be given again.
      directoryInstructionsGiven.newTurn();
      const pointedAt = takePointedAt(context, pageRef.current);
      lastPointedAtRef.current = pointedAt;
      // What the checks found that the assistant has not heard goes with
      // what the person writes; the Studio's own message is nothing else.
      const fromPerson = context?.fromChecks !== true;
      const checksProposal = currentProposalRef.current?.name ?? null;
      const rideAlong =
        fromPerson && checksProposal !== null && inCodeModeRef.current
          ? followUp.rideAlong(checksProposal)
          : null;
      const contentBlocks = withRideAlong(
        withComments(
          promptContentBlocks(
            content,
            attachments,
            pointedAt,
            pickedSourcesOf(pointedAt),
          ),
          comments,
        ),
        rideAlong?.text ?? null,
      );
      // Only where the Studio can show one, and its server has them: the
      // Studio's shell, once a list came back. Anywhere else the assistant
      // would offer something that fails, or that nobody can open.
      const sketchpadsOn =
        sketchpadsStateRef.current?.getSnapshot().available === true;
      // Code mode: the person changes the site's code with its content, and
      // the prompt says so (`assistantPersona`), with the project's own
      // instructions. Read again after this message is sent, so an edit to
      // them reaches the next one.
      const inCodeMode = isInCodeMode(
        hostedRef.current,
        currentProposalRef.current?.name ?? null,
        codeModeState().proposal,
      );
      const projectContext = inCodeMode ? projectContextNow() : null;
      if (inCodeMode && currentProposalRef.current !== null) {
        refreshProjectContext(currentProposalRef.current.name);
      }
      /** Whether a page check reads the preview after this turn's changes. */
      const pageChecked = inCodeMode && pageCheckRef.current.canCheck();
      const phase = inCodeMode ? "code" : "content";
      /*
       * A new session in a conversation carried on from the setup on
       * val.build (`conversationThread.ts`): its first prompt names the
       * setup, or the session it carries on, and content seeds it from
       * their summaries. Not "unborn": an image attached first mints the
       * session's id at its upload, and the first prompt is still its first.
       */
      const threadFields = promptThreadFields(conversationThread(), sid, phase);
      /** The first version of a new site is being built: its steps are shown. */
      // In the setup's own conversation: another chat builds something else.
      const setupBuild =
        inCodeMode && setupBuildingNow() && conversationThread() !== null;
      /** The editing tour can be shown: in the shell, where the project offers it. */
      const tourAvailable =
        shellTourRef.current !== null && valReads.isTourOffered();
      const message: AIPromptMessage = {
        type: "ai_prompt",
        message: contentBlocks,
        sessionId: sid,
        id: randomUUID(),
        reportUsage: true,
        // What the person sees while the model thinks and while it writes a
        // tool call: `ai_thinking` and `ai_tool_call_progress`. A content
        // service that does not know them drops the fields.
        reportToolCallProgress: true,
        reportThinking: true,
        // The free AI pill moves with each step, and on free AI the phase
        // picks Val's model for the turn (valbuild/home
        // `docs/plans/free-ai-credits.md`). On a key of one's own the phase
        // is only recorded.
        reportCredits: true,
        phase,
        ...threadFields,
        // What the server may run itself: it goes on while the tab reloads.
        serverTools: [...SERVER_TOOLS],
        // Makes a new chat the proposal's; ignored for one that exists.
        ...(sharedProposalNameRef.current !== null
          ? { proposal: sharedProposalNameRef.current }
          : {}),
        agents: [
          {
            id: "default",
            // Picked from what the server says is reachable rather than
            // hardcoded: with bring-your-own-key an org may have a key for one
            // provider and not another, and asking for the wrong one is
            // refused. Null means AI is off, which is checked before we get
            // here.
            model,
            // The project's setting; the server adds the provider's search
            // tool. Sent only when on, so a server that does not know it is
            // never asked.
            ...(valReads.getAssistantSettings().webSearch
              ? { webSearch: true }
              : {}),
            systemPrompt: assistantSystemPrompt({
              codeMode: inCodeMode,
              sketchpads: sketchpadsOn,
              settings: valReads.getAssistantSettings(),
              webSearchSetting: valReads.getWebSearchSetting(),
              page: pageRef.current !== null,
              code: hostedRef.current
                ? currentProposalRef.current !== null
                  ? { kind: "proposal" }
                  : { kind: "site" }
                : null,
              pageCheck: pageChecked,
              guides: shellTourRef.current !== null,
              projectInstructions: projectContext?.instructions ?? null,
              projectMap: projectContext?.mapText ?? null,
              setupBuild,
              tour: tourAvailable,
            }),
            tools: assistantTools({
              guides: shellTourRef.current !== null,
              sketchpads: sketchpadsOn,
              page: pageRef.current !== null,
              hosted: hostedRef.current,
              inProposal: currentProposalRef.current !== null,
              pageCheck: pageChecked,
              webSearch: valReads.getAssistantSettings().webSearch === true,
              webSearchSetting: valReads.getWebSearchSetting(),
              setupBuild,
              tour: tourAvailable,
            }),
          },
        ],
      };
      // What a call in this turn is held against: see `createOfferedTools`.
      offeredToolsRef.current.offer(message.id, message.agents[0]?.tools ?? []);
      const sent = sendWsMessage(message);
      if (sent) {
        setInFlightPrompt(message.id);
        askedTurnsRef.current.sent(message.id, contentBlocks);
        ownedPromptIdsRef.current.add(message.id);
        if (inCodeModeRef.current) turnTimer.start(message.id);
        rideAlong?.sent();
        if (fromPerson) {
          pageCheckRef.current.personWrote();
          followUp.personWrote();
        }
      }
      // Notify the session was "born" only after a successful send so a failed
      // first send doesn't leak an empty session id into the URL. A retry
      // of it, under the same id, is what tells it.
      if (
        sent &&
        (threadFields.setup !== undefined ||
          threadFields.continues !== undefined)
      ) {
        noteThreadSessionBorn(sid, phase);
      }
      if (sent) bornNow(sid);
      return sent;
    },
    [
      chatModel,
      chatRef,
      sendWsMessage,
      lockModel,
      refreshProjectContext,
      bornNow,
    ],
  );

  /**
   * Send a message into this chat's running turn (`ai_steer`): the agent
   * reads it at its next step. False when there is no turn of this chat's to
   * send it into, or no socket: the chat queues it instead. What becomes of
   * it comes back as `ai_steer_status`, to `AIChatHandle.steerStatus`.
   */
  const steerMessage = useCallback(
    (
      content: string | ChatDocument,
      attachments: ChatMessageAttachment[] | undefined,
      context: SendContext | undefined,
      steerId: string,
      /** The comments written for this message, taken off the tray. */
      comments: readonly AssistantComment[] = [],
    ): boolean => {
      const promptId = inFlightPromptIdRef.current;
      const sessionId = sessionIdRef.current;
      if (promptId === null || sessionId === null) return false;
      const steeredAt = takePointedAt(context, pageRef.current);
      const blocks = steerContentBlocks(
        withComments(
          promptContentBlocks(
            content,
            attachments,
            steeredAt,
            pickedSourcesOf(steeredAt),
          ),
          comments,
        ),
      );
      // Nothing to say: the server refuses an empty steer.
      if (blocks === null) return false;
      const message: AISteerMessage = {
        type: "ai_steer",
        id: promptId,
        sessionId,
        steerId,
        message: blocks,
      };
      const sent = sendWsMessage(message);
      if (sent) {
        ownSteerIdsRef.current.add(steerId);
        steerLedgerRef.current.sent(message);
        // Steered into the turn, it is still the person writing: the checks
        // and follow-ups it allows start over (`checksFollowUp.ts`).
        pageCheckRef.current.personWrote();
        followUp.personWrote();
      }
      return sent;
    },
    [sendWsMessage, followUp],
  );

  /**
   * The socket came back: what was accepted and not read yet is sent again,
   * with the same steerId. The server does not read one twice, and answers
   * `too_late` for a turn that is gone, which queues it here as usual.
   */
  const wasConnectedRef = useRef(isWsConnected);
  useEffect(() => {
    const reconnected = isWsConnected && !wasConnectedRef.current;
    wasConnectedRef.current = isWsConnected;
    if (!isWsConnected) strandedPromptRef.current = inFlightPromptIdRef.current;
    if (!reconnected) return;
    for (const message of steerLedgerRef.current.toResend()) {
      sendWsMessage(message);
    }
  }, [isWsConnected, sendWsMessage]);

  // A question card keeps the turn open (and the composer disabled) until a
  // result is delivered, so a socket that dropped while the user was deciding
  // would otherwise leave the chat wedged with no way out but a reload. Fail
  // that turn locally instead: this clears currentMessage, which re-enables
  // the composer and offers a retry.
  const failUndeliveredQuestion = useCallback(
    (messageId: string | undefined) => {
      if (messageId) {
        chatRef.current?.errorAssistantMessage(
          messageId,
          "Lost the connection to the AI service, so your response was not delivered. Please try again.",
        );
      }
      activeIdRef.current = null;
      setIsStreaming(false);
    },
    [chatRef],
  );

  /**
   * Stop the prompt that is running.
   *
   * The server settles this with `ai_cancelled`, which is what clears the UI —
   * doing it optimistically here would race a response already on its way.
   * Only when there is no socket to ask do we stop locally, so a dropped
   * connection cannot leave the chat wedged mid-turn with no way out.
   */
  const cancel = useCallback((): boolean => {
    // Whatever the page holds for this turn is refused with it.
    refuseHeldPageRequests();
    const id = inFlightPromptIdRef.current;
    // Nothing is running as far as we know, but the composer is showing a stop
    // button, so something is out of step. Settle locally rather than leaving
    // the user pressing a button that does nothing.
    if (id === null) {
      const streamingId = activeIdRef.current;
      if (streamingId !== null) {
        retireOffers(streamingId);
        chatRef.current?.completeAssistantMessage(streamingId, {
          stopped: true,
        });
        activeIdRef.current = null;
      }
      setIsStreaming(false);
      return false;
    }
    const sent = sendWsMessage({ type: "ai_cancel", id });
    if (!sent) {
      retireOffers(id);
      // Its guides too, as the `ai_cancelled` branch retires them.
      for (const [toolCallId, turnId] of Array.from(
        pendingQuestionsRef.current.entries(),
      )) {
        const call = guidesRef.current.get(toolCallId);
        if (turnId !== id || call === undefined) continue;
        call.retire(shellTourRef.current);
        guidesRef.current.delete(toolCallId);
        pendingQuestionsRef.current.delete(toolCallId);
      }
      // Same reasoning as the `ai_cancelled` branch: settle it, do not fail it.
      if (activeIdRef.current !== id) {
        chatRef.current?.startAssistantMessage(id);
        chatRef.current?.appendAssistantChunk(id, "Stopped.", {
          fromModel: false,
        });
      }
      chatRef.current?.completeAssistantMessage(id, { stopped: true });
      setInFlightPrompt(null);
      activeIdRef.current = null;
      setIsStreaming(false);
    }
    return true;
  }, [sendWsMessage, chatRef, refuseHeldPageRequests, retireOffers]);

  /**
   * The person answered the Studio's question about a call it held -- after
   * a web search, or before a form submit -- or closed it (`null`): run the
   * call again, allowed, or tell the model they said no.
   */
  const answerGatedCall = useCallback(
    (toolCallId: string, answers: AskUserQuestionAnswer[] | null): boolean => {
      const held = gatedCallsRef.current.get(toolCallId);
      if (held === undefined) return false;
      gatedCallsRef.current.delete(toolCallId);
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      pendingQuestionsRef.current.delete(toolCallId);
      const confirmation =
        held.gate === "page-submit"
          ? pageSubmitConfirmationOf(answers)
          : webSearchConfirmationOf(answers);
      if (confirmation.allow) {
        allowedCallsRef.current.add(toolCallId);
        if (held.gate === "page-submit") {
          // As that answer: the action on exactly the element shown, or
          // exactly the requests shown, sent.
          pageReleasesRef.current.set(toolCallId, {
            approval: held.approval,
            allow: true,
          });
        }
        handleServerMessageRef.current?.(held.call);
        return true;
      }
      if (held.gate === "page-submit") {
        // The page drops what it held, and its request fails as an abort.
        refusePageApproval(
          pageRef.current?.interactPage() ?? null,
          held.approval,
        );
      }
      if (messageId !== undefined) {
        chatRef.current?.errorToolCall(messageId, toolCallId);
      }
      const sent = sendWsMessage({
        type: "ai_tool_result",
        toolCallId,
        result: confirmation.result,
        isError: true,
      });
      if (!sent) {
        failUndeliveredQuestion(messageId);
      }
      return true;
    },
    [sendWsMessage, failUndeliveredQuestion, chatRef],
  );

  /**
   * The person answered `request_web_search`'s card (or closed it, `null`):
   * write what they decided, as the Settings panel would, and tell the model.
   */
  const answerWebSearchRequest = useCallback(
    (toolCallId: string, answers: AskUserQuestionAnswer[] | null): boolean => {
      const messageId = webSearchRequestsRef.current.get(toolCallId);
      if (messageId === undefined) return false;
      webSearchRequestsRef.current.delete(toolCallId);
      pendingQuestionsRef.current.delete(toolCallId);
      const outcome = webSearchRequestOutcome(answers);
      const send = (
        toolResult: WebSearchRequestOutcome["result"],
        saveFailed = false,
      ) => {
        const sent = sendWsMessage({
          type: "ai_tool_result",
          toolCallId,
          result: toolResult,
          ...(toolResult.success ? {} : { isError: true }),
        });
        // "Don't turn on" is an answer, not a failure: the row is only red
        // when the person's choice could not be kept.
        if (saveFailed) {
          chatRef.current?.errorToolCall(messageId, toolCallId);
        } else {
          chatRef.current?.completeToolCall(messageId, toolCallId);
        }
        if (!sent) failUndeliveredQuestion(messageId);
      };
      if (outcome.write === null) {
        send(outcome.result);
        return true;
      }
      const system = valSystem?.system;
      const moduleFilePath =
        system === undefined
          ? null
          : settingsModuleFilePath(system.schemaStore.all());
      if (system === undefined || moduleFilePath === null) {
        send({
          success: false,
          error:
            "This project has no settings module to keep the choice in. Answer without web search.",
        });
        return true;
      }
      const source = system.sourceStore.moduleSource(moduleFilePath);
      void writeAIPatch(
        moduleFilePath,
        webSearchSettingOps(outcome.write, hasAssistantSection(source)),
        sessionIdRef.current,
        undefined,
        undefined,
        true,
      ).then((res) =>
        send(
          res.status === "patch-synced"
            ? outcome.result
            : {
                success: false,
                error: `The setting could not be saved: ${res.message}. Answer without web search.`,
              },
          res.status !== "patch-synced",
        ),
      );
      return true;
    },
    [sendWsMessage, failUndeliveredQuestion, chatRef, valSystem, writeAIPatch],
  );

  const answerToolQuestions = useCallback(
    (toolCallId: string, answers: AskUserQuestionAnswer[]) => {
      if (answerWebSearchRequest(toolCallId, answers)) return;
      if (answerGatedCall(toolCallId, answers)) return;
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      pendingQuestionsRef.current.delete(toolCallId);
      const sent = sendWsMessage({
        type: "ai_tool_result",
        toolCallId,
        result: { answers },
      });
      if (!sent) {
        failUndeliveredQuestion(messageId);
      }
    },
    [
      sendWsMessage,
      failUndeliveredQuestion,
      answerGatedCall,
      answerWebSearchRequest,
    ],
  );

  const cancelToolQuestion = useCallback(
    (toolCallId: string) => {
      if (answerWebSearchRequest(toolCallId, null)) return;
      if (answerGatedCall(toolCallId, null)) return;
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      pendingQuestionsRef.current.delete(toolCallId);
      const sent = sendWsMessage({
        type: "ai_tool_result",
        toolCallId,
        result: { error: "User declined to answer the question(s)." },
        isError: true,
      });
      if (!sent) {
        failUndeliveredQuestion(messageId);
      }
    },
    [
      sendWsMessage,
      failUndeliveredQuestion,
      answerGatedCall,
      answerWebSearchRequest,
    ],
  );

  /**
   * Answer a `request_code_mode` card, and move it on.
   *
   * Always as done, never as failed: the call puts a choice in front of the
   * person, and whatever they chose is its answer, which the model reads
   * from `note`. An error here painted the chat's row as failed and counted
   * a fault in the turn's trace every time someone pressed the button.
   */
  const answerCodeModeRequest = useCallback(
    (toolCallId: string, next: CodeModeRequest["state"], note: string) => {
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      const request = codeModeRequestsRef.current.get(toolCallId);
      pendingQuestionsRef.current.delete(toolCallId);
      // Answered: nothing presses it again (it is no longer pending), so it
      // is not kept -- the card shows `moved` from the chat's own state.
      codeModeRequestsRef.current.delete(toolCallId);
      if (messageId === undefined || request === undefined) return;
      const moved: CodeModeRequest = { ...request, state: next };
      chatRef.current?.setCodeModeRequest(messageId, toolCallId, moved);
      // The card as it was left goes with the answer, so the chat opened
      // again draws it the same (`transcriptMessages.ts`).
      const card: z.infer<typeof CodeModeCardResult> = {
        codeModeCard: { state: next, where: request.where },
      };
      const sent = sendWsMessage({
        type: "ai_tool_result",
        toolCallId,
        result: { success: true, note, ...card },
      });
      if (!sent) {
        failUndeliveredQuestion(messageId);
        return;
      }
      chatRef.current?.completeToolCall(messageId, toolCallId);
    },
    [chatRef, sendWsMessage, failUndeliveredQuestion],
  );

  /**
   * The card's button. In a proposal it turns code mode on -- the same call
   * as the `</>` -- and the turn goes on once it is. On the site it opens
   * the `</>` menu, and the turn ends here: the change is made in the
   * proposal chosen, whose Studio opens in code mode.
   */
  const enableCodeMode = useCallback(
    (toolCallId: string) => {
      const messageId = pendingQuestionsRef.current.get(toolCallId);
      const request = codeModeRequestsRef.current.get(toolCallId);
      if (messageId === undefined || request === undefined) return;
      if (
        request.where.kind === "site" &&
        request.where.siteCode &&
        openSiteCodeMode()
      ) {
        answerCodeModeRequest(
          toolCallId,
          "handed-over",
          "The Studio is opening code mode for the site: every change waiting to be published goes with it, and the page reloads there. Tell them to ask again once it has opened, and stop here.",
        );
        return;
      }
      if (request.where.kind === "site") {
        requestCodeModeMenu();
        answerCodeModeRequest(
          toolCallId,
          "handed-over",
          "The person was shown the proposals to open in code mode. The change is made in the one they choose, whose Studio opens with code mode on and this conversation in it, which carries on there by itself. Tell them to choose one, and stop here.",
        );
        return;
      }
      const turning: CodeModeRequest = { ...request, state: "turning-on" };
      codeModeRequestsRef.current.set(toolCallId, turning);
      chatRef.current?.setCodeModeRequest(messageId, toolCallId, turning);
      void turnOnCodeMode().then((refused) => {
        if (refused === null) {
          answerCodeModeRequest(
            toolCallId,
            "on",
            "Code mode is on: everything pending was saved, and you can change the proposal's code now.",
          );
          return;
        }
        // Not answered: the card asks again, and its button is the retry.
        const back: CodeModeRequest = { ...request, state: "asking" };
        codeModeRequestsRef.current.set(toolCallId, back);
        chatRef.current?.setCodeModeRequest(messageId, toolCallId, back);
        toast.error("Code mode could not be turned on", {
          description: refused,
        });
      });
    },
    [chatRef, answerCodeModeRequest],
  );

  const declineCodeMode = useCallback(
    (toolCallId: string) => {
      answerCodeModeRequest(
        toolCallId,
        "declined",
        "The person chose not to turn on code mode now. Do not change code: say what the change would need, and do what content alone can.",
      );
    },
    [answerCodeModeRequest],
  );

  /**
   * An offer card's answer (`OfferCard`): Show me starts the tour, Sketch it
   * together lets the assistant draft; Not now and Just build it are kept,
   * so neither is offered again. `false` when the call is not an offer.
   */
  const answerOffer = useCallback(
    (toolCallId: string, accepted: boolean): boolean => {
      const offer = offersRef.current.take(toolCallId);
      if (offer === undefined) return false;
      pendingQuestionsRef.current.delete(toolCallId);
      const state = accepted ? "accepted" : "declined";
      chatRef.current?.setOffer(offer.messageId, toolCallId, {
        kind: offer.kind,
        text: OFFER_COPY[offer.kind].asked,
        state,
      });
      if (offer.kind === "tour") {
        if (accepted) shellTourRef.current?.start(editingTourNow(offer.step));
        else markTour("dismissed");
      } else if (!accepted) {
        // The chat may have got its id since the card was shown.
        const sessionId = offer.sessionId ?? sessionIdRef.current;
        if (sessionId !== null) justBuildRef.current.add(sessionId);
      }
      const sent = sendWsMessage({
        type: "ai_tool_result",
        toolCallId,
        result: offerResult(offer.kind, state),
      });
      if (!sent) {
        failUndeliveredQuestion(offer.messageId);
        return true;
      }
      chatRef.current?.completeToolCall(offer.messageId, toolCallId);
      return true;
    },
    [sendWsMessage, failUndeliveredQuestion, editingTourNow],
  );

  /** A `show_guide` card's buttons. See `GuideRequestCard`. */
  const guideActions = useMemo<GuideCardActions>(
    () => ({
      start: (toolCallId) => {
        if (answerOffer(toolCallId, true)) return;
        const tour = shellTourRef.current;
        if (tour !== null) guidesRef.current.get(toolCallId)?.start(tour);
      },
      decline: (toolCallId) => {
        if (answerOffer(toolCallId, false)) return;
        guidesRef.current.get(toolCallId)?.decline();
      },
      stop: (toolCallId) => {
        const tour = shellTourRef.current;
        if (tour !== null) guidesRef.current.get(toolCallId)?.stop(tour);
      },
    }),
    [answerOffer],
  );

  // Reject any pending ask_user_question tool calls. ask_user_question sets
  // timeoutMs: null, so the server waits indefinitely for a result — if we
  // navigate away from the session without answering, that conversation would
  // stay blocked forever. Must be called from every session-switch path.
  // No local recovery needed here: both callers clear the messages anyway.
  const rejectPendingQuestions = useCallback(
    (reason: string) => {
      for (const toolCallId of pendingQuestionsRef.current.keys()) {
        sendWsMessage({
          type: "ai_tool_result",
          toolCallId,
          result: { error: reason },
          isError: true,
        });
      }
      refuseHeldPageRequests();
      // A tour the assistant started belongs to that conversation.
      for (const call of guidesRef.current.values()) {
        call.retire(shellTourRef.current);
      }
      guidesRef.current.clear();
      offersRef.current.clear();
      pendingQuestionsRef.current.clear();
      codeModeRequestsRef.current.clear();
      gatedCallsRef.current.clear();
      webSearchRequestsRef.current.clear();
    },
    [sendWsMessage, refuseHeldPageRequests],
  );

  /**
   * Leave the chat on screen while its own turn runs: stop the turn, and stop
   * listening to it.
   *
   * Without this the turn went on with nothing on screen to show it -- the
   * next chat's transcript replaced it -- while this hook still answered its
   * tools. A question or a request for code mode it asked after that was
   * drawn nowhere, and since those wait on the person with no timeout, the
   * content service held the chat for that turn for good: every message
   * written in it afterwards was refused as `session_busy`
   * (`e2e/proposal/chatTurnContinued.spec.ts`).
   *
   * Stopped rather than left running, because a turn nobody can see can
   * still change content. Its prompt is no longer this chat's, so whatever
   * the server still sends for it -- `ai_cancelled` included -- is not drawn
   * into the chat opened next.
   */
  const leaveRunningTurn = useCallback(() => {
    const id = inFlightPromptIdRef.current;
    if (id === null) return;
    sendWsMessage({ type: "ai_cancel", id });
    turnTimer.end(id);
    // Not heard of again here, and it may be the one that builds the site.
    noteSetupEvent({ type: "turn-ended", ok: false }, sessionIdRef.current);
    noteTurnEnded(
      { status: "failed", reason: BUILD_STOPPED },
      sessionIdRef.current,
    );
    ownedPromptIdsRef.current.delete(id);
    setInFlightPrompt(null);
    if (activeIdRef.current === id) activeIdRef.current = null;
    setIsStreaming(false);
  }, [sendWsMessage, turnTimer]);

  const newSession = useCallback(() => {
    leaveRunningTurn();
    rejectPendingQuestions("User started a new session.");
    sessionIdRef.current = null;
    askedTurnsRef.current.reset();
    setCurrentSessionId(null);
    lockModel(null);
    serverMessagesRef.current = [];
    setServerMessages([]);
    setTurnBy(null);
    chatRef.current?.clearMessages();
    reportedSessionRef.current = null;
    onSessionClearedRef.current?.();
  }, [chatRef, rejectPendingQuestions, lockModel, leaveRunningTurn]);

  const getSessions = useCallback(
    async (opts?: {
      limit?: number;
      cursor?: { updatedAt: string; id: string };
    }): Promise<AISession[]> => {
      const res = await aiGetSessions({
        ...opts,
        ...(sharedProposalName !== null
          ? { proposal: sharedProposalName }
          : {}),
      });
      setSessions(res.sessions);
      return res.sessions;
    },
    [aiGetSessions, sharedProposalName],
  );

  const setSessionName = useCallback(
    async (sessionId: string, name: string): Promise<void> => {
      await aiSetSessionName(sessionId, name);
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, name } : s)),
      );
    },
    [aiSetSessionName],
  );

  const loadSession = useCallback(
    async (sessionId: string): Promise<ServerMessage[] | null> => {
      // The chat on screen, picked again while its own turn runs: it is
      // open already. Reading it again would replace the running turn with
      // the transcript the server has so far, which does not have it.
      if (
        sessionId === sessionIdRef.current &&
        inFlightPromptIdRef.current !== null
      ) {
        return null;
      }
      leaveRunningTurn();
      rejectPendingQuestions("User switched to a different session.");
      // Not the chat it is leaving's model: the effect above holds this one
      // to the model it continues on. The same chat opened again keeps its
      // own, since the effect would not run again to put it back.
      if (sessionIdRef.current !== sessionId) lockModel(null);
      sessionIdRef.current = sessionId;
      setCurrentSessionId(sessionId);
      askedTurnsRef.current.reset();
      chatRef.current?.clearMessages();
      setIsLoadingSession(true);
      try {
        const res = await readChat(sessionId);
        chatRef.current?.loadMessages(res.shown);
        takeServerMessages(sessionId, res.messages);
        reportedSessionRef.current = sessionId;
        onSessionBornRef.current?.(sessionId);
        return res.messages;
      } catch (err) {
        Internal.log.debug("Failed to load session messages, clearing:", err);
        sessionIdRef.current = null;
        setCurrentSessionId(null);
        chatRef.current?.clearMessages();
        reportedSessionRef.current = null;
        onSessionClearedRef.current?.();
        return null;
      } finally {
        setIsLoadingSession(false);
      }
    },
    [
      chatRef,
      readChat,
      rejectPendingQuestions,
      takeServerMessages,
      lockModel,
      leaveRunningTurn,
    ],
  );

  /*
   * A proposal's chat is shared, so others may be asking in it: ask the
   * content server to send this socket every turn of the open chat as it is
   * written. A socket that closes loses its watches, so a reconnect asks again.
   */
  useEffect(() => {
    if (currentSessionId === null || !isWsConnected) return;
    const sessionId = currentSessionId;
    // `resume`: this author's own turn in the chat, left running by the tab
    // before a reload, comes back to this one (valbuild/home #449). For a
    // proposal's chat the watch also relays everyone's turns; `steering`:
    // this Studio reads `ai_steer_status` inside `ai_watched`.
    sendWsMessage({
      type: "ai_watch_session",
      sessionId,
      resume: true,
      ...(sharedProposalName !== null ? { steering: true } : {}),
    });
    return () => {
      sendWsMessage({ type: "ai_unwatch_session", sessionId });
      reportWatched(null);
      if (watchedSessionIdRef.current === sessionId) {
        watchedSessionIdRef.current = null;
        setWatchedSessionId(null);
      }
      watchedActiveIdRef.current = null;
      watchedStartedRef.current.clear();
    };
  }, [sharedProposalName, currentSessionId, isWsConnected, sendWsMessage]);

  /*
   * The fallback, for a content server that does not relay chats (it never
   * answers the watch): the open chat is read again every few seconds, and
   * shown again when someone else has added to it. Never while this tab's own
   * question runs (that one is on screen as it streams), and never just for
   * this tab's own messages, which are on screen already with their tool
   * activity, which a reload would drop.
   */
  useEffect(() => {
    if (sharedProposalName === null || currentSessionId === null) return;
    if (watchedSessionId === currentSessionId) return;
    let stopped = false;
    const timer = setInterval(async () => {
      const sid = sessionIdRef.current;
      if (sid === null || inFlightPromptIdRef.current !== null) return;
      // Not from a tab nobody is looking at: the on-page overlay mounts this
      // hook on every page, and a background tab has nobody to show it to.
      if (document.visibilityState !== "visible") return;
      let res: AIMessagesResponse;
      try {
        res = await aiGetSessionMessages(sid);
      } catch (err) {
        // A missed read: the next one tries again.
        Internal.log.debug("Could not read the shared chat again:", err);
        return;
      }
      if (
        stopped ||
        sessionIdRef.current !== sid ||
        inFlightPromptIdRef.current !== null
      ) {
        return;
      }
      if (
        someoneElseAdded(
          serverMessagesRef.current,
          res.messages,
          viewerIdRef.current,
        )
      ) {
        // Only now the transcript: a read every few seconds is for the
        // messages, and most find nothing new.
        const transcript = await aiGetSessionTranscript(sid).catch(
          (err: unknown) => {
            Internal.log.debug("Could not read the chat's transcript:", err);
            return null;
          },
        );
        if (transcript !== null) noteJustBuild(sid, transcript.entries);
        if (stopped || sessionIdRef.current !== sid) return;
        chatRef.current?.loadMessages(
          chatMessagesOf(
            sid,
            transcript,
            res.messages,
            participantOfRef.current,
          ),
        );
      }
      takeServerMessages(sid, res.messages);
    }, SHARED_CHAT_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [
    sharedProposalName,
    currentSessionId,
    watchedSessionId,
    aiGetSessionMessages,
    aiGetSessionTranscript,
    chatRef,
    takeServerMessages,
    noteJustBuild,
  ]);

  /** Everyone in the open chat, and in each listed chat: `together`. */
  const shared = useMemo<SharedChat | null>(() => {
    if (sharedProposalName === null || viewerId === null) return null;
    const ids = new Set<string>([viewerId]);
    const listed = sessions.find((s) => s.id === currentSessionId);
    for (const id of listed?.authorIds ?? []) ids.add(id);
    for (const m of serverMessages) if (m.authorId) ids.add(m.authorId);
    return {
      viewerId,
      people: [...ids].map(participantOf),
      turnBy,
      sessionPeople: Object.fromEntries(
        sessions.map((s) => [s.id, (s.authorIds ?? []).map(participantOf)]),
      ),
    };
  }, [
    sharedProposalName,
    viewerId,
    sessions,
    currentSessionId,
    serverMessages,
    turnBy,
    participantOf,
  ]);

  // Once the assistant is reachable, populate the sessions dropdown and (if an
  // initial session id was passed in, e.g. from ?session= in the URL) load it.
  // Intentional: this runs only once — popstate / URL changes after mount must
  // NOT hijack the user's open chat, so we capture initialSessionId via opts
  // only on the first render.
  //
  // "Reachable" is the socket being up, not the component mounting. The
  // sessions come from the same content server, behind the same project and
  // the same credentials, so until `/ai/initialize` has said yes the request
  // can only fail — and the on-page overlay mounts this hook on every page
  // load, so a project with no `project` configured, or a developer who has
  // not run `val login`, got a 500 from `/ai/sessions` on every page.
  const initialSessionIdRef = useRef(opts?.initialSessionId ?? null);
  const hasLoadedSessionsRef = useRef(false);
  useEffect(() => {
    if (!isChatEnabled || !isWsConnected || hasLoadedSessionsRef.current) {
      return;
    }
    hasLoadedSessionsRef.current = true;
    getSessions({ limit: 1 }).catch(() => {});
    if (initialSessionIdRef.current != null) {
      const loading = loadSession(initialSessionIdRef.current);
      /*
       * A conversation the `</>` menu carried here to code mode carries on by
       * itself, at most once (`continueHandoff.ts`): once code mode is on,
       * and only while the conversation still ends on the request for it.
       */
      const handoff =
        typeof window === "undefined"
          ? null
          : continuationOf(window.location.href);
      if (handoff !== null && !wasContinued(handoff)) {
        void loading.then(async (messages) => {
          if (messages === null) return;
          const proposal = await whenCodeModeOn(CONTINUE_WAIT_MS);
          markContinued(handoff);
          /*
           * Code mode came on this moment, and the project's map is read
           * from this moment: sent now, the turn would go without it, and
           * the model would search the whole site for what it names. This
           * message is the Studio's own, so it waits for the read (within
           * PROJECT_CONTEXT_WAIT_MS); one the person writes never does.
           */
          if (proposal !== null) {
            if (projectContexts.current(proposal.name) === null) {
              projectContexts.refresh(proposal.name);
            }
            await projectContexts.settled(
              proposal.name,
              PROJECT_CONTEXT_WAIT_MS,
            );
          }
          window.history.replaceState(
            window.history.state,
            "",
            withoutContinuation(window.location.href),
          );
          if (proposal === null) return;
          const text = codeModeContinuation(messages, proposal.displayName);
          if (text !== null) chatRef.current?.sendUserMessage(text);
        });
      }
    }
  }, [isChatEnabled, isWsConnected]);

  // Whether the first version's turn may still run (`setupMode.ts`).
  const anyTurnRunning = promptInFlight || turnBy !== null || isStreaming;
  // Asked again as the thread moves: it says whose chat this is.
  const chatThread = useConversationThread();
  useEffect(() => {
    reportSetupTurnRunning(anyTurnRunning, currentSessionId);
  }, [anyTurnRunning, currentSessionId, chatThread]);
  // Lost, and coming back by itself: the setup's window says so. Not before
  // it was ever up, which is the Studio opening.
  const everConnectedRef = useRef(false);
  useEffect(() => {
    if (isWsConnected) everConnectedRef.current = true;
    reportAssistantConnected(isWsConnected || !everConnectedRef.current);
  }, [isWsConnected]);

  return {
    sendMessage,
    /**
     * A chat as it is shown when opened (`readChat`), without opening it: an
     * earlier session of a thread, drawn as it was (`useThreadInChat`).
     */
    readChatMessages,
    steerMessage,
    captureSendContext,
    uploadAiImage,
    isStreaming,
    /**
     * A turn runs in the open chat: this tab's, from the moment it is sent,
     * or someone else's in a proposal's shared chat.
     */
    turnRunning: promptInFlight || turnBy !== null,
    /** Stop the running prompt. False when there is nothing running. */
    cancel,
    isLoadingSession,
    isConnected: isWsConnected,
    authError: aiAuthError,
    newSession,
    sessions,
    currentSessionId,
    getSessions,
    setSessionName,
    loadSession,
    answerToolQuestions,
    cancelToolQuestion,
    /** A `request_code_mode` card's buttons. See `CodeModeRequestCard`. */
    enableCodeMode,
    declineCodeMode,
    guideActions,
    /** In a proposal: who is in the chat, and whose turn runs. */
    shared,
    /**
     * The model the open chat is held to, or null before it has started. Show
     * it instead of the picker's selection while it is set, and do not offer
     * to change it: see `sessionModel`.
     */
    sessionModel,
    /**
     * The checks that run beside the chat in code mode, for `ChecksBar`;
     * `null` elsewhere.
     */
    checks:
      inCodeModeNow && currentProposal !== null
        ? {
            proposalName: currentProposal.name,
            retryPageCheck: () => {
              pageCheck.verify(null);
            },
            pageCheckCanRun: () =>
              !pageCheck.canCheck()
                ? "no-preview"
                : pageCheck.left() > 0
                  ? "yes"
                  : "limited",
            retryChecks: () =>
              scheduleBackgroundChecks(currentProposal.name, {
                client: codeClients.proposals,
                siteSource: codeClients.siteSource,
                snapshot: codeClients.snapshot,
                onTypechecked: proposalCodeChanged,
              }),
          }
        : null,
  };
}

// ---------------------------------------------------------------------------
// A proposal's chat, shared (valbuild/home `docs/technical/proposals.md`,
// "Chats in a proposal")
// ---------------------------------------------------------------------------

type ServerMessage = AIMessagesResponse["messages"][number];

/** What `useAI` gives a surface about a proposal's chat. */
export type SharedChat = {
  viewerId: string;
  /** The viewer, and everyone who started or asked in the open chat. */
  people: ProposalParticipant[];
  /** Who asked the question that is running, when it is not the viewer. */
  turnBy: ProposalParticipant | null;
  /** Who is in each listed chat, by session id. */
  sessionPeople: Record<string, ProposalParticipant[]>;
};

/** How often an open shared chat is read again. */
const SHARED_CHAT_POLL_MS = 4000;

/**
 * How long a resumed turn's events wait for its snapshot (`ai_turn_snapshot`)
 * before they are played without it: a content service from before #450
 * sends none.
 */
const SNAPSHOT_WAIT_MS = 3000;

/**
 * How long an unanswered question from someone else counts as running.
 *
 * The chat is read, not watched, so "running" is a guess: the last message
 * is someone else's question with no answer yet. A question whose asker left
 * mid-turn is never answered, and without this the chat would say they are
 * asking forever, holding back what this person queued. The server refuses a
 * prompt while a turn really runs (`session_busy`), so guessing short costs a
 * refused send, never two turns at once.
 */
const STALE_TURN_MS = 2 * 60 * 1000;
