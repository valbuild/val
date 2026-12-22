---
"@valbuild/react": patch
---

Fix: in the Studio's canvas, the outline around a component rendered by `ValComponentEditor` now goes around the boxes of the fields inside it. Before, a field that filled its component had a box that was bigger than the component's own.
