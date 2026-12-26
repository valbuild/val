---
"@valbuild/shared": patch
"@valbuild/ui": patch
---

A link to an external URL that is not listed yet now says what to do about it. Links (`s.route()`, and richtext with `a: true`) point at keys of a router module, and `mailto:`, `tel:` and `https://` links are keys of a module on `externalPageRouter`. Before, a link to `mailto:post@example.com` that was not listed there failed with only "does not exist in any router module", and a page route offered as the closest match. Now the message names the module to add the URL to. It also says when none can take it: there is no such module, the module's `schemes` leave this one out, or the address has no scheme. And it suggests only other external URLs, never a page.

The Studio's assistant now knows this too. It used to tell editors that `mailto:` links were not supported and write the address as plain text. Now it adds the address under External Sites and links to it.
