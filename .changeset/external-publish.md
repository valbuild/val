---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/shared": patch
"@valbuild/ui": patch
---

Publishing writes the edits to an `.external()` record to your store.

- New and changed entries go to the adapter's `put` first, then the rest of the content is committed, then removed entries go to `delete`. A changed entry is therefore live as soon as you publish, before the new version of the site is deployed.
- An entry that content still points at with `s.keyOf()` cannot be removed, and the error says where it is used. One that only the live version still uses is removed when you publish again after the deploy.
- If your store fails, nothing is published and the edits are kept.
- `onPublished` is called with the keys that were written, and separately with those that were removed.
- Entries cannot be changed in a proposal, because publishing them changes the live site at once. Uploading images and files to an external record is not supported yet.
