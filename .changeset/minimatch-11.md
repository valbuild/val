---
"@valbuild/mcp": patch
"@valbuild/server": patch
"@valbuild/eslint-plugin": patch
"@valbuild/init": patch
---

Dependencies: minimatch 11, which fixes the advisories every minimatch 10 has
([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249),
[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)) and
those of the `brace-expansion` 5.0.9 it pulled in. A site that installs
`@valbuild/*` no longer gets a vulnerable minimatch from us, and a security
update can now remove it.

- `@valbuild/mcp` uses minimatch 11 for the `include` / `exclude` globs of
  `search_content`. The globs match exactly as before.
- `@valbuild/server` and `@valbuild/eslint-plugin` no longer depend on
  minimatch at all: neither used it.
- `@valbuild/init` requires semver 7.8.6 or later, which fixes
  [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
