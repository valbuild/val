---
"@valbuild/cli": minor
"@valbuild/tanstack-build": patch
---

`val publish` stops at the first thing that is wrong, and says how to fix it:

- **An install that does not match `package.json` stops the publish first**, before anything is validated, typechecked or built, naming each dependency that changed and the install command to run. Switching to an update's branch without `pnpm install` used to surface as type errors and a build of the old versions.
- **Type errors stop the publish**, and the typecheck now runs before the dependency layer and the site are built rather than after. `--no-typecheck` publishes without the check.
- **`val publish --fix`** repairs what `val validate --fix` repairs, then validates. When it changes files it stops, so they can be committed before the publish.
- **TanStack at another version than Val's hosting runs** now prints the exact edit: which packages to pin in `package.json`, which to pin with `overrides`, and the versions, instead of only naming the mismatch.
