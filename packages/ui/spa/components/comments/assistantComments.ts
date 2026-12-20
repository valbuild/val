import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import { isSourcePath } from "../../utils/sourcePath";

/**
 * Comments for the assistant: notes a person pins on things in the Studio
 * and sends together, in one message. See
 * `docs/plans/assistant-comments.md`.
 *
 * This file is what a comment IS and how it is written into a message:
 * nothing in it imports React or a store, so the chat, the transcript and
 * the tests read the same functions.
 */

/** The most comments one message takes. Past it, send and go on. */
export const MAX_COMMENTS = 25;
/** The most targets one comment covers. */
export const MAX_TARGETS = 25;
/** A field's value as it was when the comment was made, at most this long. */
export const EXCERPT_CHARS = 120;

/**
 * What a comment is on: a Val address, never a position on the screen. A
 * position is lost the moment the page scrolls; an address is what the
 * assistant needs anyway.
 */
export type CommentTarget =
  | { kind: "module"; module: ModuleFilePath }
  | { kind: "heading"; path: SourcePath; title: string }
  | {
      kind: "field";
      path: SourcePath;
      label: string;
      /** Its value when the comment was made, clipped; null if not text. */
      excerpt: string | null;
    };

export type AssistantComment = {
  /** Per chat, in the order made. Never reused, never renumbered. */
  n: number;
  text: string;
  /** One or more: several things can share one comment. */
  targets: CommentTarget[];
};

/**
 * One string per target, the same for the same address: what a pin
 * subscribes to, and what marks the element on screen
 * (`data-val-comment-target`).
 */
export function commentTargetKey(target: CommentTarget): string {
  switch (target.kind) {
    case "module":
      return `module:${target.module}`;
    case "heading":
      return `heading:${target.path}`;
    case "field":
      return `field:${target.path}`;
  }
}

/** What a target is called in the tray and the comment box. */
export function commentTargetName(target: CommentTarget): string {
  switch (target.kind) {
    case "module":
      return target.module.split("/").pop() ?? target.module;
    case "heading":
      return target.title;
    case "field":
      return target.label;
  }
}

/** Text clipped for an excerpt, with an ellipsis when it was longer. */
export function clipExcerpt(text: string): string {
  // By character, not by UTF-16 unit: cutting an emoji in half leaves a
  // lone surrogate, which a provider's JSON parser refuses -- the whole
  // prompt with it.
  const flat = Array.from(text.replace(/\s+/g, " ").trim());
  return flat.length <= EXCERPT_CHARS
    ? flat.join("")
    : `${flat.slice(0, EXCERPT_CHARS).join("")}…`;
}

// --- In a message -----------------------------------------------------------

const OPEN = "<comments>";
const CLOSE = "</comments>";

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;").replace(/\n/g, "&#10;");
}

function unescape(value: string): string {
  return value
    .replace(/&#10;/g, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function targetLine(target: CommentTarget): string {
  const attribute = (name: string, value: string) =>
    ` ${name}="${escapeAttribute(value)}"`;
  switch (target.kind) {
    case "module":
      return `<on${attribute("module", target.module)}/>`;
    case "heading":
      return `<on${attribute("heading", target.path)}${attribute("title", target.title)}/>`;
    case "field":
      return `<on${attribute("field", target.path)}${attribute("label", target.label)}${
        target.excerpt !== null ? attribute("excerpt", target.excerpt) : ""
      }/>`;
  }
}

/**
 * The comments as the assistant reads them: a block after what the person
 * wrote, in the style of `<picked/>`, which the system prompt explains.
 * Text and attributes are escaped, so a comment cannot close its tag and
 * pass for something else. The server reads the comment numbers from it
 * too, which is why it is text: a batch steered into a running turn carries
 * only text.
 *
 * ```
 * <comments>
 * <comment n="1">
 * <on field="/content/home.val.ts?p=title" label="Title" excerpt="Build better websites"/>
 * Shorter, and say what we do
 * </comment>
 * </comments>
 * ```
 */
export function commentsBlock(comments: readonly AssistantComment[]): string {
  const body = comments.map(
    (comment) =>
      `<comment n="${comment.n}">\n${comment.targets
        .map((target) => `${targetLine(target)}\n`)
        .join("")}${escapeText(comment.text)}\n</comment>`,
  );
  return `${OPEN}\n${body.join("\n")}\n${CLOSE}`;
}

const COMMENT =
  /<comment n="(\d+)">\n((?:<on [^>]*\/>\n)*)([\s\S]*?)\n<\/comment>/g;
const ATTRIBUTE = /(\w+)="([^"]*)"/g;

/** A module's file, with no path inside it. */
export function isModuleFilePath(value: string): value is ModuleFilePath {
  return isSourcePath(value) && !value.includes(Internal.ModuleFilePathSep);
}

function parseTarget(line: string): CommentTarget | null {
  const attributes = new Map<string, string>();
  for (const match of line.matchAll(ATTRIBUTE)) {
    attributes.set(match[1], unescape(match[2]));
  }
  const module = attributes.get("module");
  if (module !== undefined) {
    return isModuleFilePath(module) ? { kind: "module", module } : null;
  }
  const heading = attributes.get("heading");
  if (heading !== undefined) {
    return isSourcePath(heading)
      ? { kind: "heading", path: heading, title: attributes.get("title") ?? "" }
      : null;
  }
  const field = attributes.get("field");
  if (field !== undefined) {
    return isSourcePath(field)
      ? {
          kind: "field",
          path: field,
          label: attributes.get("label") ?? "",
          excerpt: attributes.get("excerpt") ?? null,
        }
      : null;
  }
  return null;
}

/**
 * The comments in a block {@link commentsBlock} wrote; null if it is not one.
 * It never writes one without a comment, so text that only looks like it is
 * someone's own, and stays.
 */
export function commentsOfBlock(text: string): AssistantComment[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(OPEN) || !trimmed.endsWith(CLOSE)) return null;
  const comments: AssistantComment[] = [];
  for (const match of trimmed.matchAll(COMMENT)) {
    const targets = match[2]
      .split("\n")
      .filter((line) => line !== "")
      .map(parseTarget)
      .filter((target): target is CommentTarget => target !== null);
    comments.push({ n: Number(match[1]), text: unescape(match[3]), targets });
  }
  return comments.length === 0 ? null : comments;
}

/**
 * A stored user message, without its comments block, and the comments it
 * carried: what the chat shows after a reload. The block is a text block of
 * its own when the Studio sent it; a string message is searched for it,
 * after a blank line.
 */
export function withoutComments<B extends { type: string; text?: string }>(
  content: string | B[],
): { content: string | B[]; comments: AssistantComment[] } {
  if (typeof content === "string") {
    const at = content.lastIndexOf(`\n\n${OPEN}\n`);
    const start = at === -1 ? (content.startsWith(`${OPEN}\n`) ? 0 : -1) : at;
    if (start === -1) return { content, comments: [] };
    const comments = commentsOfBlock(content.slice(start));
    if (comments === null) return { content, comments: [] };
    return { content: content.slice(0, start), comments };
  }
  const comments: AssistantComment[] = [];
  const kept = content.filter((block) => {
    if (block.type !== "text" || block.text === undefined) return true;
    const found = commentsOfBlock(block.text);
    if (found === null) return true;
    comments.push(...found);
    return false;
  });
  return { content: kept, comments };
}
