---
"@valbuild/cli": patch
---

`val publish` typechecks the project while it builds the dependency layer and the site, instead of before them, on a worker thread. A type error still stops the publish before anything is sent to Val. On a CI runner this saves a few seconds per publish: about 2–3 s on 2 cores, and about 4 s on 4.
