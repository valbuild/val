---
"@valbuild/ui": patch
---

**An assistant turn now survives a reload of the Studio.** Reloading while the assistant is answering no longer stops it. The reloaded Studio takes the turn over: the chat shows what was said and done so far, including the step still being written, and the answer carries on where it was. A question or a code-mode card the assistant was waiting on is still there and can be answered. A change the assistant had already made before the reload is not made a second time. This needs the content service that keeps a turn running across a reload; with an older one, a reload stops the turn as before.
