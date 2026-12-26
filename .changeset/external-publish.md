---
"@valbuild/core": patch
"@valbuild/mcp": patch
"@valbuild/react": patch
"@valbuild/next": patch
"@valbuild/tanstack": patch
"@valbuild/server": patch
"@valbuild/shared": patch
"@valbuild/ui": patch
---

Publishing writes the edits to an `.external()` record to your store.

- New and changed entries go to the adapter's `put` first, then the rest of the content is committed, then removed entries go to `delete`. A changed entry is therefore live as soon as you publish, before the new version of the site is deployed.
- An entry that content still points at with `s.keyOf()` is not removed, and you are told where it is used. On a deployed site that publish is refused as a whole. In local development the rest is saved, and only the removal stays unpublished. One that only the live version still uses is removed when you publish again after the deploy.
- If your store fails, nothing is published and the edits are kept.
- `onPublished` is called with the keys that were written, and separately with those that were removed.
- Entries cannot be changed in a proposal, because publishing them changes the live site at once. Uploading images and files to an external record is not supported yet.
- In local development, a store that cannot be reached does not stop the rest from being saved: its edits stay unpublished, and you are told. Content that points at an entry the store did not get is not saved either.
- The MCP tools do not read or change external records yet. They say so and name the store, and `search_content` leaves them out.
- `fetchVal`, `fetchValKey` and the paging readers take an `s.view()` of an external record.
