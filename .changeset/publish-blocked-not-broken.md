---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

**A developer's push no longer reads as "Publishing broke the site".** On a site connected to GitHub, when a developer has pushed a change to the content files that is not live yet, Val does not publish on top of it. The Studio used to show that as a red "Publishing broke the site" and point you to a proposal. Now it says **Not published yet** and names the file the developer changed. Your changes stay where they are, and **Try again** publishes them once the developer's change is live. The status bar shows it as waiting, not as an error. A branch protection that refuses Val's push is shown the same way.

This needs the matching change on Val Build. Until it is live, the Studio shows these publishes as before.
