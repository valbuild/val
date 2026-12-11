---
"@valbuild/tanstack-build": patch
---

A dependency that ships CommonJS the bundler cannot read, such as a webpack UMD bundle (`@typeform/embed-react` is one), now keeps its named exports in a hosted site's dependency layer. Before, `import { PopupButton } from "@typeform/embed-react"` built, then failed when the site started with "does not provide an export named 'PopupButton'": every page answered 503 on the server, and in the browser the page that used it threw.
