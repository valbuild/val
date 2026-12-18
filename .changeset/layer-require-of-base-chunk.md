---
"@valbuild/tanstack-build": patch
---

A dependency that `require`s React, or any other module the platform's base layer carries, no longer stops a hosted site's server before its first page.

A webpack UMD bundle such as `@typeform/embed-react` does `module.exports = t(require("react"))` in its CommonJS branch. The dependency layer left that `require` of the base layer's React as a call the isolate cannot answer, so the site's server stopped with "Calling `require` for "../vendor/react.js" in an environment that doesn't expose the `require` function". A `require` of a base-layer module is now answered by the base chunk itself, in the server's build and the browser's.
