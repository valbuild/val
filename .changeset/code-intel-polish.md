---
"@valbuild/shared": patch
"@valbuild/ui": patch
---

**Code mode's TypeScript answers read better.** When the assistant asks where a component is used, each place is listed once: a closing tag such as `</LinkButton>` is no longer counted as a separate use, and a line that names the component twice appears once. When it asks what a prop accepts, the values come in the order they were declared (`"xs" | "sm" | "md" | "lg"`) instead of the order TypeScript happened to meet them.
