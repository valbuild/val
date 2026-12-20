---
"@valbuild/mcp": minor
"@valbuild/server": minor
"@valbuild/shared": patch
"@valbuild/ui": patch
---

MCP: agents can change an app's code, not only its content. On a project on Val Build, the app's MCP endpoint now has the code tools the Studio's assistant has:

- `create_proposal` opens a proposal for one piece of work, named by the agent ("New gallery page"), and `proposal_status` says where it is.
- `list_files`, `read_file` and `search_code` read the app's code.
- `write_files` and `edit_file` change it, and `build_proposal` builds it on Val Build.

Code only ever changes in a proposal, never on the site, and an agent never publishes it: a person reviews and publishes the proposal from the Studio or admin.val.build. The writes and the build run at the proposal's own address, which admin.val.build's `call_app_tool` reaches with `proposal: "<name>"`. Writes need the `val:write` scope.

Also fixed: at a proposal's address, the MCP endpoint now acts in that proposal. Before, a content edit made through it went to the site's pending changes.

For other hosts, `@valbuild/server` exports `createValProposalsApi`: the proposals API as a verified person, through the same code the Studio's `/proposals-api` route uses.
