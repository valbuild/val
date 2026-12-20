---
"@valbuild/mcp": patch
---

Fix: on sites hosted by Val Build, the MCP endpoint refused every valid access token with "The access token's signature could not be verified", so Claude and other MCP clients could not connect. The signature is now checked with WebCrypto, which works the same in Node and in Cloudflare's workerd, where Val Build runs apps.
