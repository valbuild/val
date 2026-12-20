---
"@valbuild/mcp": minor
---

The MCP endpoint now accepts an access token only for its own project. A token's `val_project` claim has to match the app's `project` (from `val.config` or `VAL_PROJECT`). A token for another project, or one with no project, is refused with `invalid_token`.

Before, the endpoint checked only the token's audience, which is the endpoint's address. Anyone could create a Val Build project, set its address to a site that wasn't theirs, and get tokens that site would accept. Val Build's authorization server now puts the project in every token it signs for an app, so no change is needed in your app.
