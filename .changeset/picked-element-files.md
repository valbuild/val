---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

**In code mode, the assistant gets a picked element's code up front.** When you pick something in the preview and ask for a change to how it looks, the assistant is now given the components it is drawn by (for a hero's button: the button, the row it sits in and the section) and the stylesheet that styles it, along with the text of those files. It no longer has to read through them one at a time, so a first change like "make these buttons red, with more space between them" can start with the edit. Whole files only, about 16,000 characters at most and the nearest first. Anything that does not fit is named, so the assistant can read it.

The page has to be on this version of Val for the components around the element to be found. On an older one, only the element's own file is given, as before.
