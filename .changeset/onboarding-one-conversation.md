---
"@valbuild/ui": minor
---

**From setting a site up on val.build to the Studio, in one conversation.** `/val?mode=code` opens code mode, as `</>` does. With `&setup=<id>`, as the setup on val.build sends a new site's owner, it opens the proposal the setup built. While that is still building, the Studio shows its usual updating state. If its build failed, the site opens as it was, with a notice that says why and opens the changes in code mode, where the assistant can fix them.

The assistant shows the setup's conversation read-only, under a line that says where it happened. It carries the conversation on as if it remembered: a session of its own for code mode, and another once code mode is turned off. Each starts from the site's spec and short summaries of what came before, never the old transcript. Older content services, and a setup that is gone, give a normal Studio.
