---
"@valbuild/ui": patch
---

**Opening a new site from val.build no longer flashes the full Studio first.** Until the Studio knows whether your first version is still being built, it shows only the preview and your prompt card, so it never jumps from the full Studio to the card. If there is nothing to build, the Studio opens as usual, with the panel and preview your link asked for.

**When your first version is done while the card is still open, the card moves into the assistant by itself,** just as it does when you close it, and stays closed after a reload. If the build stopped, the card stays open so you can try again.

**The progress bar on a new site's first version only moves forward.** If the assistant adds more steps partway through, the part already filled stays filled and the new steps share the rest. Reloading the page shows the same progress or more.
