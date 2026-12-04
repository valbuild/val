---
"@valbuild/core": patch
"@valbuild/server": patch
"@valbuild/ui": patch
---

**Validate: a file you fixed no longer comes back on the next check.** In a project that keeps its files in remote storage, Fix (or Fix everything) on the Validate page uploads each local file. Checking again then listed every one of them as _"in your unpublished changes, but its file is not"_, with nothing to press but Open. The same happened to any image or file uploaded in a field and not yet published. The check was looking for the uploaded bytes under the wrong name. It now finds them.

**Check again right after a fix now includes that fix.** A check started while a fix was still saving checked the content without it, and showed the row again with a Fix that could no longer work. A check, a Fix and Try again on a host now save your changes first, as Publish does, and say so if they cannot.

**Check everything finds more, and Fix does what it says.** The Validate page is where a project's media can be checked in full and fixed without leaving Val, so it now covers what it used to miss:

- In a hosted project, local images and files are compared with their bytes, and images inside `.jsonValues()` entries are checked with your unpublished edits.
- Images in rich text are checked like any other image: wrong size or type, and, for remote ones, an out-of-date address or a host that no longer has them.
- A video's own files are checked: a missing video, poster or caption track, a poster whose recorded size is wrong, and remote ones their host does not have.
- A field that picks from a media directory is listed when the directory no longer has its entry, including after Fix removed an entry whose file was gone.
- An image a field does not `accept` is listed.

And a row now says what to do when Fix cannot help: a Fix that changed nothing says why and offers the field instead of showing "Fixed"; a file that is gone is listed as gone, with the field to choose it again, rather than a Fix that always fails; an upload that finds a file missing offers the field or entry; a hosted project without a repository is no longer told to run `val validate --fix`; and a missing project id says where to find it. An upload Fix that renames a media directory entry also moves the `s.keyOf()` fields that name it, and pressing Fix everything twice makes each change once.
