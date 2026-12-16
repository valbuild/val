---
"@valbuild/cli": patch
"@valbuild/tanstack-build": patch
"@valbuild/shared": patch
---

`val publish` no longer rebuilds the dependency layer when nothing it is built from has changed. It hashes the lockfile, the installed versions of the dependencies the site imports, their stylesheets, the platform's base layer and the builder's version, and declares that key with the layer. When Val Build hands the same key back, the publish names the layer Val Build already holds instead of building it, which saves several seconds per publish on a CI runner.

A project without a lockfile, or with a dependency linked in from a workspace rather than installed, always builds its layer. `val publish --rebuild-layer` builds it regardless.
