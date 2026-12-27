import { tanStackSegmentsOfRoutePath } from "@valbuild/core";
import { getPatternFromModuleFilePath } from "@valbuild/shared/internal";

/**
 * What the assistant is doing, in the words of someone who asked for a site
 * and has never seen its files: `src/routes/menu.tsx` is "the Menu page".
 * Used by the setup's log (`setupLog.ts`), and only there: the chat's own
 * tool rows name the tool and the file, for whoever wants to know.
 */

/** A call, as it is shown: while it runs, and once it is done. */
export type CallWords = {
  /** Calls of one group in a row are one line, counted. */
  group: "read" | "write" | "check" | "look" | "other";
  /** While it runs, without the "…": "Writing the Menu page". */
  doing: string;
  /** Once done: "Wrote the Menu page". `null`: it is not told of again. */
  done: string | null;
};

const READING: readonly string[] = [
  "get_all_schema",
  "get_source",
  "get_source_path_from_route",
  "get_record_keys",
  "get_current_context",
  "get_patches",
  "count_entries",
  "empty_at_path",
  "search_content",
  "list_files",
  "search_code",
  "definition",
  "find_references",
  "type_at",
  "list_sketchpads",
  "read_sketchpad",
];
const CHECKING: readonly string[] = [
  "validate_content",
  "typecheck",
  "typecheck_status",
  "lint",
  "format_files",
  "verify",
  "read_page_log",
];
const LOOKING: readonly string[] = [
  "read_page",
  "screenshot_page",
  "interact_page",
];
const QUESTIONS: readonly string[] = [
  "ask_user_question",
  "request_code_mode",
  "request_web_search",
];
/** Nothing a person needs to hear of: the plan has lines of its own. */
const HIDDEN: readonly string[] = [
  "report_build_steps",
  "set_session_name",
  "build_status",
  "cancel_build",
  "wait",
  "navigate_to",
  "highlight_sketchpad_blocks",
  "clear_sketchpad_highlights",
  "show_compare_view",
  "show_guide",
  // The page check's own, between it and the assistant.
  "report",
  "message_main",
  "message_verifier",
];

/**
 * A tool call in words; `null` for one that is not shown. `paths` are the
 * files or the module it is about, when it says.
 */
export function callWords(
  name: string,
  paths: readonly string[],
): CallWords | null {
  if (HIDDEN.includes(name)) return null;
  if (name === "read_file") {
    const what = paths.length > 0 ? pathsWords(paths) : "the site";
    return { group: "read", doing: `Reading ${what}`, done: `Read ${what}` };
  }
  if (READING.includes(name)) {
    return {
      group: "read",
      doing: "Looking through the site",
      done: "Looked through the site",
    };
  }
  if (CHECKING.includes(name)) {
    return {
      group: "check",
      doing: "Checking the work",
      done: "Checked the work",
    };
  }
  if (LOOKING.includes(name)) {
    return {
      group: "look",
      doing: "Looking at the page",
      done: "Looked at the page",
    };
  }
  if (QUESTIONS.includes(name)) {
    return {
      group: "other",
      doing: "The assistant has a question for you in the chat",
      done: null,
    };
  }
  switch (name) {
    case "write_files":
    case "edit_file":
    case "create_patch":
    case "duplicate_source": {
      const what = paths.length > 0 ? pathsWords(paths) : "the site";
      return {
        group: "write",
        doing: `Writing ${what}`,
        done: `Wrote ${what}`,
      };
    }
    case "create_sketchpad":
    case "write_sketchpad":
      return {
        group: "other",
        doing: "Writing down the plan",
        done: "Wrote down the plan",
      };
    case "remove_image_gallery_entry":
      return {
        group: "other",
        doing: "Tidying the pictures",
        done: "Tidied the pictures",
      };
    case "add_session_image_to_gallery":
    case "convert_session_image":
      return {
        group: "other",
        doing: "Adding your picture",
        done: "Added your picture",
      };
    case "web_search":
      return {
        group: "other",
        doing: "Searching the web",
        done: "Searched the web",
      };
    case "build_proposal":
    case "quick_preview":
      return {
        group: "other",
        doing: "Updating the preview",
        done: "Updated the preview",
      };
    default:
      // A tool this Studio does not know, or one with nothing to say of
      // itself: something is happening, and that much is true.
      return {
        group: "other",
        doing: "Working on the site",
        done: "Worked on the site",
      };
  }
}

/** The paths a call is about, from its arguments. */
export function callPaths(args: unknown): string[] {
  if (typeof args !== "object" || args === null) return [];
  for (const key of ["path", "module_file_path"]) {
    const value: unknown = Reflect.get(args, key);
    if (typeof value === "string" && value !== "") return [value];
  }
  const files: unknown = Reflect.get(args, "files");
  if (!Array.isArray(files)) {
    // `write_files`: path to the file's text, or to `null` to delete it.
    return typeof files === "object" && files !== null
      ? Object.keys(files)
      : [];
  }
  return files.flatMap((file): string[] => {
    const path: unknown =
      typeof file === "object" && file !== null
        ? Reflect.get(file, "path")
        : undefined;
    return typeof path === "string" ? [path] : [];
  });
}

/** Several files in words: the first, and how many more things. */
function pathsWords(paths: readonly string[]): string {
  const names = [...new Set(paths.map(pathWords))];
  return names.length === 1
    ? names[0]
    : `${names[0]} and ${names.length - 1} more`;
}

/** One file in words. */
export function pathWords(path: string): string {
  // A path inside a module (`/content/menu.val.ts?p="title"`) is the module.
  const file = `/${path.split("?")[0].replace(/^\/+/, "")}`;
  const parts = file.split("/").filter((part) => part !== "");
  const base = parts[parts.length - 1] ?? "";
  if (/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(base)) {
    return "the packages";
  }
  if (/\.(css|scss)$/.test(base)) return "the styles";
  if (/\.(png|jpe?g|webp|svg|gif|avif|mp4)$/i.test(base)) return "a picture";
  const page = pageWords(file);
  if (page !== null) return page;
  const name = base.replace(/(\.val)?\.[a-z]+$/i, "");
  if (parts.includes("components") || parts.includes("sections")) {
    const words = humanize(name === "index" ? (parts.at(-2) ?? "") : name);
    return words === "" ? "a section" : `the ${words} section`;
  }
  if (/\.val\.(ts|tsx|js|jsx|json)$/.test(base)) {
    const words = humanize(name === "index" ? (parts.at(-2) ?? "") : name);
    return words === "" ? "the content" : `the ${words} content`;
  }
  return "the site's code";
}

/** A route's file as the page it is; `null` for a file that is no page. */
function pageWords(file: string): string | null {
  const tanstack = file.match(/^(?:\/src)?\/routes(\/.+)$/);
  const next = file.match(/^(?:\/src)?\/app(\/.+)$/);
  if (tanstack !== null) {
    const route = tanstack[1].replace(/(\.val)?\.(ts|tsx|js|jsx|json)$/, "");
    if (/(^|[/.])api([/.]|$)/.test(route)) return "the site's code";
    const segments = tanStackSegmentsOfRoutePath(route);
    const last = route.split(/[/.]/).at(-1) ?? "";
    // No address of its own, and not the front page: the frame around pages.
    if (segments.length === 0 && last !== "index") return "the site's frame";
    return routeWords(segments);
  }
  if (next !== null) {
    if (next[1].startsWith("/api/")) return "the site's code";
    const base = file.split("/").at(-1) ?? "";
    if (/^layout\./.test(base)) return "the site's frame";
    if (!/^page\./.test(base)) return null;
    const pattern = getPatternFromModuleFilePath(
      file.replace(/^\/src/, "").replace(/\/page\.[a-z.]+$/, "/page.val.ts"),
      "/app",
    );
    return routeWords(pattern.split("/").filter((part) => part !== ""));
  }
  return null;
}

function routeWords(segments: readonly string[]): string {
  const named = segments.filter((segment) => !segment.startsWith("["));
  const last = named.at(-1);
  if (last === undefined) {
    // Only parameters: `/[slug]` is every page's. A language, or a part the
    // address may leave out (`{-$locale}`), is the front page's still.
    return segments.every((segment) =>
      /^\[\[(?!\.)|^\[(locale|lang|language)\]$/i.test(segment),
    )
      ? "the front page"
      : "the pages";
  }
  // `/posts/[slug]` is every post's page.
  const many = segments.at(-1)?.startsWith("[") === true;
  return `the ${humanize(last)} ${many ? "pages" : "page"}`;
}

/** `wedding-cakes`, `WeddingCakes`: "Wedding cakes". */
function humanize(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[-_.\s]+/)
    .filter((word) => word !== "")
    .map((word) => (/^[A-Z]+$/.test(word) ? word : word.toLowerCase()))
    .join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The longest sentence shown: it is one line, cut where it ends. */
const SENTENCE_MAX = 140;

/**
 * The first sentence of what the assistant said, once it is whole: `null`
 * while it is still being written. `ended`: there is no more to come.
 * Markdown's marks are dropped, and so is text that is only marks or code.
 */
export function firstSentence(text: string, ended: boolean): string | null {
  const start = text.trimStart();
  if (start.startsWith("```")) return null;
  const line = start.split("\n", 1)[0];
  const lineEnded = ended || line.length < start.length;
  // Ends at a full stop with a space after it: "3.5 hours" is one sentence.
  const stop = line.match(/^.*?[.!?…:](?=["”')*_]*(\s|$))["”')*_]*/);
  // What ends the text so far may still go on: "Menu: fr" after "Menu:".
  const whole =
    stop !== null && (stop[0].length < line.length || lineEnded)
      ? stop[0]
      : lineEnded
        ? line
        : null;
  if (whole === null) return null;
  const plain = whole
    .replace(/^[#>\-*\s]+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]+/g, "")
    .replace(/:$/, ".")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(plain)) return null;
  return plain.length <= SENTENCE_MAX
    ? plain
    : `${plain.slice(0, SENTENCE_MAX - 1).trimEnd()}…`;
}
