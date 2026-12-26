import {
  CODE_READ_TOOLS,
  failure,
  toAnswer,
  type ToolAnswer,
} from "@valbuild/shared/codeTools";
import type { AITool } from "./useAIWebSocket";
import { CONVERT_SESSION_IMAGE_TOOL } from "../utils/convertSessionImage";
import { SHOW_GUIDE_TOOL } from "../components/shell/assistantGuide";
import { SKETCHPAD_TOOLS } from "../components/sketchpad/sketchpadTools";
import {
  INTERACT_PAGE_TOOL,
  READ_PAGE_LOG_TOOL,
  READ_PAGE_TOOL,
} from "./pageTools";
import {
  assistantCodeTools,
  QUICK_PREVIEW_TOOL,
  REQUEST_CODE_MODE_TOOL,
} from "../proposals/proposalCode";
import { MESSAGE_VERIFIER_TOOL, VERIFY_TOOL } from "../proposals/pageCheck";
import { withWebSearchWaits } from "./webSearchGate";
import { RUN_CHECKS_TOOL } from "../components/checks/runChecksTool";
import { REPORT_BUILD_STEPS_TOOL } from "./setupMode";
import { OFFER_SKETCHPAD_TOOL, START_TOUR_TOOL } from "./onboardingOffers";
import { type WebSearchAsk, withWebSearchRequest } from "./webSearchSetting";

/*
 * The assistant's content tools, as the model is told them: a module of their
 * own so what a turn offers can be built, read and tested without `useAI`
 * around it. The tools are run in `useAI.ts`.
 */

const GET_ALL_SCHEMA_TOOL: AITool = {
  name: "get_all_schema",
  description:
    "Get all val schemas — returns the complete schema definitions for all val modules. " +
    "In a very large project the answer can be cut, naming the modules left out: ask for those with module_file_paths.",
  parameters: {
    type: "object",
    properties: {
      module_file_paths: {
        type: "array",
        items: { type: "string" },
        description:
          "Only these modules' schemas, e.g. ['/content/homepage.val.ts']. Without it, every module's.",
      },
    },
    required: [],
  },
};
const GET_SOURCE_TOOL: AITool = {
  name: "get_source",
  description:
    "Get the current source content of a Val module by its file path. " +
    "The 'module_file_path' must exactly match one of the keys returned by get_all_schema.",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description:
          "The Val module file path, e.g. '/content/homepage.val.ts'. Can be obtained from the keys of get_all_schema.",
      },
      path: {
        type: "array",
        items: { type: "string" },
        description:
          "Only the value at this path in the module, as create_patch's path, e.g. ['posts', '3']. Use it to read part of a module too big to read whole.",
      },
    },
    required: ["module_file_path"],
  },
};
const SEARCH_CONTENT_TOOL: AITool = {
  name: "search_content",
  description:
    "Search content — accepts a query and returns matching content items. Returns { results, total } where total is the number of matches found. Use offset to page through results if total exceeds the returned results count.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "The search query" },
      limit: {
        type: "number",
        description: "Max results to return (default 50)",
      },
      offset: {
        type: "number",
        description: "Number of results to skip for pagination (default 0)",
      },
    },
    required: ["query"],
  },
};
const VALIDATE_CONTENT_TOOL: AITool = {
  name: "validate_content",
  description:
    "Get all current validation errors — returns a list of modules with their validation errors, grouped by module path",
  parameters: {
    type: "object",
    properties: {},
    required: [],
  },
};
const CREATE_PATCH_TOOL: AITool = {
  name: "create_patch",
  description: `Create a Val patch — applies JSON Patch operations to a Val module.
    Supports string, number, boolean, null, object, array, date (ISO 8601), image, file, and richtext fields.
    Supported ops: 'replace', 'add', 'remove'.
    The 'path' must be a JSON Pointer AS AN ARRAY: (e.g. ['title'], ['items', '0', 'name']).
    NOTE: If it is a record, the key might be a url ('/foo/bar'), in this case it should be represented as ['foo/bar'] in the path array, not ['foo', 'bar'].

    The 'module_file_path' must exactly match a key returned by get_all_schema.
    After applying a patch, always call validate_content to check for validation errors and fix them if found.
    If you cannot, ask user for clarification instead of reverting content.

    Example replacing a title:
    {"patch":[{"op":"replace","path":["/blogs/blog-10","title"],"value":"Test"}]}

    SESSION-UPLOADED FILES (images / files the user attached in the chat):
    Wherever you would normally write an image/file source, write a "session key" object instead:
      { "key": "<image_key from [Attached images]>", "filePath": "/public/val/images/foo.png", "_type": "ai_session_file", "_tag": "image" }
    Use "_tag": "image" for image fields and image-typed richtext img nodes; "_tag": "file" for s.file() fields.
    Optional: "alt" (string) and "hotspot" ({x,y} 0–1) inside the session key — image only.
    "filePath" is where the file should be saved on disk (must start with the module's file directory, e.g. /public/val/images/...).

    Image field example:
    {"patch":[{"op":"replace","path":["hero"],"value":{"key":"abc","filePath":"/public/val/images/hero.png","_type":"ai_session_file","_tag":"image","alt":"Our team"}}]}

    File field example:
    {"patch":[{"op":"replace","path":["brochure"],"value":{"key":"abc","filePath":"/public/val/files/brochure.pdf","_type":"ai_session_file","_tag":"file"}}]}

    Richtext inline image example (richtext schema must have options.img enabled):
    {"patch":[{"op":"add","path":["body","0","children","2"],"value":{"tag":"img","src":{"key":"abc","filePath":"/public/val/images/inline.png","_type":"ai_session_file","_tag":"image"}}}]}

    Multiple session keys can appear in a single patch.
    For images-gallery modules (s.imagedir()) you must use add_session_image_to_gallery instead — galleries don't fit this pattern.
    `,
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description:
          "The Val module file path, e.g. '/content/homepage.val.ts'",
      },
      patch: {
        type: "array",
        description:
          "Array of patch operations, except that path is array of strings. Each item: { op, path, value? }. Use a session-key object as the value for image/file/richtext-inline-img — see the tool description.",
        items: {
          type: "object",
          properties: {
            op: { type: "string", enum: ["replace", "add", "remove"] },
            path: { type: "array", items: { type: "string" } },
            value: {},
          },
          required: ["op", "path"],
        },
      },
    },
    required: ["module_file_path", "patch"],
  },
};
const IMAGE_KEY_DESCRIPTION =
  "The exact image_key string shown in the user's [Attached images] list in their message. " +
  "Do NOT use any internal vision-system file id (e.g. 'file-...' or 'image-N') — " +
  "only use the key string from that list verbatim.";
const HOTSPOT_DESCRIPTION =
  "Optional focal point in the image (numbers between 0 and 1). Provide only if the user asked for a specific crop/focal point.";
const ADD_SESSION_IMAGE_TO_GALLERY_TOOL: AITool = {
  name: "add_session_image_to_gallery",
  description:
    "Use when the user wants a session-uploaded image added to an images gallery (a module defined with s.imagedir(), where each entry's key is the file path and the value is the image's metadata).",
  parameters: {
    type: "object",
    properties: {
      image_key: { type: "string", description: IMAGE_KEY_DESCRIPTION },
      module_file_path: {
        type: "string",
        description:
          "The images-gallery module file path, e.g. '/content/media.val.ts'.",
      },
      file_path: {
        type: "string",
        description:
          "Where the image file should live on disk. This is also used as the entry key in the gallery.",
      },
      alt: { type: "string", description: "Optional alt text." },
      hotspot: {
        type: "object",
        description: HOTSPOT_DESCRIPTION,
        properties: {
          x: { type: "number" },
          y: { type: "number" },
        },
        required: ["x", "y"],
      },
    },
    required: ["image_key", "module_file_path", "file_path"],
  },
};
const REMOVE_IMAGE_GALLERY_ENTRY_TOOL: AITool = {
  name: "remove_image_gallery_entry",
  description:
    "Remove an existing image entry from an images gallery (a module defined with s.imagedir()). " +
    "The system records the deletion as a 'file' patch op with value: null and removes the corresponding gallery record entry.",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description:
          "The images-gallery module file path, e.g. '/content/media.val.ts'.",
      },
      file_path: {
        type: "string",
        description:
          "The exact entry key in the gallery (the image's file path or remote ref). Use get_source on the gallery module to list available keys.",
      },
    },
    required: ["module_file_path", "file_path"],
  },
};
const NAVIGATE_TO_TOOL: AITool = {
  name: "navigate_to",
  description:
    "Navigate the user's view to a specific location in the content tree. " +
    "Use ONLY when the user explicitly asks to be shown or navigated to something, " +
    "or immediately after creating/modifying content when navigating there is clearly the expected next step. " +
    "Do NOT call this tool during normal information gathering." +
    "AVOIDING USING THIS TOOL IF USER IS NOT ON A BROWSER PATHNAME THAT STARTS WITH /val",
  parameters: {
    type: "object",
    properties: {
      source_path: {
        type: "string",
        description:
          "The SourcePath to navigate to. " +
          "Format: '/path/to/file.val.ts' for a module root, or '/path/to/file.val.ts?p=key.\"subkey\"' for a specific field. " +
          'String keys in the ModulePath are JSON-quoted (e.g. "title"), array indices are plain numbers (e.g. 0).',
      },
    },
    required: ["source_path"],
  },
};
const GET_CURRENT_CONTEXT_TOOL: AITool = {
  name: "get_current_context",
  description:
    "Get the current context: logged-in author, date/time, the val source path the user is viewing, and the browser pathname. " +
    "If the browser is on a page tracked by val (a Next.js app-router route), the matching source path is included.",
  parameters: {
    type: "object",
    properties: {},
    required: [],
  },
};
const GET_PATCHES_TOOL: AITool = {
  name: "get_patches",
  description:
    "List pending (unpublished) patches — changes that have been made but not yet published. " +
    "Returns patches sorted by date descending (newest first), paginated. " +
    "Each patch includes the module it affects, when it was made, and the author's name and email if available. " +
    "Use this to answer questions like 'what changed recently', 'who made changes', or 'what is waiting to be published'.",
  parameters: {
    type: "object",
    properties: {
      limit: {
        type: "number",
        description: "Max patches to return (default 20)",
      },
      offset: {
        type: "number",
        description: "Number of patches to skip for pagination (default 0)",
      },
    },
    required: [],
  },
};
const GET_SOURCE_PATH_FROM_ROUTE_TOOL: AITool = {
  name: "get_source_path_from_route",
  description:
    "Given a URL pathname (e.g. '/blogs/blog-1'), find the val module and source path " +
    "that contains the content for that page. Only works for Next.js app router pages. " +
    "Returns moduleFilePath (use with get_source) and sourcePath (use with navigate_to or create_patch).",
  parameters: {
    type: "object",
    properties: {
      pathname: {
        type: "string",
        description: "The URL pathname, e.g. '/blogs/blog-1' or '/'",
      },
    },
    required: ["pathname"],
  },
};
const SET_SESSION_NAME_TOOL: AITool = {
  name: "set_session_name",
  description:
    "Give the current chat session a short, descriptive name once the topic is clear. " +
    "Call this exactly once per session, early in the conversation when the topic becomes clear. " +
    "Max 5 words, plain language (e.g. 'Update homepage hero text').",
  parameters: {
    type: "object",
    properties: {
      name: {
        type: "string",
        description: "Short session name, max 60 characters",
      },
    },
    required: ["name"],
  },
};
/**
 * The Studio tools the content server may run itself (valbuild/home#455,
 * `ai_prompt.serverTools`): those that need nothing of this tab. Run there,
 * they go on while the tab reloads, and cost no round trip to it. A server
 * that does not run one sends it here as before, and it is run here.
 *
 * The code tools that only read (valbuild/home#460) run there with this
 * Studio's own code (`runCodeReadTool`, `@valbuild/shared/codeTools`), and
 * only in a proposal of the project: on the site they are still run here.
 */
export const SERVER_TOOLS: readonly string[] = [
  "set_session_name",
  ...CODE_READ_TOOLS,
];

const SHOW_COMPARE_VIEW_TOOL: AITool = {
  name: "show_compare_view",
  description:
    "Navigate the user to the compare view to show pending changes (patches that have not yet been published). " +
    "Use when the user wants to review, inspect, or compare their unpublished changes.",
  parameters: {
    type: "object",
    properties: {},
    required: [],
  },
};
const ASK_USER_QUESTION_TOOL: AITool = {
  name: "ask_user_question",
  description:
    "Ask the user 1-4 structured clarification questions at once and wait for their answers. " +
    "Use ONLY when the request is ambiguous and a small set of concrete options would resolve it. " +
    "Prefer this over open-ended follow-up text. Group related clarifications into one call rather than asking sequentially. " +
    "Each question is single-select by default; set multiSelect: true on a question to let the user pick multiple options. " +
    "Each question may set defaults (indices of options to pre-select). The user can also type a free-text 'Other' answer per question. " +
    "Returns { answers: Array<{ question: string; selectedOptions: number[]; customAnswer: string | null }> } in the same order as the input questions. " +
    "selectedOptions holds the indices of options the user kept selected (length 0 or 1 for single-select; 0..N for multi-select). " +
    "customAnswer is the user's free-text 'Other' input for that question (null if they didn't type one). " +
    "The user may also cancel: in that case the tool result is an error and you should follow up in plain text instead.",
  parameters: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        description:
          "1-4 questions to ask the user, all shown together in a single card.",
        items: {
          type: "object",
          properties: {
            question: {
              type: "string",
              description:
                "The full question shown to the user. One sentence, plain language.",
            },
            header: {
              type: "string",
              description:
                "Optional short label (1-4 words) shown above the question, e.g. 'Which page?'",
            },
            options: {
              type: "array",
              description: "2-4 distinct answer options.",
              items: {
                type: "object",
                properties: {
                  label: {
                    type: "string",
                    description: "Short button label (max ~40 chars)",
                  },
                  description: {
                    type: "string",
                    description: "Optional one-line elaboration",
                  },
                },
                required: ["label"],
              },
            },
            multiSelect: {
              type: "boolean",
              description:
                "If true, the user can select multiple options for this question. Defaults to false (single-select).",
            },
            defaults: {
              type: "array",
              description:
                "Optional indices of options to pre-select. For single-select questions only the first entry is honored. Out-of-range indices are ignored.",
              items: { type: "number" },
            },
          },
          required: ["question", "options"],
        },
      },
    },
    required: ["questions"],
  },
  // The tool blocks on user interaction — disable the server-side default
  // 30s timeout so the call doesn't get aborted while the user is deciding.
  timeoutMs: null,
};

const PATH_ARRAY_DESCRIPTION =
  "JSON Pointer AS AN ARRAY (e.g. ['posts', 'blog-1'] or ['items', '0', 'title']). " +
  "Array indices are numeric strings. Record keys that contain slashes stay as a single segment, e.g. ['/foo/bar'].";
const DUPLICATE_SOURCE_TOOL: AITool = {
  name: "duplicate_source",
  description:
    "Duplicate the value at 'source_path' to 'destination_path' within the same Val module. " +
    "Use the op rule: if the destination's parent is an array or record, the patch uses 'add' (creating a new entry); " +
    "if the destination's parent is an object, the patch uses 'replace'; if destination_path is empty, replaces the whole module. " +
    "PREFER this tool over empty_at_path when there is an existing similar entry to copy — copying preserves nested structure, " +
    "optional fields, and image references correctly, while emptying often produces nulls the model would have to fill in. " +
    "For richtext destinations or images-gallery destinations, use create_patch or add_session_image_to_gallery instead.",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description: "The Val module file path, e.g. '/content/blog.val.ts'.",
      },
      source_path: {
        type: "array",
        items: { type: "string" },
        description:
          "Path within the module to read FROM. " + PATH_ARRAY_DESCRIPTION,
      },
      destination_path: {
        type: "array",
        items: { type: "string" },
        description:
          "Path within the SAME module to write TO. " + PATH_ARRAY_DESCRIPTION,
      },
    },
    required: ["module_file_path", "source_path", "destination_path"],
  },
};
const EMPTY_AT_PATH_TOOL: AITool = {
  name: "empty_at_path",
  description:
    "Create an empty value (built from the schema via emptyOf) at 'destination_path' in a Val module. " +
    "Same op rule as duplicate_source (array/record parent → 'add', object parent → 'replace', empty path → 'replace'). " +
    "Use this ONLY when there is no good donor to duplicate from — duplicate_source is almost always better when something similar exists, " +
    "because empty values for optional fields become null and image/file fields become null (which then need a follow-up upload). " +
    "For richtext destinations or images-gallery destinations, use create_patch or add_session_image_to_gallery instead.",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description: "The Val module file path, e.g. '/content/blog.val.ts'.",
      },
      destination_path: {
        type: "array",
        items: { type: "string" },
        description:
          "Path within the module to write to. " + PATH_ARRAY_DESCRIPTION,
      },
    },
    required: ["module_file_path", "destination_path"],
  },
};
const COUNT_ENTRIES_TOOL: AITool = {
  name: "count_entries",
  description:
    "Count the entries of the value at 'path' in a Val module — record or gallery keys, object keys, array indices, or richtext top-level blocks. " +
    "Use this before paging through a large record/array or to answer 'how many X are there?' without pulling the entire module. " +
    "Returns { kind: 'array' | 'record' | 'object' | 'gallery' | 'richtext', count: number }. " +
    "Fails for anything that is not a container - primitives, and image/file/union values (which are objects at runtime but hold no entries).",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description: "The Val module file path, e.g. '/content/blog.val.ts'.",
      },
      path: {
        type: "array",
        items: { type: "string" },
        description:
          "Path within the module pointing at the collection to count. " +
          "Pass [] for the module root. " +
          PATH_ARRAY_DESCRIPTION,
      },
    },
    required: ["module_file_path", "path"],
  },
};
const GET_RECORD_KEYS_TOOL: AITool = {
  name: "get_record_keys",
  description:
    "List the keys of the record (or object) at 'path' in a Val module, with pagination. " +
    "Use this to enumerate entries without pulling their contents — e.g. to find which slug to operate on next. " +
    "Returns { kind: 'record' | 'object', keys: string[], total: number }. " +
    "Fails on arrays, primitives, richtext and galleries - use count_entries for array/richtext sizes and get_source to read a gallery.",
  parameters: {
    type: "object",
    properties: {
      module_file_path: {
        type: "string",
        description: "The Val module file path, e.g. '/content/blog.val.ts'.",
      },
      path: {
        type: "array",
        items: { type: "string" },
        description:
          "Path within the module pointing at the record/object. " +
          "Pass [] for the module root. " +
          PATH_ARRAY_DESCRIPTION,
      },
      limit: {
        type: "number",
        description: "Max keys to return (default 100).",
      },
      offset: {
        type: "number",
        description: "Number of keys to skip for pagination (default 0).",
      },
    },
    required: ["module_file_path", "path"],
  },
};
export const ALL_TOOLS: AITool[] = [
  GET_ALL_SCHEMA_TOOL,
  GET_SOURCE_TOOL,
  SEARCH_CONTENT_TOOL,
  VALIDATE_CONTENT_TOOL,
  CREATE_PATCH_TOOL,
  ADD_SESSION_IMAGE_TO_GALLERY_TOOL,
  CONVERT_SESSION_IMAGE_TOOL,
  REMOVE_IMAGE_GALLERY_ENTRY_TOOL,
  NAVIGATE_TO_TOOL,
  GET_CURRENT_CONTEXT_TOOL,
  GET_PATCHES_TOOL,
  GET_SOURCE_PATH_FROM_ROUTE_TOOL,
  SET_SESSION_NAME_TOOL,
  SHOW_COMPARE_VIEW_TOOL,
  ASK_USER_QUESTION_TOOL,
  DUPLICATE_SOURCE_TOOL,
  EMPTY_AT_PATH_TOOL,
  COUNT_ENTRIES_TOOL,
  GET_RECORD_KEYS_TOOL,
];

/** What decides the tools a turn offers: see {@link assistantTools}. */
export type AssistantToolsInput = {
  /** `show_guide`: only in the Studio's shell, where there is a tour to run it in. */
  guides: boolean;
  /** Sketchpads: the Studio can show one, and its server has them. */
  sketchpads: boolean;
  /** The page in the Studio's preview. Without `screenshot_page` for now: see `SCREENSHOT_PAGE_TOOL`. */
  page: boolean;
  /** A hosted Studio: the code tools, and asking for code mode. */
  hosted: boolean;
  /** In a proposal, where a quick preview is shown in its preview. */
  inProposal: boolean;
  /** A page check reads that preview after this turn, in code mode. */
  pageCheck: boolean;
  /** The project's web search is on: a gated tool waits as long as a question. */
  webSearch: boolean;
  /** The project's web search setting: undecided adds `request_web_search`. */
  webSearchSetting: WebSearchAsk;
  /** The first version of a new site is being built: `report_build_steps`. */
  setupBuild?: boolean;
  /** The editing tour can be shown: `start_tour`. */
  tour?: boolean;
};

/**
 * The tools a prompt offers the model: what `useAI` sends with it, and what a
 * call in that turn is held against ({@link createOfferedTools}).
 */
export function assistantTools(input: AssistantToolsInput): AITool[] {
  return withWebSearchRequest(
    withWebSearchWaits(
      [
        ...ALL_TOOLS,
        ...(input.guides ? [SHOW_GUIDE_TOOL] : []),
        ...(input.sketchpads ? [OFFER_SKETCHPAD_TOOL, ...SKETCHPAD_TOOLS] : []),
        ...(input.tour === true ? [START_TOUR_TOOL] : []),
        ...(input.page
          ? [READ_PAGE_TOOL, READ_PAGE_LOG_TOOL, INTERACT_PAGE_TOOL]
          : []),
        ...(input.hosted
          ? [...assistantCodeTools(), REQUEST_CODE_MODE_TOOL]
          : []),
        ...(input.hosted && input.inProposal
          ? [QUICK_PREVIEW_TOOL, RUN_CHECKS_TOOL]
          : []),
        ...(input.pageCheck ? [VERIFY_TOOL, MESSAGE_VERIFIER_TOOL] : []),
        ...(input.setupBuild === true ? [REPORT_BUILD_STEPS_TOOL] : []),
      ],
      input.webSearch,
    ),
    input.webSearchSetting,
  );
}

/** How many prompts' tools are kept: far more than one chat has in flight. */
const KEPT_PROMPTS = 50;

/**
 * The tools each prompt this tab sent offered, by prompt id, and the answer
 * to a call in that turn to a tool it did not offer. A model can name a tool
 * it was never given -- an eval saw `create_patch` in a turn that offered
 * only the code tools -- and the Studio runs every tool it knows by name, so
 * without this it would run something nobody offered.
 *
 * Never refused: a tool the server may run itself (`SERVER_TOOLS`), which a
 * server that does not run it sends here as before; and any call in a prompt
 * this tab has no record of -- one sent before a reload, or by another tab --
 * where there is nothing to hold it against.
 */
export function createOfferedTools() {
  const offered = new Map<string, readonly string[]>();
  return {
    offer(promptId: string, tools: readonly { name: string }[]): void {
      offered.set(
        promptId,
        tools.map((tool) => tool.name),
      );
      while (offered.size > KEPT_PROMPTS) {
        const oldest = offered.keys().next().value;
        if (oldest === undefined) break;
        offered.delete(oldest);
      }
    },
    refusal(promptId: string, name: string): ToolAnswer | null {
      const names = offered.get(promptId);
      if (names === undefined) return null;
      if (names.includes(name) || SERVER_TOOLS.includes(name)) return null;
      return toAnswer(
        failure(
          "unknown-tool",
          `${name} is not one of the tools offered in this turn, so nothing was run. Use the tools that are offered: ${names.join(", ")}.`,
          { details: { offered: [...names] } },
        ),
      );
    },
  };
}
