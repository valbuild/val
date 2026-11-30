---
"@valbuild/ui": patch
---

**A quick preview works on a site's first proposal.** Turning code mode on reloads the page in the Studio's preview, and the Studio handed the quick preview over at that moment. The reloading page never answered, so you waited 45 seconds for "The page did not take the quick preview". The Studio now hands a quick preview that is still waiting to the page that replaced the one it was sent to. If that page cannot take quick previews, you are told why at once instead of after the timeout.
