---
"@valbuild/shared": patch
---

An update's typecheck no longer fails when the site's recorded `pnpm-lock.yaml` was not made from its current `package.json`. The site is only checked to tell the errors it already had from the ones the update adds, so when an install refuses that pair (`ERR_PNPM_OUTDATED_LOCKFILE`), the site is checked again against a lockfile computed from its `package.json`. Also exports `lockfileMatches`, which tells whether a lockfile was made from a set of `package.json` files.
