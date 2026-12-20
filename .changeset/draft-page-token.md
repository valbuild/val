---
"@valbuild/server": minor
"@valbuild/tanstack": minor
"@valbuild/mcp": patch
---

An agent can now read a page of your TanStack Start site with its drafts.

admin.val.build's MCP has a new tool, `view_draft_page`. It reads a page of your site as it will look once the pending changes are published, so an agent can check an edit it just made. Val Build fetches the page with a five-minute, read-only token signed for your project, and gives the agent only the page's text. The token never reaches the agent.

Your site shows the drafts for that token when:

- it runs this version of `@valbuild/tanstack`, in proxy mode (with an API key);
- it knows its own project: `project` in `val.config`, or `VAL_PROJECT`.

A page read this way answers `cache-control: private, no-store`, so no cache keeps it, and `x-val-draft: shown` once the drafts were read (`x-val-draft: failed` when they could not be, and the page fell back to the published content). A token for another project, another site or another Val Build is ignored, and the page is the published one. Nothing changes for visitors or editors.

Next.js sites are not supported yet: a server component cannot set the response header that says the drafts were shown.

`@valbuild/mcp` now checks access tokens with the same code, moved to `@valbuild/server` (`verifyValBuildToken`). Its behaviour is unchanged.
