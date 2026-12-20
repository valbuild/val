---
"@valbuild/ui": patch
---

**The assistant's replies are easier to read.**

- **Thinking is shown while the assistant thinks, then gets out of the way.** It streams in as it happens, held to five lines with the newest at the bottom, and closes to a single quiet line once the assistant starts answering or using a tool. That line is the thought itself, not a "Thought" label, so you can tell what it was about without opening it. Click it to read all of it. A thought short enough to fit on one line is just shown.
- **Tool calls no longer look like replies.** A run of tool calls was a bordered box as heavy as the answer, for what is only a record of what the assistant did. It is now one quiet line, like "Used 3 tools ›", which opens to the list of calls. Questions the assistant asks you, and its requests to turn on code mode, look the same as before.
- **Tables in a reply are shown as tables.** They used to come out as a paragraph of `|` characters. Strikethrough, checklists and bare links work too.
- **The text in a reply's bubble is no longer pushed up by extra space at the bottom.**
