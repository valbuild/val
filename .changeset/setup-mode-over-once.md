---
"@valbuild/ui": patch
---

**A new site says "Your site is ready" once.** Reloading the Studio after your first version was done announced it again every time. Now you hear it in the visit where the site got ready, and after that the Studio opens as an ordinary proposal. If the connection drops at the moment it gets ready, the Studio keeps trying until that is saved.

**Setup no longer gets stuck on "building".** If the assistant finished, or was stopped, while the Studio was closed, the next visit now shows that: the site is ready, or it stopped and you can press **Try again**. If what the assistant made could not be built, you also get **Try again** instead of a Studio that waits for ever.

**An answer that finishes while your connection is down shows up when you are back.** The assistant used to look busy until you reloaded. This goes for every chat, not only the setup.

**Your prompt from val.build is no longer lost.** If the connection dropped, or free AI ran out, just as the Studio was sending it, the site waited for ever. Now it is sent as soon as the assistant can take it, once. If you open another chat or turn off code mode before it has gone, the Studio says that it stopped, and **Try again** sends it.

**You can edit while your first version is being built.** The Studio used to be read-only until it was done. Now only the card over the preview tells you it is being built: close it, and every field works, and Publish follows its usual checks.

**A first version that stopped no longer holds you back.** Close the card and carry on in the assistant. **Try again** stays over the preview, also after a reload, until it works or you dismiss it. If you finish it from another tab, every tab knows. If code mode was turned off in the meantime, **Try again** turns it on first.

**The "Your site is ready" label over the preview is gone.** The assistant tells you instead.

**Opening the proposal from the list shows its setup too.** While the first version is being built, it no longer matters whether you came by the link from val.build or picked the proposal yourself.

**Reloading while your first version is being built keeps the Studio in setup** from the first moment, instead of briefly showing the full Studio.
