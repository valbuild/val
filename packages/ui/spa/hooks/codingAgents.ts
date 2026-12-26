import { DEFAULT_APP_HOST } from "@valbuild/core";

/**
 * How a person connects a coding agent of their own to Val Build: the MCP
 * server of their account, where it signs in as them (home's
 * `docs/features/admin-mcp.md`). One server for every site, so the site is
 * named in the first message and not in the setup.
 *
 * The way without a terminal first, and the terminal's under it. Each is the
 * vendor's own and moves with it; checked in December 2026 against:
 *
 * - Claude: claude.com/docs/connectors/custom/add-unlisted, and
 *   code.claude.com/docs/en/mcp ("Use MCP servers from claude.ai": a
 *   connector is in Claude Code as well). `claude mcp add` in 2.1.355.
 * - Codex: developers.openai.com/codex/mcp (the app, the IDE extension and
 *   the CLI share one configuration). `codex mcp add` in 0.179.0, which
 *   starts the sign-in itself.
 * - Cursor: cursor.com/docs/mcp and cursor.com/docs/mcp/install-links.
 */
export const VAL_BUILD_MCP_URL = `${DEFAULT_APP_HOST}/mcp`;

/** Not `val`: `npm create @valbuild` has people use that for the local site. */
export const VAL_BUILD_MCP_NAME = "val-build";

export type CodingAgentId = "claude-code" | "codex" | "cursor" | "other";

export type CodingAgent = {
  id: CodingAgentId;
  name: string;
  /** Connecting it, in the agent's own app. */
  connect: {
    title: string;
    /** Straight to where it is done. */
    open: { label: string; href: string } | null;
    how: string;
    /** What the app asks for, to copy; `null` when the link carries it. */
    address: string | null;
    then: string;
  };
  /** The same without the app. */
  otherwise: { title: string; code: string; then: string } | null;
  /** Where the message to start with goes. */
  start: string;
  docs: { label: string; href: string } | null;
};

const CURSOR_SERVER = { url: VAL_BUILD_MCP_URL };
const IN_A_TERMINAL = "Or in a terminal";
const BROWSER_OPENS = "Your browser opens. Sign in to Val Build.";

export const CODING_AGENTS: readonly CodingAgent[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    connect: {
      title: "Add Val Build to Claude",
      open: {
        label: "Open Claude's connectors",
        href: "https://claude.ai/customize/connectors",
      },
      how: "Press Add, then Add custom connector, and paste this address:",
      address: VAL_BUILD_MCP_URL,
      then: "Connect it and sign in to Val Build. Claude Code has it too, signed in with the same account. On a Team or Enterprise plan, an owner adds it.",
    },
    otherwise: {
      title: IN_A_TERMINAL,
      // For every folder (`--scope user`): the site is not in one here.
      code: [
        `claude mcp add --transport http --scope user ${VAL_BUILD_MCP_NAME} ${VAL_BUILD_MCP_URL}`,
        `claude mcp login ${VAL_BUILD_MCP_NAME}`,
      ].join("\n"),
      then: BROWSER_OPENS,
    },
    start: "Start Claude Code and paste this",
    docs: {
      label: "Claude Code's guide",
      href: "https://code.claude.com/docs/en/mcp",
    },
  },
  {
    id: "codex",
    name: "Codex",
    connect: {
      title: "Add Val Build to Codex",
      open: null,
      how: `In the ChatGPT desktop app, open Settings, then MCP servers, and press Add server. Choose Streamable HTTP, name it ${VAL_BUILD_MCP_NAME}, and paste this address:`,
      address: VAL_BUILD_MCP_URL,
      then: "Save and restart. Then press Authenticate and sign in to Val Build.",
    },
    otherwise: {
      title: IN_A_TERMINAL,
      code: `codex mcp add ${VAL_BUILD_MCP_NAME} --url ${VAL_BUILD_MCP_URL}`,
      then: BROWSER_OPENS,
    },
    start: "Start Codex and paste this",
    docs: {
      label: "Codex's guide",
      href: "https://developers.openai.com/codex/mcp",
    },
  },
  {
    id: "cursor",
    name: "Cursor",
    connect: {
      title: "Add Val Build to Cursor",
      open: {
        label: "Add to Cursor",
        // The server as JSON, in base64, and that as a query parameter.
        href: `cursor://anysphere.cursor-deeplink/mcp/install?name=${VAL_BUILD_MCP_NAME}&config=${encodeURIComponent(
          btoa(JSON.stringify(CURSOR_SERVER)),
        )}`,
      },
      how: "Cursor opens and asks whether to add it. Sign in to Val Build when it asks.",
      address: null,
      then: "",
    },
    otherwise: {
      title: "Or in Cursor's settings file",
      code: JSON.stringify(
        { mcpServers: { [VAL_BUILD_MCP_NAME]: CURSOR_SERVER } },
        null,
        2,
      ),
      then: "Put it in ~/.cursor/mcp.json, for all your projects.",
    },
    start: "Ask Cursor's agent this",
    docs: { label: "Cursor's guide", href: "https://cursor.com/docs/mcp" },
  },
  {
    id: "other",
    name: "Other",
    connect: {
      title: "Add Val Build to your agent",
      open: null,
      how: "Look for MCP servers or connectors in its settings, and add a remote server (HTTP) with this address:",
      address: VAL_BUILD_MCP_URL,
      then: "Sign in to Val Build when it asks.",
    },
    otherwise: null,
    start: "Ask your agent this",
    docs: null,
  },
];

/**
 * The first message to the agent. A site's address, a proposal's too, is
 * enough for it to find the project (`find_project`).
 */
export function firstMessageToAgent(siteUrl: string): string {
  return `Use Val Build to work on my site: ${siteUrl}`;
}

/** Both steps as text, for a phone: they are done on a computer. */
export function agentStepsAsText(agent: CodingAgent, siteUrl: string): string {
  const { connect, otherwise } = agent;
  return [
    `1. ${connect.title}`,
    ...(connect.open !== null
      ? [`${connect.open.label}: ${connect.open.href}`]
      : []),
    connect.how,
    ...(connect.address !== null ? [connect.address] : []),
    ...(connect.then !== "" ? [connect.then] : []),
    ...(otherwise !== null
      ? ["", `${otherwise.title}:`, otherwise.code, otherwise.then]
      : []),
    "",
    `2. ${agent.start}:`,
    firstMessageToAgent(siteUrl),
  ].join("\n");
}
