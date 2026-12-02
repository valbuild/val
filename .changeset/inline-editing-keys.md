---
"@valbuild/ui": patch
"@valbuild/shared": patch
"@valbuild/next": patch
"@valbuild/tanstack": patch
"@valbuild/react": patch
---

**No letters lost when typing on the page.**

- Choosing a heading, a details block or a button from the toolbar's menus no longer moves the focus to the menu's button a moment later. Before, letters typed straight after the choice could go to that button and be lost, both on the page and in the column's rich text editor.
- When you click a text on the page that has to open in the column instead, what you typed while the Studio was deciding is now typed into that field, rather than dropped. A word typed straight after the click arrives whole, not just its end.
