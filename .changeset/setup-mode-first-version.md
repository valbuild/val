---
"@valbuild/ui": patch
---

**A new site's first version is built in front of you.** When you make a site on val.build from a prompt, the Studio now opens on it with only the preview showing and your prompt in a card over it. The card shows the assistant building the first version, step by step. Close the card (or press Esc) to follow along in the assistant, where your prompt is the first message. The card stays closed after a reload.

Until the first version is done, fields are read-only and say why, Publish says when it opens, and anything you ask the assistant waits until the build is finished. When it is done, the Studio says your site is ready and everything is editable. If the build stops, Try again lets the assistant carry on from where it got to.

Sites made before this, and projects whose content service does not know about first versions, open as they always have.
