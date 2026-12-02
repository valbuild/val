---
"@valbuild/create": patch
---

**Leave out what you don't need when you create a project.** `npm create @valbuild` can now leave any optional part of a template out, not only MCP. The full TanStack template has a blog, docs, example product pages, a style guide and Storybook, and `--without blog,docs` (any of them, separated by commas) leaves those out. The project you get still builds, type-checks and validates. `--no-mcp` and `--no-image-uploads` work as before, and saying both `--without mcp` and `--mcp` is refused rather than half done.

The same removal is exported as `@valbuild/create/templateFeatures` for tools that make projects from a template without a terminal. It imports nothing from Node, so it also runs in a browser. `featuresFromCatalog` turns a template's `features` from the catalog into what `removeFeatures` takes, so other tools convert it the way `npm create` does.
