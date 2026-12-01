---
"@valbuild/ui": patch
"@valbuild/shared": patch
---

The Studio no longer builds a proposal itself. Val Build builds every hosted project's proposals and quick previews, so the builder tab Safari and iPhones opened for a proposal's Build or quick preview is gone, and so is building one in the page. If Val Build says it does not build a project, Build and an asked-for quick preview now say so, keep the proposal as it is, and say what to do, instead of building in the browser.

Publishing is unchanged: a publish that needs a build is still built in the Studio's tab, and in a builder tab where the page cannot build.

`buildProposal` and `buildQuickPreview` are removed from `@valbuild/shared/publish`; `buildProposalOnServer` is how a proposal is built.
