---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/ui": patch
---

**Validate: a file you fixed no longer comes back on the next check.** In a project that keeps its files in remote storage, Fix (or Fix everything) on the Validate page uploads each local file. Checking again then listed every one of them as _"in your unpublished changes, but its file is not"_, with nothing to press but Open. The same happened to any image or file uploaded in a field and not yet published. The check was looking for the uploaded bytes under the wrong name. It now finds them.

**Check again right after a fix now includes that fix.** A check started while a fix was still saving checked the content without it, and showed the row again with a Fix that could no longer work. A check, a Fix and Try again on a host now save your changes first, as Publish does, and say so if they cannot.
