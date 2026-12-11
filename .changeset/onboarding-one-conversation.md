---
"@valbuild/ui": minor
---

**From setting a site up on val.build to the Studio, in one conversation.** `/val?mode=code` opens code mode, as `</>` does. With `&setup=<id>`, as the setup on val.build sends a new site's owner, it opens the proposal the setup built. While that is still building, the Studio shows its usual updating state, and Publish lights up once it is built. If the setup could not open a proposal for the changes (code mode is off for the site, say), the site opens as it was made, with a notice that says why, what is still on the site, and who can change it.

The assistant shows the setup's conversation read-only, under a line that says where it happened. It carries the conversation on as if it remembered: a session of its own for code mode, and another once code mode is turned off. Each starts from the site's spec and short summaries of what came before, never the old transcript. Older content services, and a setup that is gone, give a normal Studio.
