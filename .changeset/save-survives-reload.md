---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

**An edit is no longer lost when you reload while it is saving.** Adding an image sends its bytes first, then the change that puts it in the field. If you reloaded or left the page between the two, the image was gone even though it had been uploaded. Now the save finishes even after the page has gone, and while an image is still uploading the browser asks before you leave.
