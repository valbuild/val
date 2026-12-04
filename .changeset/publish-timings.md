---
"@valbuild/cli": patch
---

`val publish --timings` prints how long each step of the publish took once it ends: validating, typechecking, building the dependency layer and the site, uploading, and content's check of the build. `--timings-file <path>` writes the same steps as JSON, with when each one started, so a CI job can keep them. Both work on a publish that fails too.
