import type { Meta, StoryObj } from "@storybook/react";
import {
  initVal,
  Internal,
  type Json,
  type ModuleFilePath,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import type { ValClient } from "@valbuild/shared/internal";
import { useEffect, useMemo, useState } from "react";
import { AIChat } from "../../AIChat";
import { Module } from "../../Module";
import { ValProvider } from "../../ValProvider";
import { ValRouter } from "../../ValRouter";
import type { Themes } from "../../ValThemeProvider";
import { createStorySystem } from "../../../stores/react/storySystem";
import { ValSystemProvider } from "../../../stores/react/SystemContext";
import { PhonePaneBar } from "../../shell/workspace/PhonePaneBar";
import type { CommentTarget } from "../assistantComments";
import { CommentMode } from "../CommentMode";
import { CommentCountBadge } from "../CommentTray";
import {
  CommentsProvider,
  createComments,
  type Comments,
} from "../CommentsContext";
import { createCommentStore } from "../commentStore";

/**
 * Comment mode in the real editor and the real chat: `Module` renders the
 * fields and the heading as the Studio does, `CommentMode` is the one the
 * shell mounts, and the composer is `AIChat`. Click a field or the heading
 * to comment on it; Alt-click to use it; Shift-click to add more to the
 * comment you are writing; Esc to stop. See `docs/plans/assistant-comments.md`.
 *
 * Nothing is sent anywhere: "Send" logs what the assistant would get.
 */

const { s, c } = initVal();
const MODULE = "/app/page.val.ts" as ModuleFilePath;

const pageModule = c.define(
  MODULE,
  s.object({
    title: s.string(),
    description: s.string().describe("Shown in search results"),
    hero: s.object({
      heading: s.string(),
      cta: s.string(),
    }),
  }),
  {
    title: "Build better websites",
    description:
      "Val is a Git-based CMS for developers. Content lives in your repository as TypeScript.",
    hero: { heading: "Content next to your code", cta: "Get started" },
  },
);

function storeData() {
  const schema = Internal.getSchema(pageModule);
  const source = Internal.getSource(pageModule);
  const schemas: Record<ModuleFilePath, SerializedSchema> = {};
  const sources: Record<ModuleFilePath, Json> = {};
  if (schema && source !== undefined) {
    schemas[MODULE] = schema["executeSerialize"]();
    sources[MODULE] = source;
  }
  return { schemas, sources };
}

function createMockClient(): ValClient {
  return (() =>
    Promise.resolve({
      status: 200,
      json: {
        schemas: {},
        sources: {},
        profiles: [],
        patches: [],
        commits: [],
        deployments: [],
        config: { project: "storybook-comments" },
      },
    })) as unknown as ValClient;
}

const field = (
  path: string,
  label: string,
  excerpt: string,
): CommentTarget => ({
  kind: "field",
  path: Internal.joinModuleFilePathAndModulePath(
    MODULE,
    Internal.patchPathToModulePath(path.split(".")),
  ),
  label,
  excerpt,
});

function Harness({
  mode,
  drafts,
  phone,
}: {
  mode: boolean;
  drafts: boolean;
  /** One pane at a time, with the phone's pane bar, as the shell does it. */
  phone: boolean;
}) {
  const [pane, setPane] = useState<"content" | "chat">("content");
  const system = useMemo(() => createStorySystem(storeData()), []);
  const client = useMemo(() => createMockClient(), []);
  const [theme, setTheme] = useState<Themes | null>("dark");
  const comments = useMemo<Comments>(() => {
    const store = createCommentStore(null, "story");
    if (drafts) {
      store.add("Shorter, and say what we do", [
        field("title", "Title", "Build better websites"),
      ]);
      store.add("Make these two sound like one voice", [
        field("hero.heading", "Heading", "Content next to your code"),
        field("hero.cta", "Cta", "Get started"),
      ]);
    }
    const comments = createComments(store);
    comments.mode.set(mode);
    return comments;
  }, [mode, drafts]);
  // As the shell does: turning the mode on from the composer goes back.
  useEffect(
    () =>
      comments.mode.subscribe(() => {
        if (comments.mode.get()) setPane("content");
      }),
    [comments],
  );
  const root: SourcePath = Internal.joinModuleFilePathAndModulePath(
    MODULE,
    Internal.patchPathToModulePath([]),
  );
  return (
    <ValSystemProvider system={system}>
      <ValRouter>
        <ValProvider
          client={client}
          config={null}
          dispatchValEvents={false}
          theme={theme}
          setTheme={setTheme}
        >
          <CommentsProvider value={comments}>
            <CommentMode
              phone={phone}
              onOpenAssistant={() => setPane("chat")}
            />
            <div className="flex h-screen bg-bg-canvas text-fg-primary">
              <div
                className={
                  phone
                    ? pane === "content"
                      ? "min-w-0 flex-1 overflow-y-auto p-3 pb-40"
                      : "hidden"
                    : "min-w-0 flex-1 overflow-y-auto p-6"
                }
              >
                <ValSystemProvider system={system}>
                  <Module path={root} showModuleGalleryChild={null} />
                </ValSystemProvider>
              </div>
              <div
                className={
                  phone
                    ? pane === "chat"
                      ? "min-w-0 flex-1 pb-20"
                      : "hidden"
                    : "w-[400px] shrink-0 border-l border-border-primary"
                }
              >
                <AIChat
                  className="h-full"
                  isConnected
                  authError={false}
                  mode="http"
                  onSendMessage={(content, attachments, context) => {
                    console.log("sent", {
                      content,
                      comments: context?.comments ?? comments.store.take(),
                    });
                    return true;
                  }}
                />
              </div>
            </div>
            {phone && (
              <PhonePaneBar
                panes={[
                  { pane: "content", onShow: () => setPane("content") },
                  {
                    pane: "chat",
                    onShow: () => setPane("chat"),
                    badge: <CommentCountBadge />,
                  },
                ]}
                shown={pane}
                fullScreen={false}
                onFullScreenChange={() => undefined}
              />
            )}
          </CommentsProvider>
        </ValProvider>
      </ValRouter>
    </ValSystemProvider>
  );
}

const meta: Meta<typeof Harness> = {
  title: "Comments/In the editor",
  component: Harness,
  parameters: { layout: "fullscreen" },
  args: { mode: true, drafts: true, phone: false },
};
export default meta;
type Story = StoryObj<typeof Harness>;

/** Comment mode on, two comments in the tray. */
export const Commenting: Story = {};

/** Mode off: the pins of the drafts stay, the tray stays. */
export const OffWithDrafts: Story = { args: { mode: false } };

/** Nothing yet: press the comment button beside the paperclip. */
export const NothingYet: Story = { args: { mode: false, drafts: false } };

/** A phone: the violet bar above the pane bar, the box as a sheet. */
export const Phone: Story = {
  args: { phone: true },
  parameters: { viewport: { defaultViewport: "mobile1" } },
};

/** A phone, mode off: long-press a field's label to start. */
export const PhoneOff: Story = {
  args: { phone: true, mode: false },
  parameters: { viewport: { defaultViewport: "mobile1" } },
};
