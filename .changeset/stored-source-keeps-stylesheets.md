---
"@valbuild/cli": patch
"@valbuild/tanstack-build": patch
---

**A Tailwind class added in Val Studio's code mode is now styled in its quick preview and its Build.** `val publish` used to store the project's source without its stylesheets. So every build made from that source, in the Studio or by Val Build, compiled no CSS and shipped the live site's stylesheet. That stylesheet was compiled before the change and has no rule for a class the change adds. A site that imports its stylesheet for its effect (`import "../styles.css"`) could not be built from the Studio at all.

`val publish` now stores the stylesheets whenever the Studio can compile them, which covers every template. They are still left out when one needs a module loader (`@plugin` or `@config`), because the Studio cannot run those while compiling. Such a project keeps using the live stylesheet, and a stylesheet it imports for its effect no longer fails the build.

This takes effect at the next `val publish` from the repository.
