---
"@valbuild/server": minor
"@valbuild/shared": minor
"@valbuild/ui": minor
---

**On a site Val Build hosts, a publish is checked before it goes live.** When you press Publish, the site's checks run on what you are publishing, with the site's own settings, before the site changes. A notice in the Studio says so while they run.

If a check fails that passes on the live site, nothing goes live yet, and the notice shows the failure: its screenshot, **Diagnose with AI** (whose fix opens in a new proposal) and **Run again**. Then:

- **Publish anyway**, if you are a developer or an owner and the project allows it. Everyone else sees who can, by name, and can **Ask** them. The button in the request opens the held publish in their Studio, where they can answer it.
- **Cancel** leaves your changes unpublished, exactly as they were.

Changes to external records are the exception: they go to your store when you press Publish, before the checks run, so neither a failing check nor **Cancel** takes them back.

The publish waits for you only while you are there. If you leave the Studio, or nobody answers within half an hour, your changes move into a proposal, where they can be fixed and published, and you get an email with a link to it.

A check that also fails on the live site does not hold a publish, and neither does Val Build being unable to run checks (no runs left this week, or a problem on our side).
