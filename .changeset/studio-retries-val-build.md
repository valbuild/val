---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

The Studio no longer shows an error when Val Build is briefly down or slow. This covers the update check under Settings → Updates, the checks before publishing a proposal, the request for a new lockfile, and the site files a typecheck reads. Each request is tried again up to five times, waiting 1, 2, 4 and then 8 seconds between tries. While it waits, Settings → Updates says that Val Build isn't answering and that it is trying again. An error with **Try again** only appears after the fifth failed try.

A typecheck that fails for a reason a retry can't fix, such as a lockfile that is out of date, no longer offers **Try again**.

The publish client in `@valbuild/shared` no longer keeps a failed read of the site's source, so asking again reaches Val Build instead of returning the same error.
