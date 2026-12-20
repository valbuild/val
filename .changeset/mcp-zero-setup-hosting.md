---
"@valbuild/mcp": minor
"@valbuild/tanstack": minor
"@valbuild/next": minor
---

The MCP endpoint works on Val's hosting with no setup. Before, a site deployed there with no variables answered `POST /api/mcp` with a 500 ("this MCP endpoint has no `oauth` config") and `/.well-known/oauth-protected-resource` with a 404, until somebody set `VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`.

`initValMcp` now finds its OAuth settings itself, the first of these that answers:

1. `oauth` passed to `initValMcp`;
2. `VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`, both set;
3. on Val's hosting: Val's authorization server (`VAL_BUILD_URL`, else `https://admin.val.build`), and `/api/mcp` at the address the request came to, so the project's own address, its custom domains and its proposal addresses all work. Either variable still wins for its half. Pass `path` to `initValMcp` if the endpoint is mounted somewhere else.

Local development is unchanged: with none of these the endpoint serves local filesystem mode without auth.

You no longer need to read the two variables in your app and pass them as `oauth`. Code that still does keeps working.

New: `VAL_MCP=off` turns the endpoint off. `/api/mcp` and the protected-resource document then answer 404 with the header `Val-Mcp: off`, so Val Build can tell a site that turned MCP off from one that is missing the route.
