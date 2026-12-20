---
"@valbuild/ui": patch
---

Fix: a code field (`s.code()`) with a long line no longer pushes "On this page" wider than its column. Before, the longest line set the width of every row around it, so the whole column scrolled sideways and cut off its fields. Now the editor is as wide as the column, and a long line scrolls inside it.
