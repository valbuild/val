import { useCallback, useEffect, useMemo, useRef } from "react";
import { Internal } from "@valbuild/core";
import type { PlatformCheckResultJson } from "@valbuild/shared/internal";
import { useAIContext, useAIModelSelection, useClient } from "../ValProvider";
import { useGetDirectFileUploadSettings } from "../ValFieldProvider";
import type { AIServerMessage } from "../../hooks/useAIWebSocket";
import { createCodeClients } from "../../proposals/codeClients";
import { randomUUID } from "../../utils/randomUUID";
import { readImageFromFile } from "../../utils/readImage";
import { uploadSessionImage } from "../../utils/uploadSessionImage";
import {
  DIAGNOSE_MAX_ITERATIONS,
  DIAGNOSE_SYSTEM_PROMPT,
  DIAGNOSE_TOOLS,
  diagnosisPrompt,
  gatherDiagnosisContext,
  runDiagnoseTool,
  type DiagnosisReport,
  type DiagnosisWhere,
} from "./diagnose";
import {
  diagnosisIsAbout,
  diagnosisKey,
  diagnosisOf,
  diagnosisRanAgain,
  diagnosisSessionOf,
  rememberDiagnosisSession,
  setDiagnosis,
  type DiagnosisStep,
} from "./diagnosisStore";
import { platformRunClient, runChecksOnPlatform } from "./platformRun";

/** A diagnosis that never answers is stopped: it reads, and runs one check. */
export const DIAGNOSIS_DEADLINE_MS = 10 * 60_000;

export type DiagnoseInput = {
  where: DiagnosisWhere;
  result: PlatformCheckResultJson;
  /** In a proposal: the check's latest result on the site. */
  onSite: PlatformCheckResultJson | null | undefined;
  /** Where the failure's screenshot is served, when one is kept. */
  screenshotUrl: string | null;
};

export type Diagnoser = {
  /** Whether a diagnosis can start: the assistant is connected and has a model. */
  available: boolean;
  diagnose: (input: DiagnoseInput) => void;
};

/**
 * Diagnose with AI, as a hidden session on the assistant's socket
 * (`diagnose.ts`): its prompts are its own, its tools are answered here, and
 * what it comes to goes into the diagnosis store, where every surface that
 * shows the failure reads it.
 */
export function useDiagnosis(): Diagnoser {
  const client = useClient();
  const { sendWsMessage, subscribeToWsMessages, isWsConnected } =
    useAIContext();
  const { selected: model } = useAIModelSelection();
  const getUploadSettings = useGetDirectFileUploadSettings();
  const codeClients = useMemo(
    () => createCodeClients({ api: "/api/val", seq: () => null }),
    [],
  );
  const live = useRef({
    client,
    sendWsMessage,
    model,
    getUploadSettings,
  });
  live.current = { client, sendWsMessage, model, getUploadSettings };

  /** The diagnoses running from this tab, by prompt id. */
  const running = useRef(
    new Map<
      string,
      {
        key: string;
        sessionId: string;
        input: DiagnoseInput;
        done: DiagnosisStep[];
        report: DiagnosisReport | null;
        ranAgain: boolean;
        runs: { count: number };
        screenshotKey: Promise<string | null> | null;
        deadline: ReturnType<typeof setTimeout>;
        /** The prompt went out: until then there is nothing to cancel. */
        sent: boolean;
      }
    >(),
  );

  const finish = useCallback(
    (
      promptId: string,
      failure: { message: string; details?: string } | null,
    ) => {
      const entry = running.current.get(promptId);
      if (entry === undefined) return;
      running.current.delete(promptId);
      clearTimeout(entry.deadline);
      if (entry.report !== null) {
        setDiagnosis(entry.key, {
          status: "done",
          report: entry.report,
          sessionId: entry.sessionId,
          ranAgain: entry.ranAgain,
        });
        return;
      }
      setDiagnosis(
        entry.key,
        failure !== null
          ? { status: "failed", ...failure }
          : {
              status: "failed",
              message: "The assistant ended without a diagnosis.",
            },
      );
    },
    [],
  );

  const diagnose = useCallback(
    (input: DiagnoseInput) => {
      const key = diagnosisKey(input.where, input.result.name);
      if (diagnosisOf(key).status === "running") return;
      diagnosisIsAbout(key, input.result.id);
      const now = live.current;
      if (now.model === null) {
        setDiagnosis(key, {
          status: "failed",
          message:
            "No AI key is set up for this project, so the assistant cannot diagnose. Add one in Val Build's project settings.",
        });
        return;
      }
      const model = now.model;
      setDiagnosis(key, { status: "running", done: [], now: "read" });
      const earlier = diagnosisSessionOf(key);
      const sessionId = earlier?.sessionId ?? randomUUID();
      const promptId = randomUUID();
      const project = {
        proposal:
          input.where.kind === "proposal" ? { name: input.where.name } : null,
        client: codeClients.proposals,
        siteSource: codeClients.siteSource,
      };
      // Kept from the start, so leaving while it reads stops it too.
      const entry = {
        key,
        sessionId,
        input,
        done: [] as DiagnosisStep[],
        report: null,
        ranAgain: false,
        runs: { count: 0 },
        screenshotKey: null,
        sent: false,
        deadline: setTimeout(() => {
          if (entry.sent)
            live.current.sendWsMessage({ type: "ai_cancel", id: promptId });
          finish(promptId, {
            message:
              "The diagnosis took longer than 10 minutes and was stopped. Try again.",
          });
        }, DIAGNOSIS_DEADLINE_MS),
      };
      running.current.set(promptId, entry);
      const contextRead = gatherDiagnosisContext({
        where: input.where,
        result: input.result,
        onSite: input.onSite,
        again: earlier?.applied === true,
        project,
      });
      const send = (context: Awaited<typeof contextRead>) => {
        // Stopped meanwhile: nobody listens for an answer.
        if (!running.current.has(promptId)) return;
        entry.done = ["read"];
        setDiagnosis(key, {
          status: "running",
          done: entry.done,
          now: "think",
        });
        const sent = live.current.sendWsMessage({
          type: "ai_prompt",
          id: promptId,
          sessionId,
          hidden: true,
          maxIterations: DIAGNOSE_MAX_ITERATIONS,
          ...(input.where.kind === "proposal"
            ? { proposal: input.where.name }
            : {}),
          message: diagnosisPrompt(context),
          agents: [
            {
              id: "diagnose-check",
              model,
              systemPrompt: DIAGNOSE_SYSTEM_PROMPT,
              tools: DIAGNOSE_TOOLS,
            },
          ],
        });
        if (!sent) {
          finish(promptId, {
            message:
              "Val Build's AI service could not be reached, so nothing was diagnosed. Try again.",
          });
          return;
        }
        entry.sent = true;
        rememberDiagnosisSession(key, sessionId);
      };
      contextRead.then(send).catch((error: unknown) =>
        finish(promptId, {
          message:
            "What the diagnosis needs could not be read, so nothing was diagnosed. Try again.",
          details: error instanceof Error ? error.message : String(error),
        }),
      );
    },
    [codeClients, finish],
  );

  useEffect(() => {
    const handler = (message: AIServerMessage) => {
      if (!("id" in message)) return;
      const entry = running.current.get(message.id);
      if (entry === undefined) return;
      const promptId = message.id;
      if (message.type === "ai_tool_call") {
        const { input } = entry;
        void runDiagnoseTool(
          message.name,
          message.arguments,
          {
            where: input.where,
            checkName: input.result.name,
            project: {
              proposal:
                input.where.kind === "proposal"
                  ? { name: input.where.name }
                  : null,
              client: codeClients.proposals,
              siteSource: codeClients.siteSource,
            },
            screenshot: () => {
              entry.screenshotKey ??= screenshotIntoSession(
                input.screenshotUrl,
                entry.sessionId,
                input.where,
                live.current.getUploadSettings,
              );
              return entry.screenshotKey;
            },
            runCheck: () =>
              runChecksOnPlatform(
                platformRunClient(live.current.client),
                { names: [input.result.name], again: true },
                { stopped: () => !running.current.has(promptId) },
              ).then((outcome) => {
                if (outcome.status === "answered")
                  for (const run of outcome.suite.results)
                    if (run.name === input.result.name)
                      diagnosisRanAgain(entry.key, run.id);
                return outcome;
              }),
            onRunStarted: () => {
              entry.ranAgain = true;
              setDiagnosis(entry.key, {
                status: "running",
                done: entry.done,
                now: "run-again",
              });
            },
            onReport: (report) => {
              entry.report = report;
            },
          },
          entry.runs,
        ).then(({ result, isError, images }) => {
          if (message.name === "run_check" && running.current.has(promptId)) {
            entry.done = [...entry.done, "run-again"];
            setDiagnosis(entry.key, {
              status: "running",
              done: entry.done,
              now: "think",
            });
          }
          live.current.sendWsMessage({
            type: "ai_tool_result",
            toolCallId: message.toolCallId,
            result,
            ...(isError ? { isError: true } : {}),
            ...(images !== undefined ? { images } : {}),
          });
        });
      } else if (message.type === "ai_response") {
        finish(promptId, null);
      } else if (message.type === "ai_error") {
        Internal.log.debug("A diagnosis failed:", message.message);
        finish(promptId, {
          message:
            message.code === "session_busy"
              ? "Someone else's question is running in this conversation. Try again when it has finished."
              : "The AI service did not finish the diagnosis. Try again.",
          details: message.message,
        });
      } else if (message.type === "ai_cancelled") {
        finish(promptId, { message: "The diagnosis was stopped." });
      }
    };
    return subscribeToWsMessages(handler);
  }, [subscribeToWsMessages, codeClients, finish]);

  // Leaving: a diagnosis running is stopped, and says so.
  useEffect(
    () => () => {
      for (const promptId of [...running.current.keys()]) {
        if (running.current.get(promptId)?.sent === true)
          live.current.sendWsMessage({ type: "ai_cancel", id: promptId });
        finish(promptId, { message: "The diagnosis was stopped." });
      }
    },
    [finish],
  );

  return useMemo(
    () => ({ available: isWsConnected && model !== null, diagnose }),
    [isWsConnected, model, diagnose],
  );
}

/** The failure's screenshot, put into the diagnosis's session; `null` when none is kept. */
async function screenshotIntoSession(
  url: string | null,
  sessionId: string,
  where: DiagnosisWhere,
  getUploadSettings: ReturnType<typeof useGetDirectFileUploadSettings>,
): Promise<string | null> {
  if (url === null) return null;
  const res = await fetch(url);
  if (res.status === 410 || res.status === 404) return null;
  if (!res.ok) throw new Error(`the screenshot answered ${res.status}`);
  const blob = await res.blob();
  const file = new File([blob], "screenshot.png", {
    type: blob.type || "image/png",
  });
  const [image, settings] = await Promise.all([
    readImageFromFile(file),
    getUploadSettings(),
  ]);
  if (settings.status === "error") throw new Error(settings.error);
  const { contentBaseUrl, contentAuthNonce } = settings.data;
  if (!contentBaseUrl) {
    throw new Error("the content host is not configured");
  }
  const { key } = await uploadSessionImage({
    contentBaseUrl,
    contentAuthNonce: contentAuthNonce ?? null,
    sessionId,
    proposal: where.kind === "proposal" ? where.name : null,
    body: file,
    width: image.width || 0,
    height: image.height || 0,
    mimeType: image.mimeType || file.type,
  });
  return key;
}
