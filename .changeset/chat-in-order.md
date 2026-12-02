---
"@valbuild/ui": patch
"@valbuild/server": patch
"@valbuild/shared": patch
---

**The assistant's chat reads in the order things happened, and reads the same after a reload.** A turn now shows the assistant's thinking and text as they come, then the tools it ran, then more text, each where it happened, instead of every tool of the turn above all of its text. A long run of tools still collapses into one group, in place.

Reloading the page, or opening a chat again from History, now brings back every message, every tool call with its status and what it was about, the thinking, the code-mode and guide cards as they were left, and the line under each reply, in the same order. This needs the content service's new chat transcript. With a content service that does not have it yet, or for chats from before it was kept, the chat is shown as before.
