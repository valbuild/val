---
"@valbuild/tanstack-build": patch
"@valbuild/shared": patch
"@valbuild/ui": patch
---

The Studio's page check no longer reports a change to server-only code as shown in a quick preview. A quick preview runs the last build's server, so a changed `createServerFn` handler (or any module only the server bundles) is not on it. The builder now says which changed files those are (`serverOnly` on `buildUserApp`, given `changedFrom`), and the page check says the change needs a Build instead of asking the model to judge a page it is not on.
