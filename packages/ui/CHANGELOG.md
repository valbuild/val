# @valbuild/ui

## 0.165.5

### Patch Changes

- [#1188](https://github.com/valbuild/val/pull/1188) [`b557f81`](https://github.com/valbuild/val/commit/b557f81d6c46863beaae9365bc26cc3e73f70f46) Thanks [@freekh](https://github.com/freekh)! - Publishing writes the edits to an `.external()` record to your store.

  - New and changed entries go to the adapter's `put` first, then the rest of the content is committed, then removed entries go to `delete`. A changed entry is therefore live as soon as you publish, before the new version of the site is deployed.
  - An entry that content still points at with `s.keyOf()` is not removed, and you are told where it is used. On a deployed site that publish is refused as a whole. In local development the rest is saved, and only the removal stays unpublished. One that only the live version still uses is removed when you publish again after the deploy.
  - If your store fails, nothing is published and the edits are kept.
  - `onPublished` is called with the keys that were written, and separately with those that were removed.
  - Entries cannot be changed in a proposal, because publishing them changes the live site at once. Uploading images and files to an external record is not supported yet.
  - In local development, a store that cannot be reached does not stop the rest from being saved: its edits stay unpublished, and you are told. Content that points at an entry the store did not get is not saved either.
  - The MCP tools do not read or change external records yet. They say so and name the store, and `search_content` leaves them out.
  - `fetchVal`, `fetchValKey` and the paging readers take an `s.view()` of an external record.

- [#1188](https://github.com/valbuild/val/pull/1188) [`eba2365`](https://github.com/valbuild/val/commit/eba2365ce785f39355077ec47598c3ebbe51d1c7) Thanks [@freekh](https://github.com/freekh)! - The Studio lists, opens and edits the entries of an `.external()` record.

  - Entries are read from your store a page at a time, with unpublished edits on top, and searched with the adapter's `search`. Without one, the entries loaded so far are searched, and the Studio says so.
  - An edited entry is checked against the item schema like any other content.
  - A new, copied or renamed entry is refused a key your store already has.
  - A `.readonly()` external record can be read and not changed.

- [#1188](https://github.com/valbuild/val/pull/1188) [`f00c9a1`](https://github.com/valbuild/val/commit/f00c9a1be869f7bf81f3a4ec4cfb8e15a4303687) Thanks [@freekh](https://github.com/freekh)! - `s.keyOf(...)` can point into an `.external()` record:

  ```ts
  s.object({ featured: s.keyOf(productsVal) }); // productsVal is .external(...)
  ```

  - The reference is checked against your store, through the adapter's `get`, with the editor's unpublished edits counted. A reference to an entry that is not there is an error at the field, and it blocks publishing. The check is made again at every publish, so a row deleted elsewhere is found before a page that points at it goes out.
  - A store that does not answer is reported as that, not as a missing entry, with **Try again** when the adapter says trying again can help.
  - `val validate` cannot reach your store, so it says how many such references it did not check.
  - The picker in the Studio reads the entries from your store, a page at a time, and shows what the item schema's `.preview()` calls them. It searches with the adapter's `search`. Without one it searches the entries it has loaded, and says so. An entry whose key you type is found even if your store never lists it.
  - The entry it points at opens from the reference. A new one is made from the record itself.

- [#1243](https://github.com/valbuild/val/pull/1243) [`17f0e2b`](https://github.com/valbuild/val/commit/17f0e2b7ec31d648ce0845d39b41a15685c2c4cc) Thanks [@freekh](https://github.com/freekh)! - The Studio's login dialog no longer has a blue outline around it. A dialog box takes the focus when it opens, and the browser drew its focus ring around the whole box: on every sign-in on an iPhone, and around other dialogs opened from the keyboard. The close button of a dialog now shows its ring only when you reach it with the keyboard, not when you press it.

## 0.165.4

### Patch Changes

- [#1236](https://github.com/valbuild/val/pull/1236) [`7f2d3eb`](https://github.com/valbuild/val/commit/7f2d3ebfcc3ca1a3827bc60e80dbf4691c400b51) Thanks [@freekh](https://github.com/freekh)! - **See which assistant chat made a change, and open it.** A change the assistant made now carries a small ✦ beside its author, in the editor, in review and in compare. In review and compare, click the author and the popover names the chat it came from, "With the assistant, in “Tighten the homepage copy”", with **Open the chat** to go back to that conversation. It is still there after a reload or when someone else opens the Studio.

  On a site hosted on Val Build, the chat is named once the matching change is live on Val Build. Until then, the Studio shows these changes as before.

  **The Review button is just an icon now.** With changes to publish, it shows how many. With nothing to publish, it is greyed out, and hovering it says so.

- [#1235](https://github.com/valbuild/val/pull/1235) [`07c6550`](https://github.com/valbuild/val/commit/07c65502c36f95cac57495b5cc5ec0d4c6208eb9) Thanks [@freekh](https://github.com/freekh)! - A link to an external URL that is not listed yet now says what to do about it. Links (`s.route()`, and richtext with `a: true`) point at keys of a router module, and `mailto:`, `tel:` and `https://` links are keys of a module on `externalPageRouter`. Before, a link to `mailto:post@example.com` that was not listed there failed with only "does not exist in any router module", and a page route offered as the closest match. Now the message names the module to add the URL to. It also says when none can take it: there is no such module, the module's `schemes` leave this one out, or the address has no scheme. And it suggests only other external URLs, never a page.

  The Studio's assistant now knows this too. It used to tell editors that `mailto:` links were not supported and write the address as plain text. Now it adds the address under External Sites and links to it.

- [#1238](https://github.com/valbuild/val/pull/1238) [`e1aca84`](https://github.com/valbuild/val/commit/e1aca841ff9cb5035cc9a35cb4aeb9fb32cb232d) Thanks [@freekh](https://github.com/freekh)! - **Hidden and read-only fields now behave the same everywhere in the Studio, and an error in a field you cannot change no longer stops you publishing.**

  - **A `.hidden()` field inside a `s.discriminatedUnion` variant is no longer drawn as an empty label and card.** The same goes for a list whose items are hidden (no more blank rows), a hidden field used as a list row's title, the "On this page" panel and its count, and editing in place on the page.
  - **`.readonly()` now reaches every field below it.** A read-only list's items, a read-only object opened on its own page, a read-only field inside a union variant, and a read-only record shown through `s.keyOf` used to be editable.
  - **Comparing a change shows a hidden field's value**, because there the change is what you are looking at.
  - **A validation error in a field you cannot change does not block your publish.** That is a field that is `.hidden()` or `.readonly()`, or locked by a permission you do not have. The error is still listed on the errors page, and a page with a hidden field that has an error says so above it. Each one says what can be done: a field locked in the schema is fixed by a developer in code, and a field locked by a permission names the people who can change it, with **Ask someone to fix it** and **Ask for access**.

- [#1234](https://github.com/valbuild/val/pull/1234) [`a2da97b`](https://github.com/valbuild/val/commit/a2da97b7968e36f2c775d94363feefb6baa19ae0) Thanks [@freekh](https://github.com/freekh)! - Fix: finishing the editing tour, or saying **Not now** to it, is no longer saved to the wrong account after someone else signs in from another tab of the same browser. The choice waits until the Studio is connected as the person who made it.

## 0.165.3

### Patch Changes

- [#1225](https://github.com/valbuild/val/pull/1225) [`23b598f`](https://github.com/valbuild/val/commit/23b598fdeef4201517ff834cd4849c0433559deb) Thanks [@freekh](https://github.com/freekh)! - The Studio's assistant can now show a one-minute tour of how editing works. When a new site's first version is ready, "Your site is ready" has a **Take a tour** button, and when someone asks how the Studio works or how to publish, the assistant opens it, at the one step that answers them where that is enough. Six short steps, each pointing at the real thing on screen: clicking the page's own heading to edit it, the same content as fields, the proposal your changes are kept in, the assistant, Publish, and writing a page together. Next, Back, End tour and Esc all work, and you can ask the assistant something mid-tour and carry on.

  Whether you finished the tour or said Not now is remembered on your account, so it is not offered again in every proposal. A project that turned the Studio tour off (`studio.tour` in settings) is not offered this one either.

  When you ask the assistant to write something with you, like a new page or a big section, it now asks first whether to sketch it together in the Sketchpad: it writes a first draft, highlights the parts it wants your input on, and builds it when you press Build. Say **Just build it** and it builds straight away, and stops asking in that chat.

- [#1230](https://github.com/valbuild/val/pull/1230) [`ea052fd`](https://github.com/valbuild/val/commit/ea052fd85b44374b5916eeb59d90dd52c0816833) Thanks [@freekh](https://github.com/freekh)! - **A new site says "Your site is ready" once.** Reloading the Studio after your first version was done announced it again every time. Now you hear it in the visit where the site got ready, and after that the Studio opens as an ordinary proposal. If the connection drops at the moment it gets ready, the Studio keeps trying until that is saved.

  **Setup no longer gets stuck on "building".** If the assistant finished, or was stopped, while the Studio was closed, the next visit now shows that: the site is ready, or it stopped and you can press **Try again**. If what the assistant made could not be built, you also get **Try again** instead of a Studio that waits for ever.

  **An answer that finishes while your connection is down shows up when you are back.** The assistant used to look busy until you reloaded. This goes for every chat, not only the setup.

  **Your prompt from val.build is no longer lost.** If the connection dropped, or free AI ran out, just as the Studio was sending it, the site waited for ever. Now it is sent as soon as the assistant can take it, once. If you open another chat or turn off code mode before it has gone, the Studio says that it stopped, and **Try again** sends it.

  **You can edit while your first version is being built.** The Studio used to be read-only until it was done. Now only the card over the preview tells you it is being built: close it, and every field works, and Publish follows its usual checks.

  **A first version that stopped no longer holds you back.** Close the card and carry on in the assistant. **Try again** stays over the preview, also after a reload, until it works or you dismiss it. If you finish it from another tab, every tab knows. If code mode was turned off in the meantime, **Try again** turns it on first.

  **The "Your site is ready" label over the preview is gone.** The assistant tells you instead.

  **Opening the proposal from the list shows its setup too.** While the first version is being built, it no longer matters whether you came by the link from val.build or picked the proposal yourself.

  **Reloading while your first version is being built keeps the Studio in setup** from the first moment, instead of briefly showing the full Studio.

- [#1231](https://github.com/valbuild/val/pull/1231) [`9762a82`](https://github.com/valbuild/val/commit/9762a82ced8d7d7a3078acf91d6728ab1b29427c) Thanks [@freekh](https://github.com/freekh)! - **You can now see what is going on while the first version of a new site is built.**

  - **Your prompt card has a small window with what the assistant is doing**, one line at a time: what it read, which page it is writing and for how long, and what it says itself. "Show all" opens the whole list, and it is still there after a reload.
  - **The progress bar shows real progress.** It moves each time the assistant has done something, and it is full only when your site can be seen: the last part is the preview being built. It used to be full while the preview was still on its way.
  - **A long wait is explained.** If nothing has arrived for half a minute, the card says that it is still working, and if the connection to the assistant is lost, it says that it is reconnecting.
  - **If something goes wrong, you are never stuck.** The card says what happened, with "Try again" and "Continue in the assistant", where you have the conversation and what was built. "Try again" stays there after a reload too.
  - **Out of free AI? The card says so, with the ways to get more**: upgrade, or use a key of your own. Your prompt waits, and the build starts by itself once you have.
  - **When your site is ready, the card says what you can do next**: continue in the assistant, take a one-minute tour, or use a coding agent of your own. "Use your own coding agent" has the steps for Claude Code, Codex, Cursor and any other agent, ready to copy. The card used to close by itself.
  - **The page says "Opening your site…"** under the spinner while the Studio loads.

## 0.165.1

### Patch Changes

- [#1222](https://github.com/valbuild/val/pull/1222) [`88a365a`](https://github.com/valbuild/val/commit/88a365ae2092658ae629eea2e7d0a00517cd80ae) Thanks [@freekh](https://github.com/freekh)! - When one of your project's AI keys is turned down by its provider (revoked or out of credit, say), the assistant no longer picks that provider's model as its default. It starts on a model from a provider that answered.

- [#1221](https://github.com/valbuild/val/pull/1221) [`7d82455`](https://github.com/valbuild/val/commit/7d8245520b4efa5a8d89c6ffdc74aa65df496006) Thanks [@freekh](https://github.com/freekh)! - **Requests in the Studio.**

  - A request about a proposal now opens at the proposal's own address, where the work is, rather than on the site.
  - Declining a request no longer lets an earlier refresh bring it back for a moment.
  - When many notices are open at once, the stack now scrolls rather than reaching above the window.

- [#1222](https://github.com/valbuild/val/pull/1222) [`88a365a`](https://github.com/valbuild/val/commit/88a365ae2092658ae629eea2e7d0a00517cd80ae) Thanks [@freekh](https://github.com/freekh)! - **Opening a new site from val.build no longer flashes the full Studio first.** Until the Studio knows whether your first version is still being built, it shows only the preview and your prompt card, so it never jumps from the full Studio to the card. If there is nothing to build, the Studio opens as usual, with the panel and preview your link asked for.

  **When your first version is done while the card is still open, the card moves into the assistant by itself,** just as it does when you close it, and stays closed after a reload. If the build stopped, the card stays open so you can try again.

  **The progress bar on a new site's first version only moves forward.** If the assistant adds more steps partway through, the part already filled stays filled and the new steps share the rest. Reloading the page shows the same progress or more.

## 0.165.0

### Patch Changes

- [#1218](https://github.com/valbuild/val/pull/1218) [`0542c4a`](https://github.com/valbuild/val/commit/0542c4a5ed805287d6493099a878f2a99e0c6816) Thanks [@freekh](https://github.com/freekh)! - MCP: agents can change an app's code, not only its content. On a project on Val Build, the app's MCP endpoint now has the code tools the Studio's assistant has:

  - `create_proposal` opens a proposal for one piece of work, named by the agent ("New gallery page"), and `proposal_status` says where it is.
  - `list_files`, `read_file` and `search_code` read the app's code.
  - `write_files` and `edit_file` change it, and `build_proposal` builds it on Val Build.

  Code only ever changes in a proposal, never on the site, and an agent never publishes it: a person reviews and publishes the proposal from the Studio or admin.val.build. The writes and the build run at the proposal's own address, which admin.val.build's `call_app_tool` reaches with `proposal: "<name>"`. Writes need the `val:write` scope.

  Also fixed: at a proposal's address, the MCP endpoint now acts in that proposal. Before, a content edit made through it went to the site's pending changes.

  For other hosts, `@valbuild/server` exports `createValProposalsApi`: the proposals API as a verified person, through the same code the Studio's `/proposals-api` route uses.

## 0.164.0

### Patch Changes

- [#1215](https://github.com/valbuild/val/pull/1215) [`85f8f98`](https://github.com/valbuild/val/commit/85f8f98826a50c23fec06e3e6df4cd4a2b52ef42) Thanks [@freekh](https://github.com/freekh)! - Fix: a code field (`s.code()`) with a long line no longer pushes "On this page" wider than its column. Before, the longest line set the width of every row around it, so the whole column scrolled sideways and cut off its fields. Now the editor is as wide as the column, and a long line scrolls inside it.

- [#1214](https://github.com/valbuild/val/pull/1214) [`9e2c5f9`](https://github.com/valbuild/val/commit/9e2c5f9896d6aa70a899110051690e553272b60f) Thanks [@freekh](https://github.com/freekh)! - **A developer's push no longer reads as "Publishing broke the site".** On a site connected to GitHub, when a developer has pushed a change to the content files that is not live yet, Val does not publish on top of it. The Studio used to show that as a red "Publishing broke the site" and point you to a proposal. Now it says **Not published yet** and names the file the developer changed. Your changes stay where they are, and **Try again** publishes them once the developer's change is live. The status bar shows it as waiting, not as an error. A branch protection that refuses Val's push is shown the same way.

  This needs the matching change on Val Build. Until it is live, the Studio shows these publishes as before.

## 0.163.0

### Patch Changes

- [#1210](https://github.com/valbuild/val/pull/1210) [`aafccf6`](https://github.com/valbuild/val/commit/aafccf6326aeb2011fc452e5e8f4e7cf488bfa28) Thanks [@freekh](https://github.com/freekh)! - **A new site's first version is built in front of you.** When you make a site on val.build from a prompt, the Studio now opens on it with only the preview showing and your prompt in a card over it. The card shows the assistant building the first version, step by step. Close the card (or press Esc) to follow along in the assistant, where your prompt is the first message. The card stays closed after a reload.

  Until the first version is done, fields are read-only and say why, Publish says when it opens, and anything you ask the assistant waits until the build is finished. When it is done, the Studio says your site is ready and everything is editable. If the build stops, Try again lets the assistant carry on from where it got to.

  Sites made before this, and projects whose content service does not know about first versions, open as they always have.

## 0.161.2

### Patch Changes

- [#1202](https://github.com/valbuild/val/pull/1202) [`73841e3`](https://github.com/valbuild/val/commit/73841e37ea4e7ad8ed38b003760fe537d491f552) Thanks [@freekh](https://github.com/freekh)! - **Comment on your content for the assistant.** Press the comment button beside the paperclip in the assistant's composer, then click a field, a module heading or a file in the Explorer to leave a numbered comment on it. Shift-click puts several things under one comment, Alt-click uses the thing as normal, and Esc ends comment mode. Comments wait above the composer, seen only by you in this browser, and all go with your next message (up to 25 per message), so the assistant gets every note with the exact place it is about.

  On a phone, comment mode is a bar above the tabs, with Browse for tapping things as normal, and a long-press on a field starts it.

## 0.161.1

### Patch Changes

- [#1204](https://github.com/valbuild/val/pull/1204) [`dc89327`](https://github.com/valbuild/val/commit/dc893277d81a6079917494b73801bb2f5763db9f) Thanks [@freekh](https://github.com/freekh)! - **The assistant's replies are easier to read.**

  - **Thinking is shown while the assistant thinks, then gets out of the way.** It streams in as it happens, held to five lines with the newest at the bottom, and closes to a single quiet line once the assistant starts answering or using a tool. That line is the thought itself, not a "Thought" label, so you can tell what it was about without opening it. Click it to read all of it. A thought short enough to fit on one line is just shown.
  - **Tool calls no longer look like replies.** A run of tool calls was a bordered box as heavy as the answer, for what is only a record of what the assistant did. It is now one quiet line, like "Used 3 tools ›", which opens to the list of calls. Questions the assistant asks you, and its requests to turn on code mode, look the same as before.
  - **Tables in a reply are shown as tables.** They used to come out as a paragraph of `|` characters. Strikethrough, checklists and bare links work too.
  - **The text in a reply's bubble is no longer pushed up by extra space at the bottom.**

## 0.161.0

### Minor Changes

- [#1187](https://github.com/valbuild/val/pull/1187) [`eb882a0`](https://github.com/valbuild/val/commit/eb882a0a033ddf207395b78d35ec733553491bb7) Thanks [@freekh](https://github.com/freekh)! - Roles and permissions: decide in the settings module who may do what in the Studio.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    access: {
      roles: {
        editor: ["val:main:write"],
        admin: ["val:settings:read", "val:settings:write"],
      },
      members: {
        "ola@company.com": {
          roles: ["editor"],
          locales: { "en-US": "read", "nb-NO": "write" },
        },
      },
      default: ["editor"],
    },
  });
  ```

  - `roles` are sets of permissions. Val's own are `val:main:write`,
    `val:proposal:write`, `val:proposal:merge`, `val:publish`,
    `val:assistant:use`, `val:assistant:code-mode`, `val:settings:read` and
    `val:settings:write`. A project can add its own.
  - `members` are keyed by profile id or email, and can be limited to reading or
    writing some languages.
  - `default` is given to everyone, on top of their own roles.
  - `.hidden({ unless: "permission" })` and `.readonly({ unless: "permission" })`
    work on every schema, so a field can be shown or editable only to some
    people.

  In the Studio, what someone may not change is read-only, with a lock that says
  why and who can change it. Settings has an **Access** tab for managing roles
  and members. In a project on Val Build, anyone who lacks something can
  **Request access** from the people who can give it to them. The request is
  emailed, and the people asked see it in their Studio, where they can open
  Access on that person or decline. The person who asked is told when it is
  granted or declined.

  Access is checked in the Studio only. It decides what the Studio offers, not
  what the server accepts.

## 0.160.0

### Minor Changes

- [#1166](https://github.com/valbuild/val/pull/1166) [`b28cee0`](https://github.com/valbuild/val/commit/b28cee07dc8a07a8377755c9c9ecea97d0e5eea4) Thanks [@freekh](https://github.com/freekh)! - **The assistant shows free AI from Val.** Someone with no OpenAI or Anthropic key of their own can use the assistant on Val's free allowance. The model picker then reads "Auto" with how much is left, in percent, and clicking it shows what setup, code mode and content have used. Below 15% a notice above the composer offers **Upgrade to Pro** and **Use your own OpenAI or Anthropic key**; once it is used up, the same two sit above the composer, which keeps what you were writing but cannot send until there is a way on, and editing and publishing by hand carry on as before. A turn still running when it runs out can still be stopped. Prompts now say whether they come from code mode or content, which picks the model on free AI.

- [#1168](https://github.com/valbuild/val/pull/1168) [`1bcd389`](https://github.com/valbuild/val/commit/1bcd389e3688b73f2c3b6cf033f81cdc2d8d9dda) Thanks [@freekh](https://github.com/freekh)! - **From one prompt on val.build to the Studio, in one conversation.** `/val?mode=code` opens code mode, as `</>` does. With `&setup=<id>`, as val.build sends a new site's owner, it opens the proposal the setup made, in code mode, before its first version is built: the preview shows the site as it is, the main button reads "Updating…", and Publish comes as soon as the first version is built. If the setup could not open a proposal for the changes (code mode is off for the site, say), the site opens as it was made, with a notice that says why, what is still on the site, and who can change it.

  The assistant starts with what the person wrote on val.build as their first message, with their picture, and the setup's choices under it: the site it started from, its name, its colours, the build. Each choice that can be changed has a button that puts the words in the composer. The Studio sends that first message for them, once, and the assistant's first answer says what it built. It carries the conversation on as if it remembered: a session of its own for code mode, and another once code mode is turned off, each starting from short summaries rather than the old transcript, with a line where the phase changed, and one where the site was published: its address, and a link to connect a domain of its own. Older content services, and a setup that is gone, give a normal Studio.

  The composer is one box, and free AI's balance is shown once, beside it.

## 0.159.14

### Patch Changes

- [#1194](https://github.com/valbuild/val/pull/1194) [`4d20221`](https://github.com/valbuild/val/commit/4d202212e75479ea618da89bd487a6162a26852c) Thanks [@freekh](https://github.com/freekh)! - **Code mode's TypeScript answers read better.** When the assistant asks where a component is used, each place is listed once: a closing tag such as `</LinkButton>` is no longer counted as a separate use, and a line that names the component twice appears once. When it asks what a prop accepts, the values come in the order they were declared (`"xs" | "sm" | "md" | "lg"`) instead of the order TypeScript happened to meet them.

- [#1196](https://github.com/valbuild/val/pull/1196) [`4785b47`](https://github.com/valbuild/val/commit/4785b4709386b50a137cb9c193b704352a23954d) Thanks [@freekh](https://github.com/freekh)! - Val Build can now explain an error in its own words, with a link to where it is fixed, and the Studio shows that explanation instead of "Could not publish".

  The first error explained this way is a GitHub repository Val Build cannot read. This happens when Val's GitHub app has lost access to the repository, for example after the repository was removed from the app's list of repositories on GitHub. Every publish fails until access is restored. The Studio now shows what is wrong and who can fix it, in a message that stays until you close it, with a button to the project's repository settings in Val Build. That page checks access straight away and links to the place on GitHub where it is restored. Your changes are kept, so you can publish again once that is fixed.

  When saving a change fails for a reason Val Build explains, the notice shows the same button, and offers "Try again" only when trying again can help.

  The server log now also says why a `.val.ts` file could not be read and at which commit. Before, it only said `Could not find file … in response`.

- [#1170](https://github.com/valbuild/val/pull/1170) [`935b030`](https://github.com/valbuild/val/commit/935b03007d1015c9af8615a61014aabc41ec7eeb) Thanks [@freekh](https://github.com/freekh)! - **Validate: a file you fixed no longer comes back on the next check.** In a project that keeps its files in remote storage, Fix (or Fix everything) on the Validate page uploads each local file. Checking again then listed every one of them as _"in your unpublished changes, but its file is not"_, with nothing to press but Open. The same happened to any image or file uploaded in a field and not yet published. The check was looking for the uploaded bytes under the wrong name. It now finds them.

  **Check again right after a fix now includes that fix.** A check started while a fix was still saving checked the content without it, and showed the row again with a Fix that could no longer work. A check, a Fix and Try again on a host now save your changes first, as Publish does, and say so if they cannot.

  **Check everything finds more, and Fix does what it says.** The Validate page is where a project's media can be checked in full and fixed without leaving Val, so it now covers what it used to miss:

  - In a hosted project, local images and files are compared with their bytes, and images inside `.jsonValues()` entries are checked with your unpublished edits.
  - Images in rich text are checked like any other image: wrong size or type, and, for remote ones, an out-of-date address or a host that no longer has them.
  - A video's own files are checked: a missing video, poster or caption track, a poster whose recorded size is wrong, and remote ones their host does not have.
  - A field that picks from a media directory is listed when the directory no longer has its entry, including after Fix removed an entry whose file was gone.
  - An image a field does not `accept` is listed.

  And a row now says what to do when Fix cannot help: a Fix that changed nothing says why and offers the field instead of showing "Fixed"; a file that is gone is listed as gone, with the field to choose it again, rather than a Fix that always fails; an upload that finds a file missing offers the field or entry; a hosted project without a repository is no longer told to run `val validate --fix`; and a missing project id says where to find it. An upload Fix that renames a media directory entry also moves the `s.keyOf()` fields that name it, and pressing Fix everything twice makes each change once.

## 0.159.13

### Patch Changes

- [#1192](https://github.com/valbuild/val/pull/1192) [`253737b`](https://github.com/valbuild/val/commit/253737b1480a46f5e2c13672b10b49ae4c3fae34) Thanks [@freekh](https://github.com/freekh)! - **Code mode can ask TypeScript about your code.** The assistant has three new tools for this:

  - `find_references`: every place a component or prop is used.
  - `definition`: where a name comes from, with its declaration.
  - `type_at`: what a prop or variant accepts, with aliases spelled out, e.g. `"xs" | "sm" | "md" | "lg"`.

  The answers come from the same TypeScript the Studio's background typecheck runs, so comments, strings and other things with the same name are left out. The assistant no longer has to read file after file to find out. The first question in a chat loads the project's types; the questions after it are answered at once, about the code as it is staged in the proposal.

## 0.159.11

### Patch Changes

- [#1184](https://github.com/valbuild/val/pull/1184) [`0228c16`](https://github.com/valbuild/val/commit/0228c16a4b1b6224b950d829581c7a09e0686f14) Thanks [@freekh](https://github.com/freekh)! - The Studio no longer shows an error when Val Build is briefly down or slow. This covers the update check under Settings → Updates, the checks before publishing a proposal, the request for a new lockfile, and the site files a typecheck reads. Each request is tried again up to five times, waiting 1, 2, 4 and then 8 seconds between tries. While it waits, Settings → Updates says that Val Build isn't answering and that it is trying again. An error with **Try again** only appears after the fifth failed try.

  A typecheck that fails for a reason a retry can't fix, such as a lockfile that is out of date, no longer offers **Try again**.

  The publish client in `@valbuild/shared` no longer keeps a failed read of the site's source, so asking again reaches Val Build instead of returning the same error.

## 0.159.9

### Patch Changes

- [#1178](https://github.com/valbuild/val/pull/1178) [`1a9e1c1`](https://github.com/valbuild/val/commit/1a9e1c11606f632a651e596d6b849d65a2fc3b91) Thanks [@freekh](https://github.com/freekh)! - **Close a proposal from All proposals.** Each open proposal in the list now has **Close…** next to **Open** (**Discard…** for an upgrade). It asks before closing, as closing from the proposal's own menu does, and the list stays open. You can reopen it from the Closed tab.

- [#1181](https://github.com/valbuild/val/pull/1181) [`5bc131e`](https://github.com/valbuild/val/commit/5bc131eef3774adc26767aacbb3efcfe16f7941f) Thanks [@freekh](https://github.com/freekh)! - The assistant keeps a change to what you picked on that element. Pick the buttons at the top of a page and ask for them in red, and only those buttons change: the theme's brand colour, which recolours buttons, links and brand sections across the site, changes only when you ask for the change everywhere.

  The Studio also refuses a call to a tool the assistant was not offered in that turn, instead of running it. The assistant is told which tools it can use, and nothing is changed.

## 0.159.8

### Patch Changes

- [#1176](https://github.com/valbuild/val/pull/1176) [`d449bbc`](https://github.com/valbuild/val/commit/d449bbc9525a98f2546e3328ef4c90e5cfbd07e0) Thanks [@freekh](https://github.com/freekh)! - A merged or closed proposal is read-only in the Studio, and says so.

  - At a closed proposal's address the Studio says when it was closed, with **Reopen** and **New proposal**. A merged one says when it was merged and that its changes are on the site, with **Go to the site**.
  - A tab that was open when someone else merged or closed the proposal notices on its next save or when you come back to it, and switches to the same message. An edit you typed is kept, and it is not sent again and again.
  - Code mode, Build and quick previews are off in a finished proposal, and the assistant does not change or build its code: it tells you what happened instead.
  - Needs a content service that answers a finished proposal's writes with `proposal-finished`. Against an older one the Studio behaves as before.

## 0.159.7

### Patch Changes

- [#1169](https://github.com/valbuild/val/pull/1169) [`a732b41`](https://github.com/valbuild/val/commit/a732b41f729ec069ebca98525f9ce42feb311dc4) Thanks [@freekh](https://github.com/freekh)! - The preview's address bar now shows where the page really is.

  - Follow a link on the page and the bar follows it, on Val's pages and on any other page of your site. When the link goes to a page Val edits, the editor goes there too (but not after a redirect).
  - A link to another site shows that site's whole address, with a globe instead of the link icon.
  - New **Back** and **Forward** buttons beside the bar step through the pages the preview has shown. From another site, Back returns to the page you left.
  - Picking the page that is already shown, from the list or with Enter, loads it again.
  - Reload reloads the page you are on, not the one the preview was first opened at.

- [#1174](https://github.com/valbuild/val/pull/1174) [`cc468db`](https://github.com/valbuild/val/commit/cc468db5da10b57832e8e91970b10556cb52f12c) Thanks [@freekh](https://github.com/freekh)! - When Val Build pauses every update because something is wrong on its end, the Studio's update section now says that Security fixes are waiting on it too, rather than that the site's vulnerable packages have no fix yet.

## 0.159.6

### Patch Changes

- [#1172](https://github.com/valbuild/val/pull/1172) [`5d29d5f`](https://github.com/valbuild/val/commit/5d29d5f012e45b0caecb2e9ed604e82bdfcb5ae9) Thanks [@freekh](https://github.com/freekh)! - The assistant's code tools that only read (`search_code`, `read_file`, `list_files`) now run on Val's content server when the Studio is in a proposal. They no longer go through the tab, so a turn keeps reading the project while the Studio reloads, and each read skips a round trip to the browser. The model gets the same answers as before: the server runs the Studio's own code (`@valbuild/shared/codeTools`). On the site, and with a content server that does not run them, the Studio runs them as before.

- [#1171](https://github.com/valbuild/val/pull/1171) [`f69dbf2`](https://github.com/valbuild/val/commit/f69dbf24d9fd60711e90e529dc00903f68633100) Thanks [@freekh](https://github.com/freekh)! - The assistant's chat no longer shouts about tool calls that did not work. A failed call now has a muted warning triangle, with the tool's own message under it, and the turn's summary only counts the tools that ran (no more "· 1 failed"). The assistant reads a failure and goes on, so there is nothing in it for you to do. A turn that fails outright still says so, with Retry.

  Asking for code mode no longer shows as a failed tool. Whatever you answer ("Turn on code mode", "Choose a proposal…" or "Not now"), the request completes. On the site, once the proposals have been shown, the card turns into a line instead of keeping a button that no longer does anything. It reads the same when the chat is opened again.

## 0.159.5

### Patch Changes

- [#1159](https://github.com/valbuild/val/pull/1159) [`6a1266f`](https://github.com/valbuild/val/commit/6a1266f236237be78bdad483df3584c4723215d8) Thanks [@freekh](https://github.com/freekh)! - The assistant can have its tools run by Val's server, so a turn goes on while the Studio reloads. The Studio now lets the server run `set_session_name` itself (`serverTools` on each prompt), draws the server's tool runs as rows in the chat as they happen (`ai_tool_activity`), and names the chat when the server does (`ai_session_named`), in this Studio and in every Studio watching the chat. With a content server that does not run tools itself, nothing changes: the Studio runs them, as before.

- [#1163](https://github.com/valbuild/val/pull/1163) [`d380e49`](https://github.com/valbuild/val/commit/d380e4979021d994020114357b57933218b04408) Thanks [@freekh](https://github.com/freekh)! - **No letters lost when typing on the page.**

  - Choosing a heading, a details block or a button from the toolbar's menus no longer moves the focus to the menu's button a moment later. Before, letters typed straight after the choice could go to that button and be lost, both on the page and in the column's rich text editor.
  - When you click a text on the page that has to open in the column instead, what you typed while the Studio was deciding is now typed into that field, rather than dropped. A word typed straight after the click arrives whole, not just its end.

- [#1162](https://github.com/valbuild/val/pull/1162) [`b70a326`](https://github.com/valbuild/val/commit/b70a326537466b2aab39347b52bc8e77159ef5e6) Thanks [@freekh](https://github.com/freekh)! - **An edit is no longer lost when you reload while it is saving.** Adding an image sends its bytes first, then the change that puts it in the field. If you reloaded or left the page between the two, the image was gone even though it had been uploaded. Now the save finishes even after the page has gone, and while an image is still uploading the browser asks before you leave.

- [#1165](https://github.com/valbuild/val/pull/1165) [`c21f78a`](https://github.com/valbuild/val/commit/c21f78a445ec04a309bed09def35284e6925ad9e) Thanks [@freekh](https://github.com/freekh)! - The assistant's read-only code tools (`list_files`, `read_file`, `search_code`) are now one implementation in a new entry point, `@valbuild/shared/codeTools`, with the tool runner and its outcome codes. The Studio runs them as before; `runCodeReadTool` lets Val's content server run them too, so an assistant turn can go on reading code while the Studio tab reloads.

## 0.159.4

### Patch Changes

- [#1161](https://github.com/valbuild/val/pull/1161) [`18bbcaf`](https://github.com/valbuild/val/commit/18bbcafad6e3056b6adc8c6a8e1f5f202c0bf981) Thanks [@freekh](https://github.com/freekh)! - **An assistant turn now survives a reload of the Studio.** Reloading while the assistant is answering no longer stops it. The reloaded Studio takes the turn over: the chat shows what was said and done so far, including the step still being written, and the answer carries on where it was. A question or a code-mode card the assistant was waiting on is still there and can be answered. A change the assistant had already made before the reload is not made a second time. This needs the content service that keeps a turn running across a reload; with an older one, a reload stops the turn as before.

- [#1157](https://github.com/valbuild/val/pull/1157) [`d88088a`](https://github.com/valbuild/val/commit/d88088a15edbc4e5b608fa23236c12938c339cb1) Thanks [@freekh](https://github.com/freekh)! - **The assistant's chat reads in the order things happened, and reads the same after a reload.** A turn now shows the assistant's thinking and text as they come, then the tools it ran, then more text, each where it happened, instead of every tool of the turn above all of its text. A long run of tools still collapses into one group, in place.

  Reloading the page, or opening a chat again from History, now brings back every message, every tool call with its status and what it was about, the thinking, the code-mode and guide cards as they were left, and the line under each reply, in the same order. This needs the content service's new chat transcript. With a content service that does not have it yet, or for chats from before it was kept, the chat is shown as before.

## 0.159.3

### Patch Changes

- [#1101](https://github.com/valbuild/val/pull/1101) [`031df11`](https://github.com/valbuild/val/commit/031df11ccf79cdde27d255a48c8e886b3ef184d4) Thanks [@freekh](https://github.com/freekh)! - **The assistant's chat no longer gets stuck after it is opened again mid-answer.** Picking the open chat from History while the assistant was still answering made the answer vanish, and if the assistant then asked for code mode or asked a question, that card was never shown. The chat stayed blocked waiting for it, and every new message was refused with "Someone else is asking in this chat" until a new chat was started. Opening the chat that is already open now leaves it as it is, and opening another chat stops the answer that is running first.

- [#1155](https://github.com/valbuild/val/pull/1155) [`f0e04a8`](https://github.com/valbuild/val/commit/f0e04a81d923fe03f6d392809bdee546acda17f2) Thanks [@freekh](https://github.com/freekh)! - **Code mode talks about what you see, not the files it changed.** The assistant still works on the code precisely. When it tells you what it did, it describes the change as it looks on the page ("the buttons at the top of the front page are red now") or what you can now fill in, instead of listing files and classes. When something does not work, it says what you can do next. Ask which files changed, or write like a developer, and it answers like one.

- [#1153](https://github.com/valbuild/val/pull/1153) [`6398d77`](https://github.com/valbuild/val/commit/6398d77b6e8a540826d77a3a7604e966d69c3d37) Thanks [@freekh](https://github.com/freekh)! - **The first turn in code mode knows your site.** When a conversation from the site carries on in a proposal by itself, it now waits (up to 5 seconds) for the Studio to read the project's `AGENTS.md` and its map of files before it is sent. Before, it went out the moment code mode came on, before they were read, so the assistant searched the whole site for files the map would have named, at the cost of many extra tool calls for a small change. A message you write yourself is never held.

- [#1154](https://github.com/valbuild/val/pull/1154) [`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74) Thanks [@freekh](https://github.com/freekh)! - **Code mode reads `AGENTS.md` files in your project's folders.** Besides the `AGENTS.md` (or `CLAUDE.md`) at the root, a project can now keep instructions for one part of its code in that folder, for example `src/components/AGENTS.md` for how components are styled. The assistant gets them when it works there: with the files of an element you pick, and with its first read or edit in that folder in each turn. So a folder can say as much as it needs to without making every message longer. Every `AGENTS.md` from the root down to the file applies, outermost first.

- [#1154](https://github.com/valbuild/val/pull/1154) [`1e122fa`](https://github.com/valbuild/val/commit/1e122fa8fe7c8f45b572fefb69a94d78ba8a3f74) Thanks [@freekh](https://github.com/freekh)! - **In code mode, the assistant gets a picked element's code up front.** When you pick something in the preview and ask for a change to how it looks, the assistant is now given the components it is drawn by (for a hero's button: the button, the row it sits in and the section) and the stylesheet that styles it, along with the text of those files. It no longer has to read through them one at a time, so a first change like "make these buttons red, with more space between them" can start with the edit. Whole files only, about 16,000 characters at most and the nearest first. Anything that does not fit is named, so the assistant can read it.

  The page has to be on this version of Val for the components around the element to be found. On an older one, only the element's own file is given, as before.

- [#1153](https://github.com/valbuild/val/pull/1153) [`6398d77`](https://github.com/valbuild/val/commit/6398d77b6e8a540826d77a3a7604e966d69c3d37) Thanks [@freekh](https://github.com/freekh)! - **The assistant no longer explains a preview it read wrong.** `read_page` now says whether the page shows the assistant's latest change, and tells it to wait for that change when it does not. The code-mode instructions also say not to explain a preview that is missing a change with how React, hydration or builds work unless a tool said so. Before, an assistant that read an older page could tell you that "React doesn't repair mismatched inline styles when it hydrates", which is not how a quick preview works.

## 0.159.2

### Patch Changes

- [#1150](https://github.com/valbuild/val/pull/1150) [`b80ff2b`](https://github.com/valbuild/val/commit/b80ff2b30bff98d59a65606d73cdbb28f9961a59) Thanks [@freekh](https://github.com/freekh)! - **Code mode builds your change by itself.** Once the assistant has finished a turn and the change has settled, the Studio asks Val Build to build the proposal, so the preview shows the change on the server as well as in the browser, without pressing Build. The quick preview still shows the change within seconds first, and the Build reuses its work.

  - **The page check reads the built page**, not the quick preview, so it no longer has to guess which changes a quick preview cannot show (new or removed pages, dependencies, content schemas, server code). A change that does not build is reported as a problem to fix, in the builder's own words.
  - **Adding packages says what is happening.** While Val Build works out the versions and installs them, a line above the message box says which step it is on and roughly how long it usually takes, and offers **Fix it** if they could not be installed.
  - Only on projects Val Build builds: elsewhere nothing changes, and the Build button works as before.

- [#1152](https://github.com/valbuild/val/pull/1152) [`7036b69`](https://github.com/valbuild/val/commit/7036b69b3e3bb700573fe56bca03eb8d25c40d9d) Thanks [@freekh](https://github.com/freekh)! - While Val Build installs the packages a code change adds, the Studio now shows how far it has got: how many packages are installed and downloaded, how many jobs are ahead of it, or which step of building the dependencies it is on.

- [#1148](https://github.com/valbuild/val/pull/1148) [`dba72b9`](https://github.com/valbuild/val/commit/dba72b9f406484667fb6ee882ffa28af7f3c38cc) Thanks [@freekh](https://github.com/freekh)! - The Studio no longer builds a proposal itself. Val Build builds every hosted project's proposals and quick previews, so the builder tab Safari and iPhones opened for a proposal's Build or quick preview is gone, and so is building one in the page. If Val Build says it does not build a project, Build and an asked-for quick preview now say so, keep the proposal as it is, and say what to do, instead of building in the browser.

  Publishing is unchanged: a publish that needs a build is still built in the Studio's tab, and in a builder tab where the page cannot build.

  `buildProposal` and `buildQuickPreview` are removed from `@valbuild/shared/publish`; `buildProposalOnServer` is how a proposal is built.

## 0.159.0

### Patch Changes

- [#1137](https://github.com/valbuild/val/pull/1137) [`24b5675`](https://github.com/valbuild/val/commit/24b56751539aeb1eb6c2e54cc9995ada291fbc22) Thanks [@freekh](https://github.com/freekh)! - Three fixes to what the Studio shows:

  - **One question at a time when the assistant needs code.** On the site, a code change the assistant tried before asking (`edit_file`, `write_files`, `build_proposal`) used to open **New proposal** by itself, over the assistant's own "Turn on code mode" card. The refusal now sends the assistant to that card, and nothing opens until you answer it.
  - **A failed publish says what happened.** When publishing failed on Val's side, the Studio showed the raw log line, e.g. "verify failed 3 times: The canary could not be published (503)." It now says your changes were not published and are kept, with the raw text under **Details** and **Try again** beside it.
  - **A live site is Live.** A site whose first build was made by its platform (a new site from a template) showed "No deploys" until something was published from Val. It now shows **Live** while the site serves a build.

## 0.158.4

### Patch Changes

- [#1142](https://github.com/valbuild/val/pull/1142) [`21aba0d`](https://github.com/valbuild/val/commit/21aba0d74e85644335c86131a9cc0cc0acc8baac) Thanks [@freekh](https://github.com/freekh)! - The assistant's code-mode tools say what went wrong, and no longer hang or lose work:

  - A failed tool answer now carries a `code` (`network`, `timeout`, `signed-out`, `code-mode-off`, `inputs-moved`, `proposal-moved`, `page-reloaded`, …) and a `retry` hint beside its message, so the assistant can tell "try again" from "fix the code" from "ask the person". The failed call's row in the chat shows as failed.
  - Code tools and `quick_preview` give up with `timeout` instead of waiting forever when nothing answers. A read that got no answer, or that the page reloaded under, is made once more by itself.
  - A page that reloads while `read_page` is reading it is asked again at once, instead of failing after 5 seconds.
  - A code change is no longer written over a change someone else made to the same file since the assistant read it — another tab's change, or a content edit saved just before the write. The write is refused with `proposal-moved`, and the assistant reads the file again. This needs Val's hosting to check what a staging was made from (valbuild/home); with an older content service nothing changes.
  - With debug on (`localStorage["val:debug"] = "1"`), the turn trace counts failed tool calls by their code.

- [#1130](https://github.com/valbuild/val/pull/1130) [`c87baac`](https://github.com/valbuild/val/commit/c87baac4730cc27890c93fdac8a98a3eb9c627f9) Thanks [@freekh](https://github.com/freekh)! - The guided tour draws its box around what it is pointing at again

  The Studio's own tour dims the screen and should outline the button or panel each step is about, but the outline was never drawn: the dimming replaced it. On a dark Studio that left nothing to show where to look. Each step now has a clear line in the project's accent colour around what it points at, on phones and on wider screens.

  On a phone, the Review step now points at the small arrow next to Publish, which is where Review is there, and the last step points at your account, which is where the tour is kept. Both used to point at nothing.

- [#1136](https://github.com/valbuild/val/pull/1136) [`4da57cb`](https://github.com/valbuild/val/commit/4da57cb81aea0ee7b42240d249633dc542540358) Thanks [@freekh](https://github.com/freekh)! - Everything a tour points at is opened for it first

  When a step of the guided tour, or a guide from the assistant, points at something inside a closed menu or panel, the Studio now opens it before outlining it: Review in the sheet behind the arrow on a phone, New page in Pages, a page inside a collapsed folder, a data file, a field on a page that is not open, the language picker, the page preview. Something scrolled out of sight or under the top bar is scrolled into view. A step that asks you to open something yourself still leaves that to you.

  Settings at the foot of the desktop rail can now be pointed at too.

- [#1131](https://github.com/valbuild/val/pull/1131) [`3a913d9`](https://github.com/valbuild/val/commit/3a913d94fe24fc1aabb1ae6986c6e438415d18d9) Thanks [@freekh](https://github.com/freekh)! - Settings → Updates says when **Minor versions** and **Full update** are on hold. Val Build pauses them for every project when the newest versions of the packages Val is built on break a site made from a template, and offers them again once a Val release supports those versions. The Studio shows Val Build's note in their place, instead of saying the site is up to date. Security fixes are not affected.

## 0.158.3

### Patch Changes

- [#1127](https://github.com/valbuild/val/pull/1127) [`19137e8`](https://github.com/valbuild/val/commit/19137e849dbc48ec01e425bf4dcaba33c80635c1) Thanks [@freekh](https://github.com/freekh)! - **A quick preview works on a site's first proposal.** Turning code mode on reloads the page in the Studio's preview, and the Studio handed the quick preview over at that moment. The reloading page never answered, so you waited 45 seconds for "The page did not take the quick preview". The Studio now hands a quick preview that is still waiting to the page that replaced the one it was sent to. If that page cannot take quick previews, you are told why at once instead of after the timeout.

## 0.158.2

### Patch Changes

- [#1126](https://github.com/valbuild/val/pull/1126) [`81875b3`](https://github.com/valbuild/val/commit/81875b32a0dc1fce95734592bcf5848c4eff83db) Thanks [@freekh](https://github.com/freekh)! - **The preview loads once after a browser restart.** Signing in, and turning preview on while signed in, now keep Val and draft mode switched on for as long as you stay signed in. They used to switch off when the browser closed, so after a restart the page in the Studio's preview sat on "connecting" for eight seconds and then loaded again. On Next.js, whose draft-mode cookie Val cannot give an expiry, one quick reload remains. Sessions from before this release pick the change up at the next sign-in.

  - **Val's cookies keep their expiry.** `@valbuild/next` and `@valbuild/tanstack` wrote `Expires` in a form browsers do not read, so every Val cookie, the sign-in included, lasted only until the browser closed. They now write an HTTP date.
  - `ValServerCallbacks.onEnable` is told when the session runs out (`onEnable(success, { expires })`), and TanStack's `valDraftMode().enable({ expires })` writes it. A custom `draftMode` for `@valbuild/tanstack` can take it too; one that ignores it behaves as before.
  - **A signed-out Studio no longer asks for remote file settings** after the login dialog is up. The answer could only be "signed out".

- [#1120](https://github.com/valbuild/val/pull/1120) [`f064c76`](https://github.com/valbuild/val/commit/f064c765d92db45ba4200aa0d412ec12b31d4b6d) Thanks [@freekh](https://github.com/freekh)! - **Code mode, from the site to the proposal, in one conversation.** When the assistant asks for code mode on the site and you choose a proposal, the proposal's Studio now opens with the conversation open, loads it without first showing an empty chat, and carries on by itself once code mode is on. It carries on once: a reload or a second tab sends nothing more. Only an id travels in the address, never words, so a link cannot make the assistant say anything.

  - **The assistant reads the page it changed.** A tool that changes the page in the preview (a content edit, `write_files`, `quick_preview`, a Build) now answers with a `renderId`, and the page notes which change it shows. `read_page` takes `at` (and `timeout_ms`, 60 seconds by default) to read the page only once it shows that change, through reloads, or says what it shows instead. An `at` that is not a render id is refused.
  - **The page check says "blocked" by itself** for a change a quick preview cannot show: a page added or removed, or a dependency added. Build the proposal to see those.
  - **An image the assistant writes is built as an image.** An SVG written with `write_files` and imported from a component no longer breaks the quick preview and the Build.
  - **A `?panel=ai` link opens the assistant** even while the Studio is still connecting; it used to close it again.

- [#1125](https://github.com/valbuild/val/pull/1125) [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a) Thanks [@freekh](https://github.com/freekh)! - **A change the assistant could not make shows as failed.** When the Studio refused one of the assistant's content changes (for example a value of the wrong kind), the tool row in the chat said it had completed, right beside the assistant's "Done!", and nothing was on the page. It now says "1 failed", so you can see the change did not happen and ask again.

- [#1112](https://github.com/valbuild/val/pull/1112) [`ba03e5c`](https://github.com/valbuild/val/commit/ba03e5c90f0456b36f4995ad217e4b694cff4bf5) Thanks [@freekh](https://github.com/freekh)! - **A publish from Val Studio no longer goes out without the site's styles.** A build in the Studio uses the live site's stylesheet, because the source Val stores holds no stylesheets. It could still publish a site with an empty stylesheet:

  - **On a proposal's preview** it read the stylesheet from the preview's own address, so one empty build of a proposal made every rebuild of it empty too. It now reads the live site's stylesheet, and its public files, from the site's address.
  - **When the live stylesheet could not be read**, it published with none. Now only a site that serves no stylesheet is published without one. Any other failure stops the publish and says to try again.
  - **When the site's styles are missing and the live site has none**, it published the site unstyled. It now stops and says how to get the styles back: publish from the repository with `val publish`, or restore a build that has them from History.

  `buildUserApp` reports the stylesheets the project's modules import that it was not given, as `missingStylesheets`.

- [#1124](https://github.com/valbuild/val/pull/1124) [`3ede551`](https://github.com/valbuild/val/commit/3ede551c81da3b14ad9fa46792ca9b5470f534c0) Thanks [@freekh](https://github.com/freekh)! - **The page check says "blocked" for a change to content modules.** A change to a `.val.ts` module's schema or content, or to `val.modules.ts`, is read by the site's server as it was last built, so a quick preview cannot show it. The page check now says so by itself and asks for a Build, rather than judging a page the change is not on.

- [#1124](https://github.com/valbuild/val/pull/1124) [`3ede551`](https://github.com/valbuild/val/commit/3ede551c81da3b14ad9fa46792ca9b5470f534c0) Thanks [@freekh](https://github.com/freekh)! - **The page check follows the assistant's newest change.** When the assistant changed the code again while the first change's quick preview was still on its way, the page check waited for a preview that would never come, and after two minutes said the change was not shown. It now checks the newer change once its quick preview is in front.

- [#1125](https://github.com/valbuild/val/pull/1125) [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a) Thanks [@freekh](https://github.com/freekh)! - **The assistant is told where a content change went wrong.** When the assistant's change names a place in the content that is not there, its answer now says which step is missing and what is there instead (for a page, the page's address), so it can put it right at once rather than guess. Such a refused change is no longer printed as an error in the site's console: it is shown in the chat already.

- [#1125](https://github.com/valbuild/val/pull/1125) [`89bb8c8`](https://github.com/valbuild/val/commit/89bb8c8beb633eb4b5004e15224d0666df2d9b3a) Thanks [@freekh](https://github.com/freekh)! - **When your session runs out, the Studio asks you to log in.** A session that ran out with the Studio open used to go unnoticed: your next change could not be saved, the status bar said only "Could not save", and the assistant said it had made the change. Now the first change refused because you are signed out shows "Log in required", with a Log in button that brings you back to the same page.

## 0.158.1

### Patch Changes

- [#1121](https://github.com/valbuild/val/pull/1121) [`c96ed62`](https://github.com/valbuild/val/commit/c96ed62fdf2b74c680d724c65d495d233ee49925) Thanks [@freekh](https://github.com/freekh)! - Adding the Studio to the home screen, fixed after trying it on iPhones:

  - **The Safari steps match Safari**: tap **Share**, then choose **Add to Home Screen** in the menu that opens.
  - **The guide fits on a phone.** On an iPhone 14 it ran off the screen; it now fits the visible screen, and scrolls where it is taller than that.
  - **A proposal is not added to the home screen**, because its address goes away when it is published or closed. In a proposal, **Add to home** says it is added from your site, and its guide shows the move from the proposal to your site before making it. **Continue** opens your site's Studio, where the guide opens again and says you were moved there.

## 0.158.0

### Minor Changes

- [#1064](https://github.com/valbuild/val/pull/1064) [`df0f024`](https://github.com/valbuild/val/commit/df0f02488c1c2efffd73adf35768286121a57ebe) Thanks [@freekh](https://github.com/freekh)! - See what your hosted site's server is throwing. Val Build now keeps the errors
  and warnings of sites it hosts — uncaught exceptions, `console.error` and
  `console.warn`, requests stopped for using too much CPU or memory, and 5xx
  responses — grouped, for 7 days, with which ones the build that is live now
  brought. Three ways to read them:

  - **In the Studio**, under Logs in the account panel (your avatar), for a
    project on Hosted: every request and what it printed, live, with the
    errors grouped a tab away. It opens where the preview is, or over the
    Studio on a phone.
  - **`val errors`** prints them for the project in `val.config`, newest first.
    `--verbose` adds stacks, `--json` gives Val Build's answer as is, and
    `--limit` caps how many. It uses your `val login`, or `VAL_API_KEY`.
  - **The MCP tool `get_site_errors`**, so an agent asked why a page is broken
    can read what the server said.

  Secrets, tokens and query strings are taken out before anything is kept, and
  `console.log` is not kept at all.

- [#1117](https://github.com/valbuild/val/pull/1117) [`19dec90`](https://github.com/valbuild/val/commit/19dec90192f5344379967cafeaff0edcedcc1666) Thanks [@freekh](https://github.com/freekh)! - The Studio can be added to the home screen. It then opens full screen at `/val`, without the browser's address bar, and starts faster.

  - **Install it from the account panel**, under **This device**: **Install app** on a computer, **Add to home** on a phone. In Chrome, Edge and on Android it opens the browser's install dialog. Safari on iPhone and iPad has no such dialog, so it opens a short illustrated guide to the Share menu instead, showing the icon the app will get.
  - **Your logo is the icon.** The project's logo from `s.settings()` (`theme.logo`) becomes the app's icon once it is published, if it is an SVG or a square image of at least 144 pixels (512 is best). Otherwise the icon is Val's.
  - **One app per site.** The Studio and its sign-in live on your site's own domain, so each site gets its own icon, named after its host.
  - **Faster start.** In the installed app, a service worker scoped to `/val` caches the Studio's own versioned scripts and styles, and keeps the last Studio page so the app still opens without a network. Content, drafts and patches are never cached. The Studio in a browser tab is unchanged.
  - **Nothing to set up.** The manifest, icons and worker are served by the `/api/val` route your app already has.

## 0.157.0

### Minor Changes

- [#1118](https://github.com/valbuild/val/pull/1118) [`3e6c0ad`](https://github.com/valbuild/val/commit/3e6c0ad11c0ef2f118f379c1ed08233a76d78acd) Thanks [@freekh](https://github.com/freekh)! - The assistant can show you how to do something

  Ask the assistant how to do something in the Studio, or where something is, and it offers to show you. Choose "Show me how" and it draws a box around each thing to click, one step at a time, with a short note beside it. The Studio stays usable underneath: each step moves on when you do it, and "Do it for me" does it for you if you would rather watch. Stop it from the chat or the card at any time. The assistant is told how it went, so it can carry on from there.

  On a phone the guide starts on the page, since the chat fills the screen, and "Back to chat" takes you back.

### Patch Changes

- [#1118](https://github.com/valbuild/val/pull/1118) [`3e6c0ad`](https://github.com/valbuild/val/commit/3e6c0ad11c0ef2f118f379c1ed08233a76d78acd) Thanks [@freekh](https://github.com/freekh)! - The guided tour works on phones

  On a phone, the tour's boxes were drawn around buttons hidden under the panel they had just opened, the assistant's step outlined part of the Data panel, and the steps after it were explained over the conversation. Each step now outlines something you can see: the panel itself, when the button that opens it is covered. The card is a sheet along the bottom (or the top, when the bottom would cover what it points at), and the steps after the assistant's go back to the page.

  Steps with nothing to point at, such as the welcome, also dim the screen behind the card again, on every screen size.

## 0.156.1

### Patch Changes

- [#1082](https://github.com/valbuild/val/pull/1082) [`156b58e`](https://github.com/valbuild/val/commit/156b58e6a268c704db8aac6eb6769e6cca518f2c) Thanks [@freekh](https://github.com/freekh)! - Discarding many changes is now one request, and a discard that only partly succeeds no longer leaves discarded changes on screen.

  When some of the changes could not be discarded, for example because one was part of a publish that was running, the Studio said nothing had been discarded and kept showing changes that were already gone. It now drops the ones that were discarded, keeps the rest, and says how many went through, with **Try again** (or **Cancel publish**) for the ones that are left. **Cancel publish** is offered again when a running publish holds a change: that refusal never reached the Studio before.

  `DELETE /api/val/patches` now takes its ids in the body (`{ "ids": [...] }`), and still accepts the `id` query parameters older Studio tabs send. When it answers 500 because some changes were refused, it now also says which ones it deleted (`deleted`) and the version it moved to (`headVersion`).

- [#1111](https://github.com/valbuild/val/pull/1111) [`604d91a`](https://github.com/valbuild/val/commit/604d91a54fbf19e319c39867217caad8bb2f7e8d) Thanks [@freekh](https://github.com/freekh)! - Code mode's checks are easier to live with:

  - The checks above the assistant's composer take a line, not the screen: when they still find problems, the bar says so in one line with Fix it, and what they found is folded under "What they found" (the assistant says it in the chat too). The checks can be hidden, passing or failing, and come back when they find something new. On a phone, what they found used to fill the screen with no way to put it away.
  - The page check no longer reports a change as missing when the page in the preview cannot show it yet. It used to wait 20 seconds for the change's quick preview and then read the page anyway, which was still the last build, and it read it also when the quick preview could not be made. Now it waits as long as a quick preview takes, and when the change is not on the page it says the page was not checked, and why, instead of sending the assistant back to fix what it already fixed.

- [#1109](https://github.com/valbuild/val/pull/1109) [`99b798c`](https://github.com/valbuild/val/commit/99b798ce785c11543891b58b3d53a66339953882) Thanks [@freekh](https://github.com/freekh)! - In a proposal, the main button says Publish once everything is saved

  When a proposal had nothing left to save and its preview was up to date, the main button stayed a greyed-out Save, and Publish was only in the menu beside it. It now says Publish, on a phone as well as above one, and pressing it opens the publish dialog, which shows what will be published and asks before anything reaches the site. If validation errors would stop the publish, the button says "Fix N" and takes you to them.

## 0.156.0

### Minor Changes

- [#1099](https://github.com/valbuild/val/pull/1099) [`0cf24ba`](https://github.com/valbuild/val/commit/0cf24ba78e5e0a86ed594b58ff7f7fb5e7fcc440) Thanks [@freekh](https://github.com/freekh)! - Review shows what your changes change, on the page itself.

  - **The differences are the page.** Review used to be a list of what was pending, with the differences in a dialog behind a button. It now opens on the differences, grouped by page and by content file, with only what changed: the words that changed in a text, the items that were added, removed, edited or moved in a list, the paragraphs that changed in a rich text.
  - **Lists read as lists.** Inserting an item is one line, where it used to read as every later item changing. Reordering says which item moved. Renaming a record entry or a page's address is one rename, not a removal and an addition.
  - **Inline or side by side.** A switch at the top shows each change marked in place, or the two sides in columns.
  - **Reverting has its own page.** "Changes and revert" leads to the pending changes as a list you can select from, revert, and (where the project has proposals) publish a selection of. It is at `/val/changes`; a link to `/val/review?compare=…` still lands on that change.
  - **In a proposal, Review is the same page**, comparing the proposal with the site. Its code changes are listed there whenever it has any, not only while code mode is on, so a proposal that changes only code has something to review. A page can be looked at before and after, side by side.

### Patch Changes

- [#1105](https://github.com/valbuild/val/pull/1105) [`7c47276`](https://github.com/valbuild/val/commit/7c472766183a425ef022e84d341e666c48a6bc3b) Thanks [@freekh](https://github.com/freekh)! - **Select & edit is now what Select starts in.** Turning Select on in the Studio's preview and clicking a text puts the caret in it, on the page; anything that is not a text still opens in the column, as before. The menu beside Select still has plain **Select**, which opens every field in the column, and the mode you choose is remembered per browser.

  If you had chosen Select & edit already, nothing changes. If you had not chosen, or had gone back to plain Select, Select is now Select & edit until you pick plain Select from the menu again.

## 0.155.0

### Patch Changes

- [#1081](https://github.com/valbuild/val/pull/1081) [`14548b9`](https://github.com/valbuild/val/commit/14548b907c16e66ee0e0131ae505aae4b336c74e) Thanks [@freekh](https://github.com/freekh)! - Experimental: a Components view in Val Studio

  When a project links components to its content with `s.object(...).component(() => import(...))`, the Studio's rail gets a **Components** button. It opens `/val/components`, where you can:

  - see every component side by side, rendered by your site on its `/val-preview` route, at phone, tablet or desktop width, in the preview's place, with Content and the Assistant opened from the top bar as beside a page;
  - search the content of the components, and open the use a match is in;
  - open **Pages** to see the components a page is made of, stacked in the order its content has them, with a list of components inside another nested under it;
  - pick content with the same **Select** as beside a page's preview, and with **Select & edit** type straight into a component's preview;
  - switch the Preview pane between **Page** and **Components** from the Preview button's menu;
  - jump to a component from the page (**Open in Components** in the controls over it) or from its fields (the **Show in Components** icon);
  - see the assistant's code changes in the previews as soon as code mode's quick preview has them;
  - open one and step through every place the content uses it (← and →), or see all of them side by side next to its examples;
  - edit the fields of the use on screen in the Content pane beside it, or click content in the preview to jump to its field;

  What is on screen is in the address, so a component, a use of it and a screen width can be shared as a link.

  `.component(load, { name: "Hero" })` names a component in the Studio. Without a name it is called after its object's literal field (`type: s.literal("hero")` is "Hero"), or the field it is used in.

  `.component(load, { examples })` takes a record of named examples, as stories are, rather than one `example`: `examples: { longTitle: {...}, empty: {...} }`. The Studio shows them as "Long title" and "Empty". The preview route takes one by name: `/val-preview?p=…&example=longTitle`.

- [#1097](https://github.com/valbuild/val/pull/1097) [`36154ff`](https://github.com/valbuild/val/commit/36154ff212e52523a635781c2843e88346a4a90f) Thanks [@freekh](https://github.com/freekh)! - A click on the page brings Content back when it was switched off or folded

  With Select on, a click on the page opens the field in Content. When Content had been switched off from the top bar, or folded to a strip to make room, the field opened in a column you could not see, so the click seemed to do nothing. Content now comes back with the field in it, and the caret in the field.

## 0.154.2

### Patch Changes

- [#1049](https://github.com/valbuild/val/pull/1049) [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff) Thanks [@freekh](https://github.com/freekh)! - Experimental: link an object to the component that renders it, and let Val render and arrange it

  `s.object(...).component(() => import("./Hero"))` links an object schema to a component. The link is type checked against the component's own props: when the object's fields are the props nothing else is needed, and for any other component a `props` function says how to make them.

  ```ts
  export const heroFields = s.object({
    type: s.literal("hero"),
    title: s.string(),
  });
  export const hero = heroFields.component(() => import("../components/Hero"));

  export const note = s
    .object({ type: s.literal("note"), title: s.string(), urgent: s.boolean() })
    .component(() => import("../components/Callout"), {
      props: (note) => ({
        heading: note.title,
        tone: note.urgent ? "warning" : "info",
      }),
    });
  ```

  `<ValComponentEditor value={page.sections} />`, from `@valbuild/tanstack` and `@valbuild/next`, renders a list of linked objects (or a single one) with their components, with no map from a `type` to a component to keep. It only accepts values that are linked: a list with a variant that has no component is a type error. It is optional, and a component can use it for a list of components of its own.

  In Val Studio, a list rendered this way can be arranged on the page itself: drag a section to another place, add one between two others, or remove one.

  This replaces the experimental `.render({ as: "component", component })` on objects. Move its `component` to the first argument of `.component()` and the rest of its options to the second.

- [#1086](https://github.com/valbuild/val/pull/1086) [`a52c184`](https://github.com/valbuild/val/commit/a52c184687849ba9c2c2a4929871b60502a6ee55) Thanks [@freekh](https://github.com/freekh)! - Signed out, the Studio's **Log in** button can be clicked again, including on a phone

  On a site with Tailwind CSS of its own, the signed-out Studio laid an invisible full-screen layer over its login dialog, so the **Log in** button could not be clicked or tapped and nobody could sign in. The dialog now has one backdrop, inside the Studio.

  A signed-out Studio also no longer asks the server for its remote file settings every five seconds while the login dialog is up. They are asked again only after a network error or a server error.

- [#1085](https://github.com/valbuild/val/pull/1085) [`6c26409`](https://github.com/valbuild/val/commit/6c2640966779e20931672dc78ff6e3c0d19e4183) Thanks [@freekh](https://github.com/freekh)! - The editor scrolls again while the Pages, Media or Data panel is open beside it. A click on the editor still closes the panel, and now also lands on what you clicked.

- [#1049](https://github.com/valbuild/val/pull/1049) [`d90b9e2`](https://github.com/valbuild/val/commit/d90b9e2f856d4023821698cd22b4fbbab046c2ff) Thanks [@freekh](https://github.com/freekh)! - **Typing in the Studio no longer stutters.** A field saves a moment after you stop typing, and every couple of seconds while you keep going. Each of those saves used to redraw the whole Studio, several times over, and again when the server confirmed it, so typing froze for a moment in the middle of a word. A save now redraws the field you are typing in and the few places that show it: the save indicator, the count on Review and Publish.

  On the page this was measured on, one save went from redrawing about 13,000 components to about 300.

## 0.154.1

### Patch Changes

- [#1079](https://github.com/valbuild/val/pull/1079) [`37e4f39`](https://github.com/valbuild/val/commit/37e4f390d1fd6a930488c9487de43f8c1a390122) Thanks [@freekh](https://github.com/freekh)! - The assistant no longer goes quiet while it works out a change.

  - While it thinks, the chat shows one line of what it is thinking about. The line goes away as soon as it starts to answer or to do something. (Claude models only.)
  - When it starts to change a file, the chat says so at once, with the file's name: "Changing the code: src/components/Hero.tsx…". Before, nothing showed until the whole file had been written, which could take many seconds.

  Both need a content server that sends them; with one that does not, nothing changes.

- [#1069](https://github.com/valbuild/val/pull/1069) [`245843e`](https://github.com/valbuild/val/commit/245843ec527212dc31c6e1da1f0bd5f9d99cf8d3) Thanks [@freekh](https://github.com/freekh)! - The assistant makes a code change in fewer steps.

  In code mode, the assistant now starts with a map of your project: which file serves each route, which Val modules there are and which components use each one, and the files by folder. It no longer has to list and search the project before it can open the file a change is in.

  - It reads the files a change needs together, and makes all of the change's edits together, instead of one at a time.
  - A change to a component or a style no longer starts by reading every schema, and is no longer followed by a content check it did not need.
  - When you point at something in the preview, the assistant is told which file renders it.

  Nothing changes for content editing outside code mode.

- [#1070](https://github.com/valbuild/val/pull/1070) [`d4e514f`](https://github.com/valbuild/val/commit/d4e514f9eac2f014fc07aa768787d637898dc744) Thanks [@freekh](https://github.com/freekh)! - Code mode no longer flashes while the assistant changes code.

  A second after every file the assistant wrote, the Studio made a quick preview and showed it by loading the page again, so the preview went blank for most of a second once per write, each time for a change that was only half made. A change of three edits was three blank pages.

  - **One quick preview per change.** It starts when the assistant's turn ends, or when its writes have paused for four seconds, and it shows what the last write left. A burst of edits is one quick preview, not one each. A change staged outside a turn, or by someone else in the proposal, is still shown at once.
  - **The page you are looking at stays until the new one is ready.** A new quick preview, and a new build, load behind the page on screen and replace it once they have rendered, at the same place and scroll position. Nothing is swapped in while you are typing in the page, as before. A reload you ask for still reloads in the open.
  - **It starts sooner.** The quick preview is asked for with what the write itself answered. The proposal was read twice on the way before, with a second's wait in between.
  - **Half the work on Val Build.** Each quick preview was asked for a second time when the page it was shown in came up, and thrown away. It is asked for once.
  - The editor no longer re-reads every field after a write that changed no `.val.ts`.

- [#1072](https://github.com/valbuild/val/pull/1072) [`def1434`](https://github.com/valbuild/val/commit/def1434324a0b3e26202148cb11726e02bd5bffe) Thanks [@freekh](https://github.com/freekh)! - The assistant's code tools answer faster in a proposal.

  - **Reading costs no request after the first.** The Studio keeps the proposal's project in the tab for the life of the chat, instead of fetching the site's source and the proposal's files again for every `read_file`, `search_code`, `list_files`, `edit_file`, `format_files` and `lint`. It is read again when someone changes the proposal, when the site is published, and after the assistant's own changes.
  - **A change is one or two requests instead of four.** `edit_file`, `write_files`, `format_files` and `lint` with `fix` no longer ask whether code mode is on before each write: Val's server already refuses a write while it is off, and the assistant is still told who turned it off. Before a file is edited, the Studio asks what the proposal stages now, so a change someone else made to it is edited rather than overwritten.
  - **A change does not wait for the schema to be re-read unless it can change it.** Only a write to a `.val.ts`, `val.modules.ts`, `val.config.ts` or a file they import waits for the Studio to evaluate the Val modules. A component, a stylesheet or a route is answered at once, and several edits in one reply are evaluated together rather than one after another.

## 0.154.0

### Minor Changes

- [#895](https://github.com/valbuild/val/pull/895) [`d85f2d7`](https://github.com/valbuild/val/commit/d85f2d75c3dd2732ad1fb9f0c6c0023f4f5de834) Thanks [@freekh](https://github.com/freekh)! - Set a hosted project's variables and secrets from the Studio: **Settings › Variables**.

  The tab shows Val Build's own `<val-env-vars>` for a project connected to Val Build, the same panel as the project's **Variables** page in Val Build:

  - **Variables** are configuration, such as an API's address or a feature flag. Their values are shown and edited in place. Names starting with `PUBLIC_` reach the browser as `import.meta.env.NAME`; every variable is `process.env.NAME` on the server.
  - **Secrets** are credentials. A secret is sealed in the browser it is typed into before it is sent, and nobody can read it back. On the server it is `process.env.NAME`; it never reaches the browser.

  A change is live on the site within a minute, with no build. Owners and developers can change them; everyone in the project can see the variables and the secrets' names. A project on its own hosting is told to set them at its host.

### Patch Changes

- [#1073](https://github.com/valbuild/val/pull/1073) [`d2956df`](https://github.com/valbuild/val/commit/d2956df9d82f7cba1cd26a754ccbd0fa10a5d641) Thanks [@freekh](https://github.com/freekh)! - The assistant in code mode checks its changes beside the conversation, not in it, so you can keep going while they run.

  - After each code change, the Studio typechecks and lints the proposal in the background. Whatever those checks find goes with the assistant's next tool answer, whichever tool that is, once for each version of the files.
  - A page check, which is a second assistant on a smaller model, reads the preview once the assistant's turn ends, or after 30 seconds without another change. It only reads: it never changes code or content, and never clicks. Its report reaches the assistant the same way, and only while it is about the files as they are now.
  - The assistant no longer waits for a typecheck in the middle of a turn. It stages the change, says so and ends its turn, and the checks report back afterwards. A turn in code mode ends as soon as the change is in the preview, so you can write your next message sooner.
  - The assistant can start a page check itself with `verify`, saying what to look at, and send a running one a note with `message_verifier`.
  - When a check finds a problem after the assistant's turn has ended, the Studio sends it the findings in a turn of their own. The chat shows that message as a notice, not as yours. If you have a message waiting, nothing extra is sent: the findings go with your message.
  - A bar above the composer shows each check as it runs, and when the assistant is fixing what one found.
  - The assistant gets at most 2 of these automatic fixes for each message you send, and none when its last fix changed nothing the checks find. After that, the bar lists what is still wrong, and **Fix it** asks for it as your message. At most 3 page checks run per message, so the checks and the assistant cannot keep each other going.

- [#1060](https://github.com/valbuild/val/pull/1060) [`c71a92c`](https://github.com/valbuild/val/commit/c71a92ccc40eed16c9b2669d6b26efee51240eea) Thanks [@freekh](https://github.com/freekh)! - The assistant can now use the page in the preview, not only read it. A new `interact_page` tool opens a path on the site, clicks an element, types into a field, presses a key (Enter, Escape, Tab, the arrows), or shows the page at phone, tablet or desktop width — and answers with the page as it is afterwards: it waits for the page to settle (no changes and no requests in flight for a moment, at most 15 seconds), then gives the page's outline, whether the address or title changed, and what the page logged as going wrong since. When the page is still busy after that, the answer says so instead of describing it as finished. The assistant is told to use it to check its own changes: after a quick preview or a build, open the route, try what changed, and read the log.

  The preview is the real site, talking to its real backend. What is enforced:

  - **Every click, and every Enter or Space, asks you first.** A card in the chat — written by the Studio, not the assistant — names the element as the page shows it (its label, what it is, the page it is on, and whether Enter would submit its form), and nothing reaches the page until you allow it. Allow does exactly that, once, on that element; if the element changed in the meantime, you are asked again.
  - **While the assistant types, presses other keys, or waits for a page it opened or resized to settle,** requests the page makes with any method but `GET`, `HEAD` and `OPTIONS` are held until the page settles, and a card shows each one — its method, its address and an excerpt of what it sends. Allow sends exactly those, as they were; Don't allow, or stopping the answer, drops them and the page sees them fail.
  - **Sends of data to another site** (`POST`, `PUT`, `PATCH`, `DELETE`, forms, beacons) are refused, and so are links and forms that go to another site or open a new window. It never types into a password field.
  - After a web search in the same answer, the assistant asks before it uses the preview at all.

  What is **not** covered:

  - requests a page sends while it loads, after `open` or after any navigation, and requests sent later on their own (an autosave after a delay);
  - requests made through a `fetch` or `XMLHttpRequest` the page's code captured before the action (some libraries do this), and XHRs opened before it;
  - `GET`, `HEAD` and `OPTIONS` requests — a `GET` to another site can still carry data in its address — and image or script loads;
  - WebSockets, workers and embedded frames;
  - script navigations and redirects, which can still leave the site; and plain links, which can have side effects of their own, such as a logout or unsubscribe link.

  The ask-first rule is `interact_page`'s, not the whole session's: `quick_preview` runs code the assistant wrote in the preview, and what that code does is not asked about.

  Reading pages needs no permission. Width changes use the preview's own device switch, so you see the same width the assistant does.

  Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to get `interact_page`; with an older one, the tool says at once which package to update.

- [#1065](https://github.com/valbuild/val/pull/1065) [`9ee9bdf`](https://github.com/valbuild/val/commit/9ee9bdf8f1feb57b2ab2f70c82a8c839256f8687) Thanks [@freekh](https://github.com/freekh)! - You can now redirect the assistant while it works, without pressing Stop. A message you send while your own question is being answered goes to the assistant at once, and it reads it at its next step: "only the blog posts, not the pages" changes the answer that is already under way.

  - The message shows in the chat straight away, marked "Sent; the assistant will read it at its next step". Once the assistant has it, it becomes an ordinary message, in the place it was read: between what the assistant did before it and what it did after.
  - Once sent, it cannot be edited any more, and the chat says so.
  - If the answer finishes before the assistant takes another step, the message is sent as your next question, in the order you wrote it.
  - If the assistant cannot take it right now (for example, because five messages are already waiting), it says why and queues the message instead: it is sent when the answer is done, and you can edit or remove it in the queue until then.
  - A message is only ever sent to the chat it was written in. If you open another chat while the assistant is still working, what you sent stays with the first chat; anything that chat's answer did not get to read is kept for you, with Edit and Remove, and is not sent anywhere by itself.
  - If the turn fails and you press Retry, the question is asked again together with the messages you sent into it, in order.
  - Pressing Stop puts anything the assistant has not read yet back in the queue, where it waits for you, as queued messages always have.
  - With a content server that cannot do this yet, nothing changes: after a few seconds without an answer, the message waits in the queue and is sent when the answer is done, as before.

  In a proposal's shared chat, a message you write while someone else's question is running still waits for it to finish.

- [#1053](https://github.com/valbuild/val/pull/1053) [`af4f6fc`](https://github.com/valbuild/val/commit/af4f6fc2b2f344ca474fc80664365a6fac4325b1) Thanks [@freekh](https://github.com/freekh)! - **Select & edit.** Text can now be edited where it is, in the Studio's preview, instead of in the column beside it. Select has a menu beside it with two modes:

  - **Select** opens the field you click in the column, as before. It is the mode Select starts in.
  - **Select & edit** puts the caret in the text you click, on the page. The mode you used last is remembered per browser.

  In Select & edit:

  - **Strings** — a headline, a label, a link's words. Enter ends the edit (in a `.multiline()` string it is a new line), Esc ends it too.
  - **Richtext** rendered with `ValRichText` — type and delete anywhere, Enter splits a paragraph, heading or list item, Backspace and Delete join them. Formatting controls float beside the text: bold, italic, strikethrough, links, headings and lists, whichever the field's schema allows. They are the same controls the field has in the column, and pressed with only a caret they apply to what you type next. Undo and redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y) go back over typing, Enter, Backspace and the controls alike.

  The caret goes in as you click, so you can start typing straight away. A text you have emptied stays on the page as a line you can click while Select is on, in either mode, so you can pick it or type in it again; with Select off the page is laid out as before.

  While you type, the "On this page" column scrolls to the same field and shows it selected, with what you type appearing in it. A validation error for the field shows by the text on the page as well as in the column, and goes when you fix it. Zooming the preview, fitting it or changing its width does not end the edit: the caret stays in the text and you can keep typing. Reloading the page, changing its address or leaving the preview ends the edit, and what you typed is saved.

  Everything else still opens in the column when clicked: a field that is not a text (an image, a number, a date), a text the page shows as part of something larger (inside a sentence, in an `alt` or `href`), a richtext rendered with a `transform` that changes its structure, and a `readonly` field. Images cannot be added to a richtext from the page yet.

  Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to use it. A site on an older version is unaffected: in either mode, every click opens the field in the column.

- [#1067](https://github.com/valbuild/val/pull/1067) [`70bd897`](https://github.com/valbuild/val/commit/70bd89741d23f89407ddab56de2a70ad62e79fee) Thanks [@freekh](https://github.com/freekh)! - Two answers from `/api/val/patches` no longer tell the Studio something false when the content service behind it fails part of the way.

  - **Discarding a change while the content service is down no longer looks like it worked.** If the content service answered with an error or could not be reached, `DELETE /api/val/patches` answered 200 with every patch as deleted. The Studio then forgot changes that still existed: a reload brought them back, and the next publish could ship a change you had discarded. It now answers 502 with the content service's reason, and the Studio keeps the change and says the discard failed.
  - **An edit made while someone else is editing is no longer stuck unsaved.** A batch of edits is saved one patch at a time, so another editor's change can land between two of yours. When it did, the server answered the conflict without saying the first patch had been saved, the Studio sent that patch again, and the content service refused it as one it already had. The save then retried forever and the edit after it was never saved. The conflict now names what was saved, as the other partial failures already did, and the Studio sends only the rest.

- [#961](https://github.com/valbuild/val/pull/961) [`7f49d72`](https://github.com/valbuild/val/commit/7f49d72b5d2a447025cfec474ff1d85b21e4333e) Thanks [@freekh](https://github.com/freekh)! - An upgrade proposal no longer lists packages as `6.0.3 → 6.0.3`. When an upgrade only raises a package's version range (pnpm moves `^6.0.2` up to `^6.0.3` when 6.0.3 is already installed), the list now reads `typescript range ^6.0.2 → ^6.0.3`. And the notice names Val's version only when Val's version moved, instead of "This proposal upgrades Val 0.150.0 → 0.150.0".

## 0.153.6

### Patch Changes

- [#1046](https://github.com/valbuild/val/pull/1046) [`a561665`](https://github.com/valbuild/val/commit/a5616659c202eaa5ad61e1a035c9b9ca2a007e9a) Thanks [@freekh](https://github.com/freekh)! - The Studio's assistant changes code more carefully and reads less to do it:

  - **Small code changes stay small.** A new `edit_file` tool replaces one exact piece of a file instead of rewriting the whole file, so a one-line change no longer risks a truncated or accidentally rewritten file. It asks before running after a web search, like every tool that changes code.
  - **Long files are read in parts.** `read_file` takes `offset` and `limit` (in lines) and says where the part is in the file; a file too long for one answer says where to read on.
  - **In code mode, the assistant talks to you as someone working on the code.** It names files, components and schemas by their real names instead of avoiding technical words. Outside code mode, nothing changes for content editors.
  - **Your project's instructions are followed.** In code mode the assistant reads `AGENTS.md`, `CLAUDE.md` and `.claude/CLAUDE.md` at the root of your repository, when they are there, and follows them when it changes your code.
  - **Large content no longer overwhelms the assistant.** Answers from reading schemas, content, search results, validation errors and pending changes are capped; when something is left out the assistant is told what and how to ask for it. `get_all_schema` can ask for named modules, and `get_source` for one path in a module.

- [#1047](https://github.com/valbuild/val/pull/1047) [`00b13fe`](https://github.com/valbuild/val/commit/00b13fe0ed9adc2ce22b3e9827e9fa5b10d5bfdf) Thanks [@freekh](https://github.com/freekh)! - The assistant can now see what went wrong on the page in the preview. A new `read_page_log` tool reads the page's console errors and warnings, uncaught exceptions, unhandled promise rejections, images, scripts and stylesheets that did not load, and `fetch` requests that failed or answered 400 or more, so a section that is blank because its component threw no longer looks like a section with nothing in it. Every `read_page` answer also counts them, and names the Val modules the page read. The log is kept only in the Studio's preview, never on a visitor's page, and leaves Val's own requests and log lines out.

  The preview now says which requests it answers. When the site runs an older `@valbuild/next` or `@valbuild/tanstack` than the Studio, a page tool it cannot answer fails at once with which package to update, and to which version, instead of waiting for an answer that never comes. Update `@valbuild/next` or `@valbuild/tanstack` together with the Studio to get `read_page_log`.

- [#1057](https://github.com/valbuild/val/pull/1057) [`79b4452`](https://github.com/valbuild/val/commit/79b4452441ae2a9442f1217cca372f2d7cebd5a4) Thanks [@freekh](https://github.com/freekh)! - Security fixes. Update if you run Val's dev server, or have deployed a site without `VAL_API_KEY` and `VAL_SECRET`.

  - **`/api/val/files` serves media only.** It answered any path in the project, without a sign-in: `/api/val/files/.env` returned the file. It now serves files under `/public`, and their drafts, and nothing else.
  - **An upload cannot be written outside Val's patch store.** A file's path and a patch's id are checked before anything is written or read, so a path with `..` in it is refused.
  - **In local filesystem mode, the API answers only your own Studio.** A request from another site's page is refused, and so is one addressed to a host name that is not `localhost` or an IP address. If you develop on another name (`my-app.test`, a tunnel that passes its own `Host`), list it in the `VAL_ALLOWED_HOSTS` environment variable, comma separated.
  - **A deployed site without credentials no longer serves the API.** Without `VAL_API_KEY` and `VAL_SECRET` an app runs in local filesystem mode, which has no sign-in. With `NODE_ENV=production` it now refuses, and says what to set.
  - **`redirect_to` stays on your site.** `/api/val/logout`, `/enable`, `/disable` and `/authorize` redirected to any URL they were given. They now accept a path, or a URL on the same site.
  - **Draft mode is turned on after sign-in**, not when the sign-in starts, so a visitor who is not signed in can no longer switch it on.
  - `image-size`, `simple-git` and `zod` are updated past their published advisories.

- [#1058](https://github.com/valbuild/val/pull/1058) [`3944e3e`](https://github.com/valbuild/val/commit/3944e3e3c33678bca2a0aa46fcc0f4adbf8c2ba5) Thanks [@freekh](https://github.com/freekh)! - The menu Val draws over your site has been simplified and can now be moved anywhere:

  - **Drag it to any edge, on desktop or on a phone.** Let go and it snaps to the nearest edge of the screen, staying as far along that edge as you left it. It snaps to the exact middle when you drop it near the middle. Where you put it is remembered, and existing positions carry over.
  - **Fewer buttons.** The bar now has the Val circle, **Studio** (with the count of pending changes or errors), **⋯** and **✕**. **⋯** holds the position (eight presets, if you would rather pick than drag), light or dark mode, and **Exit preview mode**. **✕** turns Val off on the site. Outside preview mode the bar also has **Enable preview mode**.
  - **Editing moves to the Studio.** The overlay no longer has its own select mode, edit window or assistant chat. Use **Studio** to edit the page you are on.
  - **Smoother animation.** It opens and closes as a single pill growing from its circle. It no longer pauses and then snaps shut, the circle stays round, and it no longer jumps between two bars when preview mode changes.

- [#1054](https://github.com/valbuild/val/pull/1054) [`a8a1056`](https://github.com/valbuild/val/commit/a8a105620849ff73b91aff1492c39548926a7a7f) Thanks [@freekh](https://github.com/freekh)! - In code mode:

  - **Build progress.** While Val Build builds the preview, the Studio shows how far it is: waiting in the queue, then the builder's steps ("Building the site"), then checking the page and serving it. The refresh button beside the preview fills as a ring as the build goes, and its tooltip says the step and the percent.
  - **The preview's refresh button is just the icon.** The words that sat beside it ("Up to date", "Save to update", "Updating 42%") are gone. The state shows on the icon itself: it turns while updating, fills as a ring while building, shows a dot when Save would update the preview, and turns red when the preview could not be updated. The tooltip and screen readers still say it in words.
  - **The `</>` button on the site** is the same size as the other buttons in the top bar.

- [#1050](https://github.com/valbuild/val/pull/1050) [`2c98fcc`](https://github.com/valbuild/val/commit/2c98fcc776f15c979dae74a1a86ca91cad70e7de) Thanks [@freekh](https://github.com/freekh)! - The Studio's assistant no longer offers `screenshot_page` for now: its picture was not always of the page as it is after the latest change. `read_page` still gives it the page's text, order, sizes and computed styles.

- [#1059](https://github.com/valbuild/val/pull/1059) [`0dd664f`](https://github.com/valbuild/val/commit/0dd664f7bde9bfb552ecd643b2345998c69d5914) Thanks [@freekh](https://github.com/freekh)! - Compare: adding a clause after a word no longer strikes out the word. The highlighted difference between two texts treated `code` and `code,` as different words, so "…with your code" against "…with the code, and stays editable" showed "code" as replaced. Punctuation that ends a word is now compared on its own.

## 0.153.5

### Patch Changes

- [#1037](https://github.com/valbuild/val/pull/1037) [`0176db3`](https://github.com/valbuild/val/commit/0176db30d8d621002cf72025b063b6f62b79b00d) Thanks [@freekh](https://github.com/freekh)! - The assistant's default model is now chosen by Val Build, not built into the Studio, so it can change for every project without a Val upgrade. It starts on the newest Claude Sonnet the project's Anthropic key can reach, or, with only an OpenAI key, the newest GPT of OpenAI's balanced tier (such as `gpt-6.1-sol`). A model an editor has picked themselves is still remembered and still wins. The built-in fallback catalog, used only when the models cannot be listed, now offers the Claude 5.5 models.

- [#1042](https://github.com/valbuild/val/pull/1042) [`aa26301`](https://github.com/valbuild/val/commit/aa26301afae68d31f37341b84ee3fd23ee532b45) Thanks [@freekh](https://github.com/freekh)! - **Code mode on the site.** On a project Val Build hosts, `</>` on the site no longer asks you to choose or start a proposal: one press turns code mode on for the site, and the assistant can change the site's code there. Everything waiting to be published goes with it, so a schema change and the content it affects stay together, and the site changes when you publish, after a build and a check that the site still renders.

  It is on by default. A project's owners and developers can turn it off in Val Build (the project's page, Publishing, "Code mode on the site"). With it off, `</>` lists proposals as before.

  The assistant's "Turn on code mode?" card on the site does the same.

- [#1045](https://github.com/valbuild/val/pull/1045) [`6b3f4c5`](https://github.com/valbuild/val/commit/6b3f4c53ad51a86027654f64da5fb332f40df37f) Thanks [@freekh](https://github.com/freekh)! - The assistant can ask you to turn on web search, when it needs it.

  If **Search the web** (Settings → Assistant) has not been decided yet and a question needs something from outside your project, the assistant now asks you to turn it on. The question comes from Val, with the assistant's reason quoted.

  - **Turn on web search** turns it on for the project. Searching works from your next message.
  - **Don't turn on** turns it off, and the assistant will not ask again.
  - Closing the card decides nothing.

  If web search is off, the assistant never asks. The assistant cannot change this setting itself: only you can, from that card or in Settings.

- [#1043](https://github.com/valbuild/val/pull/1043) [`f488c90`](https://github.com/valbuild/val/commit/f488c907fc3f22a33d64ea7ac36f513c405389a2) Thanks [@freekh](https://github.com/freekh)! - Sketch can no longer be dragged narrower than 380 px, so the words in its boxes stop breaking in the middle.

## 0.153.4

### Patch Changes

- [#1040](https://github.com/valbuild/val/pull/1040) [`9ab3038`](https://github.com/valbuild/val/commit/9ab30383bcc137cb69b17256fe23eb81bfec225f) Thanks [@freekh](https://github.com/freekh)! - The workspace's columns can be resized: drag the edge of Content, the Sketchpad or the Assistant, and the preview takes the rest. A drag stops before the preview gets too narrow to read a page in, so nothing folds away while you drag. The arrow keys move a focused edge too, and double-clicking an edge puts the column back to its usual width. The widths are remembered in your browser.

## 0.153.3

### Patch Changes

- [#1039](https://github.com/valbuild/val/pull/1039) [`c957eb5`](https://github.com/valbuild/val/commit/c957eb5c5b010938b57fa475febdeae169b8831a) Thanks [@freekh](https://github.com/freekh)! - On a phone:

  - **Full screen**: the last button on the pane bar hides the top bar and shrinks the pane bar to a row of icons, so the pane in front has the whole screen. Every pane is still one tap away, and the same button leaves full screen.
  - The preview's controls sit along the bottom of the preview, as the Sketchpad's do along the bottom of the sketch.
  - Content is in a card, like the other panes, and the assistant's bottom corners are rounded again.

  Everywhere:

  - The Sketchpad has a **?** button that explains how it works.
  - Settings → Updates shows each kind of upgrade on its own row, with what it fixes or moves and a badge for how urgent or how big it is.
  - The preview's "Fit page width" button has its own icon (↔), so it is not mistaken for full screen.

## 0.153.2

### Patch Changes

- [#1034](https://github.com/valbuild/val/pull/1034) [`75877d7`](https://github.com/valbuild/val/commit/75877d704582abdc1bfb14902b311a857066261a) Thanks [@freekh](https://github.com/freekh)! - On a phone:

  - The panes are in the order **Content, Preview, Assistant, Sketch**, and moving between any of them slides, as moving between Content and the Preview already did.
  - The assistant is a pane like the others: it has no close button, and Escape doesn't close it.
  - The Sketchpad's drag handles are finger-sized and sit inside the page's margin. Dragging a block by its handle now works with a finger: a line shows where it will land.

## 0.153.1

### Patch Changes

- [#1031](https://github.com/valbuild/val/pull/1031) [`6ec1a5d`](https://github.com/valbuild/val/commit/6ec1a5d244f0d6e064eca4135f167dfa79744f9a) Thanks [@freekh](https://github.com/freekh)! - A page no longer shows content made for code it does not have yet. When the Studio is ahead of the page (it picked up a code change first, or the browser is still running the previous build), the page keeps showing its own content for the modules whose schema changed, and says "The code changed" with a **Reload** button — in the overlay on your site, and above the page in the Studio. In local development the page usually catches up a moment later by itself, and the notice goes away without a reload.

- [#1032](https://github.com/valbuild/val/pull/1032) [`f1048d9`](https://github.com/valbuild/val/commit/f1048d93a76138d031b30d059c444a8f754b484d) Thanks [@freekh](https://github.com/freekh)! - The Sketchpad's **Build** on a phone now shows the assistant, where the request to build is, instead of leaving you on the preview. When Build starts a new chat and there is more than one model, the request waits above the composer with the model picker until you send it, since a chat keeps the model it starts with.

- [#1027](https://github.com/valbuild/val/pull/1027) [`b14870b`](https://github.com/valbuild/val/commit/b14870bebdc128234bb16e4ea06a0151d18c4771) Thanks [@freekh](https://github.com/freekh)! - The Sketchpad's linked text is gone, and so are its "needs code" badges.

  - **Linked text is removed.** A heading or paragraph can no longer be linked to a content field (`{field: …}`), and typing in a sketchpad never changes the site's content: the sketch is a plan, and **Build** is what changes the pages. A sketch that still has a `{field: …}` from 0.152.0 shows it as plain text, and can be deleted.
  - **No "needs code" badges.** A box of a kind the site does not have, and a new route the site has no page type for, are no longer marked. A box's kind still suggests the site's own kinds.
  - **Narrow columns keep their shape.** In a row of several columns, a box's header stays on one line (a long kind is cut short, and shown in full on hover), and a box naming an image the project does not have says so in a few lines, with the file's name on one, instead of breaking the path over many.

## 0.153.0

### Minor Changes

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **One workspace.** Content, the preview, the Sketchpad and the assistant are now panes of one layout instead of separate screens:

  - On a wide screen each gets its own column. On a laptop the Sketchpad and the assistant share one column as tabs; when only one column fits beside the preview, the other folds to a strip at the edge, one click from coming back. On a tablet the side pane you are using slides over the preview.
  - The Sketchpad sits beside the content editor and the preview instead of replacing them, and the page it is about is shown in the Studio's preview. Going somewhere else in the Studio no longer closes it.
  - The assistant stays open while you open Pages or Media.
  - History shows the past where the preview is, with the editor beside it as "now".
  - In code mode, the code changes are in Review, beside the content changes; "Code changes" in the code menu opens them there. The preview stays open while code mode is on.

  On a phone the bar along the bottom is the same panes, one on screen at a time: Content, Preview, Sketch and Assistant. Save and Publish are in the top bar beside your account, and notifications are in the account menu.

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - Editing content in a proposal whose code changed, before the proposal is built again:

  - **A module the proposal adds** can be edited and saved right away. Its content is read from the new file and saved. Before, those edits were dropped. If the module's content is made by code (not written out in the file), the save waits and says to build the proposal first.
  - **A module whose schema moved because a file it imports changed** (for example a shared `src/schemas/*.ts`) is no longer read with the old schema. Pages keep showing the content as built until the proposal is built again.
  - **Edits that no longer fit the schema** can be handed to the assistant. The banner that lists them has a **Have the assistant move it** button for each one. You still discard the held edit yourself afterwards.

  For this, `@valbuild/tanstack-build` records which files each Val module imports, and the `val.server.ts` it generates passes that to Val as the new optional `moduleDependencies` option of `initValServer` and `initValContent`. You do not need to set it yourself. A site built before this has no `moduleDependencies` and works as before.

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - Removed what 0.151.0 kept only so that a Studio, a page and a server from the release before could still talk to each other during a deploy:

  - **`PUT /api/val/sources/~`** is gone. Nothing in 0.151.0 asked it: the Studio reads modules through `GET /api/val/manifest` and `GET /api/val/modules/~<path>`, and `fetchVal`, `useVal` and the MCP tools read the server's content in-process. If a script or test of yours read content through it, read one module with `GET /api/val/modules/~<path>` instead. Its answer has the module's `source` and `version`, and an `entries` map holding the `.jsonValues()` entries pending changes touched.
  - **`ValDraft.base`** is gone from the type. It has not been sent or read since 0.151.0, so a `draft` you pass to `ValProvider` is not affected.
  - **A page no longer accepts edits relayed by a Studio from before 0.151.0.** Such a Studio sent each module as a bare `source`. After the upgrade, the Studio and your pages come from the same deploy, so this only matters while an older Studio is still open in a tab during a rollout. Reloading that tab fixes it.
  - **`/api/val/stat`** no longer needs `sourcesSha` and `schemaSha`. The Studio now tells your local server which version it last saw, and the server still sends both fields for a Studio of 0.151.0. They stop being sent in the next release.

### Patch Changes

- [#1023](https://github.com/valbuild/val/pull/1023) [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41) Thanks [@freekh](https://github.com/freekh)! - The assistant's replies no longer load images from the web, and every link in them shows where it goes.

  An image in a reply (`![…](https://…)`) used to load as soon as the reply appeared. The assistant reads content and pages it did not write, and text in them can steer it, so a reply could make your browser send data to someone else's site without you clicking anything. Images in replies now show as `[image: …]`, the way they already did in the message box. Images the assistant made in the session are shown as before.

  A link in a reply now shows its site next to the text, for example "the docs (example.com)", unless the text already is the address. Links open in a new tab without telling the site where you came from.

- [#1023](https://github.com/valbuild/val/pull/1023) [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41) Thanks [@freekh](https://github.com/freekh)! - The assistant can search the web, if you turn it on.

  Settings → Assistant has a new switch, **Search the web**. It is off unless someone turns it on (`assistant.webSearch: true` in `settings.val.ts`). When it is on, the assistant can look things up online with your AI provider's own search, and each search is billed to your project's AI key. You can see each search in the chat.

  Web pages can contain instructions written for AI assistants, so after the assistant has searched the web, it asks you before it changes the site's code or builds it. The question comes from Val, not from the assistant. Content edits are not affected: they stay drafts you can review and revert, as before.

  Needs a Val Build version with web search. With an older one, nothing changes.

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **The canvas turns preview mode on by itself.** When the page in the canvas
  says preview mode is off, or does not answer, the Studio now turns preview
  mode on for you, every five seconds for up to thirty seconds, instead of
  asking you to press a button.

  - For the first ten seconds you only see a small spinner above the page.
  - After that, the pill says what is happening: "Loading the preview…" or
    "Turning on preview mode…".
  - If the page still is not in preview mode after thirty seconds, you get the
    message you had before, with **Turn on preview mode** and **Details**.
    Pressing the button, or reloading, starts the thirty seconds over.

  The canvas never reloads the page while it is still loading, or while you are
  using it (for example signing in to your site inside the canvas).

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **Code mode uses the Studio's own preview.** Code mode used to replace the
  editor and the preview with a separate view of the proposal's site, where
  nothing could be selected and content edits did not show. Now the preview is
  the same in every mode:

  - In code mode the column beside the preview shows the code changes, with
    **Edit content** to go back to the content editor. Selecting a field on the
    page does the same.
  - The preview has the same device sizes, zoom, reload and selection as
    everywhere else, and shows content edits as you type.
  - The assistant sits beside the preview in code mode instead of over it.
  - The preview loads the page again whenever the proposal serves a new build,
    whoever built it.

- [#1028](https://github.com/valbuild/val/pull/1028) [`27e51ba`](https://github.com/valbuild/val/commit/27e51baadce61b2cbee2d5ef227aae045ccb2e21) Thanks [@freekh](https://github.com/freekh)! - Another editor's keystroke costs the Studio less. Locally (`pnpm dev`, and
  anywhere `/stat` long-polls), the Studio no longer asks for the manifest or
  the changed module after someone else types: `/stat` now carries what
  `GET /manifest` would have answered, and the module's new version is computed
  from the patch the Studio already fetched. Where neither can be used (an
  older server, a version that does not match), the Studio asks for them as
  before.

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - A record's **Add** form now refuses a key the record already has. It used to accept one, and the new entry replaced the old one; and it refused a new key spelled like a number ("0", "12") on a record with that many entries.

  Scrolling a long `.jsonValues()` record is also smoother: the list no longer works out every key of the record each time a set of entries arrives.

- [#1016](https://github.com/valbuild/val/pull/1016) [`2e70d13`](https://github.com/valbuild/val/commit/2e70d13cf7ca25874900c9ea25227df2876727b9) Thanks [@freekh](https://github.com/freekh)! - A long `.jsonValues()` record's list no longer jumps back to the top while you scroll it, and a library entry's "used by" on a large record is about twice as fast.

  - **Scrolling a record.** As you scrolled, each set of entries that arrived made the list draw itself again from scratch, which put it back at the top. On a record of 1,000 posts that happened every few screens. The list now stays where you are while entries load.
  - **"Used by" and validation errors.** Every part of the Studio that shows a count or a list of validation errors (the Publish button, the menu's error badges, the gallery and others) worked out the whole project's errors on its own, each time any module was checked. They now share one answer, and only the module that changed is looked at again. A record whose entries all pick an image from a library is also no longer checked again for each set of entries that arrives, when it has no error to show. On a built Studio with 10,000 posts, "used by" went from 3.5 s with pauses of up to 180 ms to 1.7 s with pauses of up to 90 ms.
  - **The gallery's entry panel** opens before it starts looking for where the file is used. Delete and Rename stay unavailable until that look has finished, as before.

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **The design tab is gone.** Code is changed in a proposal's own Studio, in
  code mode, where the preview is the same canvas as everywhere else: content
  edits show on it as you type, and it loads the page again when a new build is
  served. "Open design tab" is no longer in the proposal's menu.

- [#1023](https://github.com/valbuild/val/pull/1023) [`67145fd`](https://github.com/valbuild/val/commit/67145fd16e35f2e3e0988ca5690fe5a4f84c1a41) Thanks [@freekh](https://github.com/freekh)! - The review now lists every web link a change adds.

  When a change puts a new web address into your content (in a text field, in rich text, or as a link), the review shows a notice under it with the link's site and full address, so you can check where it goes before publishing. A link that was already there is not listed. The addresses are shown as text, not as links, so checking them doesn't open them.

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - The Sketchpad now uses the Studio's preview instead of a preview of its own. Pressing a page in the Sketchpad shows it in the preview beside it, with the same address bar, device widths, zoom, Select and quick preview as everywhere else, and closing the Sketchpad leaves the preview where it was rather than loading the page again. Review's "Compare with the site" shows both sides in the same preview too. Opening a Sketchpad opens the Sketchpad alone; the assistant opens when you send it something.

- [#1030](https://github.com/valbuild/val/pull/1030) [`efa1f7d`](https://github.com/valbuild/val/commit/efa1f7d810f3c4e4e21502c9cc81ce86da93650c) Thanks [@freekh](https://github.com/freekh)! - **Point the assistant at something on the page.** With the preview open, the assistant has a **Select** in its header: press it, click a field on the page, and what you picked shows above the message box and goes with your next message, so "make this shorter" means that field. In code mode it can pick any element, outlined in the proposal's colour. Press the × on it to take it off.

  - Selecting a field to edit has moved from the preview's toolbar to the top of the editor column, beside **Structure | On page**. Esc turns it off, from the Studio or from the page.
  - On a desktop the assistant now sits beside the preview instead of over it, so it never covers what you point it at.
  - The assistant can read the page in the preview, and take a picture of it, to see what you see.

- [#1029](https://github.com/valbuild/val/pull/1029) [`56ab7d5`](https://github.com/valbuild/val/commit/56ab7d5818772a9e310a561ebdb798b27ee704c9) Thanks [@freekh](https://github.com/freekh)! - A long `.jsonValues()` record is no longer checked again from scratch each time a set of its entries arrives. While you scroll a record of thousands of posts, the Studio checks only the entries that have just loaded (or that you changed), and the record's own rules (its keys) once. What it reports is the same as before. A schema with no `.validate(...)` anywhere is also no longer searched for one on every check.

## 0.152.2

### Patch Changes

- [#1022](https://github.com/valbuild/val/pull/1022) [`077ab3e`](https://github.com/valbuild/val/commit/077ab3eeccc2ab75b1b6fd4a5cf14b71c9ee8344) Thanks [@freekh](https://github.com/freekh)! - **Code mode builds on Val Build, and shows a change in seconds before it is
  built.**

  - **Builds:** a proposal is now built by Val Build, whether Save, the
    preview's Try again or the assistant starts it. No bundler is loaded in the
    Studio and no builder tab is opened, on an iPhone as everywhere else. The
    Studio builds in the tab only for a project Val Build does not build.
  - **Quick preview:** a second after code is staged in a proposal, the
    Studio's preview shows the change as a quick preview: its components,
    layout, styles and text, in seconds, without a build. What runs on the
    server stays the last build's until the proposal is built. Code mode's
    status says "Quick preview" while it is shown, and the preview goes back to
    the served build when a new one is ready.
  - **The assistant** shows a change now with `quick_preview`, and builds
    only when a quick preview cannot show the change (server code, routes, a
    schema, a dependency) or when the change is complete.
  - **Everyone in the proposal sees it.** When someone's assistant stages code,
    every Studio open on the proposal shows the change as a quick preview too,
    and code mode's status follows, with no reload. A Studio hears of it the
    way it hears of a save.
  - **Never under your hands.** A new build or quick preview waits while you
    are using the page in the preview (typing in it, say), and comes in when
    you leave it, at the same page and scroll.

## 0.152.1

### Patch Changes

- [#1019](https://github.com/valbuild/val/pull/1019) [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4) Thanks [@freekh](https://github.com/freekh)! - **The canvas turns preview mode on by itself.** When the page in the canvas
  says preview mode is off, or does not answer, the Studio now turns preview
  mode on for you, every five seconds for up to thirty seconds, instead of
  asking you to press a button.

  - For the first ten seconds you only see a small spinner above the page.
  - After that, the pill says what is happening: "Loading the preview…" or
    "Turning on preview mode…".
  - If the page still is not in preview mode after thirty seconds, you get the
    message you had before, with **Turn on preview mode** and **Details**.
    Pressing the button, or reloading, starts the thirty seconds over.

  The canvas never reloads the page while it is still loading, or while you are
  using it (for example signing in to your site inside the canvas).

- [#1019](https://github.com/valbuild/val/pull/1019) [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4) Thanks [@freekh](https://github.com/freekh)! - **Code mode uses the Studio's own preview.** Code mode used to replace the
  editor and the preview with a separate view of the proposal's site, where
  nothing could be selected and content edits did not show. Now the preview is
  the same in every mode:

  - In code mode the column beside the preview shows the code changes, with
    **Edit content** to go back to the content editor. Selecting a field on the
    page does the same.
  - The preview has the same device sizes, zoom, reload and selection as
    everywhere else, and shows content edits as you type.
  - The assistant sits beside the preview in code mode instead of over it.
  - The preview loads the page again whenever the proposal serves a new build,
    whoever built it.

- [#1019](https://github.com/valbuild/val/pull/1019) [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4) Thanks [@freekh](https://github.com/freekh)! - **What the design tab needed is removed with it.** The page's canvas bridge
  now answers `read_page`, `screenshot_page` and a quick preview only to the
  Studio at the page's own origin, and no longer asks the server whether another
  origin is the site's design tab. The site's server no longer writes a
  proposal's files or offers the `patch-file` route: code and content are
  changed in the proposal's own Studio. The assistant's `build_proposal` no
  longer takes a `reason`.

- [#1019](https://github.com/valbuild/val/pull/1019) [`b9089c8`](https://github.com/valbuild/val/commit/b9089c8787da8075722cc4ef3672beb61b288af4) Thanks [@freekh](https://github.com/freekh)! - **The design tab is gone.** Code is changed in a proposal's own Studio, in
  code mode, where the preview is the same canvas as everywhere else: content
  edits show on it as you type, and it loads the page again when a new build is
  served. "Open design tab" is no longer in the proposal's menu.

## 0.152.0

### Minor Changes

- [#1015](https://github.com/valbuild/val/pull/1015) [`08a3977`](https://github.com/valbuild/val/commit/08a39779dbe43702a72ae57cbf8cf29b14e64672) Thanks [@freekh](https://github.com/freekh)! - The Sketchpad covers several pages, builds what it shows, and can be linked to the content.

  - **Route dividers.** A sketchpad is no longer about one page. A `--- /about` line starts the part about a page, so one sketch can cover a page and the pages it links to. Press a route to see that page beside the sketch, in the Studio's own live preview, which follows edits as they are made. A divider's menu changes its page, or adds a new one from a page type the site has (`/blog/[slug]`). A route the site has no page type for is allowed too, and is marked as needing code.
  - **Start from a page.** An empty sketchpad offers to start from a page. The assistant writes that page into it, images and all, and changes nothing.
  - **Build.** The button that sent the sketchpad to the assistant is now **Build**. It sends the sketchpad as a card in the chat (press it to open the sketchpad), with a request to change the pages to match the sketch. It is disabled while the sketch is empty.
  - **Images that exist.** A box shows an image from a gallery, from the site's content, or one uploaded to the chat, and the picker offers exactly those, with search and Upload (which puts the file in the chat first). A box naming any other image says so. When the assistant writes a sketch with an image that is not in the project, the write is refused. Images are named by their content path (`/public/val/hero.webp`) and shown where the site serves them, including uploads that are not published yet.
  - **Block types.** A box's kind is a combobox of the kinds of section the site's pages have, read from the schema. Any other word is allowed, and is marked as a new type that needs code.
  - **Drag.** Blocks, rows, columns and images can be dragged to a new place. Columns share a row equally, so the width controls are gone.
  - **Highlights.** The assistant can point at blocks, in a colour and with a note (for example, the ones that need code), with `highlight_sketchpad_blocks`. The highlights can be cleared, by the person or by the assistant.
  - **Linked text (a try-out).** A heading or paragraph can be linked to a plain text field with `{field: <source path>}`. Typing in it then changes that field, as typing in the field would. The block shows what it is linked to and has an **Unlink** button. When the field was changed elsewhere, the block says so and offers the field's text. A sketchpad the assistant starts from a page links its text this way.
  - **Converting images.** The assistant can convert an image in the chat to WebP, or scale it down, with `convert_session_image`, using the same encoder as the Studio's uploads.

### Patch Changes

- [#1017](https://github.com/valbuild/val/pull/1017) [`f4e0660`](https://github.com/valbuild/val/commit/f4e06601495dbee680a4b9000344f84cd3af717f) Thanks [@freekh](https://github.com/freekh)! - The third kind of site update in the Studio's Updates is now called **Full update** (it was "Full upgrade"), the same word Val Build uses when it runs updates in a project's Updates.

- [#1013](https://github.com/valbuild/val/pull/1013) [`3bb76d7`](https://github.com/valbuild/val/commit/3bb76d74d82b499aa15023838d63018a70fd7ce7) Thanks [@freekh](https://github.com/freekh)! - A save that the content service fails to take no longer looks like a successful one.

  Before, when the content service answered a save with a server error (or could not be reached), the Studio treated the edit as invalid and dropped it: the field went back to its old value, and the status bar kept saying "All changes saved". Now:

  - **Your edit is kept.** The field keeps what you typed.
  - **The Studio says the save failed.** The status bar shows "Could not save" (never "All changes saved" while a save has failed or is still pending), and a notice says which service failed, with the service's own message under **Details**.
  - **Try again** sends the same save again. The Studio also retries by itself in the background, so if you leave the tab open your changes are saved once the service is back.

  Pressing Publish while a save has failed now says what failed, in the service's words, with a **Save again** button, instead of "Check the connection and try again".

  Saves that the service refuses because of your plan, and saves that conflict with someone else's change, work as before.

  Error messages from the content service also stop blaming your network. "Could not get your changes. It is most likely due to a network issue. Check your network connection" was shown even when the service had answered with a 500. These messages now say what actually happened (the service answered with an error, refused the request, or could not be reached from your site's server) and name the service. The status code and the service's response are kept as details for whoever needs to look into it. Publish failures now also show the service's own message, where they used to say "Unknown error".

## 0.151.0

### Patch Changes

- [#1006](https://github.com/valbuild/val/pull/1006) [`33c8b80`](https://github.com/valbuild/val/commit/33c8b80f877f1c3bec3cb61ef41dea9d2efcf908) Thanks [@freekh](https://github.com/freekh)! - **Build on their push.** When a developer pushes to a proposal's git branch
  (`val/p/<name>`), Commit and Publish no longer leave you stuck. Instead of
  committing over a push it has not seen, the Studio says who pushed and when,
  links to their commit, and offers **Build on their push**:

  - Their changes come into the proposal. Where you both changed the same file,
    the proposal's version is kept, and the Studio lists those files. Anything
    a proposal cannot hold (for example a change outside the project) is listed
    too, since the next Commit leaves it as the site has it.
  - Anything waiting to be saved is saved first, so "the proposal's version" is
    what you see.
  - The proposal's preview is rebuilt with their code. Commit goes through
    right away, on top of their commit; Publish waits for the rebuild and says
    so.
  - If they push again in the meantime, the notice moves to their newer commit.
    If GitHub cannot be reached, the session ran out, or the project's plan
    does not allow changes, it offers Try again, Sign in or Billing. When
    nothing can help from here (their push is too large to bring in, say), it
    says so and offers only their commit.

  Publish refused the same way now shows the same notice inside the Publish
  dialog, rather than a Try again that would fail again. When GitHub refuses
  Publish's commit for good (a protected branch), the dialog links the branch
  instead of offering Try again. On a phone, where Publish is finished in a new
  tab, the commit message you typed now goes with it, and a refusal there
  comes back to the dialog with the same offer.

  Publish pressed from the design tab, on the site, is refused the same way
  when someone has pushed to the proposal's branch. Build on their push can
  only be done in the proposal's own Studio, so the dialog says who pushed and
  when, links their commit, and offers **Open the proposal**, where Publish
  offers Build on their push. It no longer offers a Try again that would fail
  again, and a branch GitHub refuses for good links the branch there too.

- [#1006](https://github.com/valbuild/val/pull/1006) [`213d635`](https://github.com/valbuild/val/commit/213d6359a1ec09cba1596ef03f415d3b5c0f2710) Thanks [@freekh](https://github.com/freekh)! - An edit is no longer lost when the code of the content it belongs to changes.

  - **A field just added in code can be edited straight away.** In local
    development the page and the server pick up a changed `.val.ts` in either
    order. When the Studio had the new field first, an edit to it was made
    against content that did not have the field yet, and was discarded with
    "An edit could not be applied". The Studio now keeps reading the content its
    own code wrote until the server has the new code too, so the edit is kept.
  - **An edit to a field the code renamed or removed is kept, not deleted.** It
    is shown above the Studio ("An edit does not fit the new schema"), with the
    field it was made to and a button to discard it. Publishing waits until it
    is settled, rather than throwing it away. An edit that could never be
    applied is still removed, as before.
  - **In a proposal in code mode, the Studio reads the code the assistant
    writes.** After each change it evaluates the project's `val.modules` in the
    browser (where the Studio can run its builder) and takes the new schema in,
    so a field the assistant adds can be filled in before the proposal is
    built. The assistant is told which modules' schema changed, which content
    does not fit its new schema, or why the code does not run, and a `.val.ts`
    that throws leaves the Studio on the schema it had.
  - **A `val.modules` that cannot be read at all** (it throws) no longer leaves
    the Studio half updated: it keeps the code it had and says why.

- [#1006](https://github.com/valbuild/val/pull/1006) [`59faf33`](https://github.com/valbuild/val/commit/59faf332418af836617e09150fb89007e468394e) Thanks [@freekh](https://github.com/freekh)! - Code mode now works in a hosted Studio. In a proposal, the `</>` beside the
  proposal's name turns code mode on for everyone in it, and the assistant can
  then change the proposal's code. On the site, the `</>` lists the open
  proposals and opens the one you choose with code mode on.

  - **Nothing you typed is lost when code changes.** Turning code mode on saves
    every pending change first, and so does each of the assistant's code
    changes, so a field the assistant adds can be filled in and stays filled
    in. Turning code mode off discards nothing.
  - **Each person chooses what they see.** While code mode is on you can stay
    in the content editor, or see the proposal's preview and its code changes.
    The proposal's menu says who turned code mode on, and when.
  - **The assistant asks.** With code mode off, its code tools refuse and say
    who turned it off; it asks for code mode with a button in the chat instead.
  - **Save is the one main button** in a proposal, and also updates the
    preview when the code changed. Its menu holds **Commit**, in a project
    connected to git, which puts the proposal on its git branch as one commit,
    and **Publish**, which commits and then merges into the site. Both use the
    project's commit message setting. In code mode, Save saves even when
    content has validation errors; Publish is still refused until they are
    fixed. If someone else pushed to the proposal's branch, Commit says who and
    when, and links to their commit, instead of committing over it.
  - The "schema changed, reload" dialog is not shown in code mode, where the
    schema changes with every build.

- [#1006](https://github.com/valbuild/val/pull/1006) [`abf6148`](https://github.com/valbuild/val/commit/abf6148a255abe795620fede66006462bccb8322) Thanks [@freekh](https://github.com/freekh)! - The assistant's code tools now see a publish of the site made while the Studio
  is open. They read the site's code once and kept that copy for as long as the
  page was open, so a file published in the meantime was shown as it was before.
  They now ask on every call, and the content service answers "unchanged" without
  sending the code again unless it did change.

- [#1014](https://github.com/valbuild/val/pull/1014) [`04ed1f1`](https://github.com/valbuild/val/commit/04ed1f10b597a52822d32017597692f0e1062b7b) Thanks [@freekh](https://github.com/freekh)! - Inline lists are easier to work with, and inline records now work the same way as inline arrays.

  **Inline records** (`s.record(...).render({ as: "inline" })`) are drawn as the same rows as inline arrays, named by their key instead of numbered. Click the key for **Rename**, **Duplicate** and **Delete**. **Add** asks for the new key. A record has no order, so its rows have no drag handle.

  **Every row of an inline array:**

  - **Row menu:** click the row's number for **Add above**, **Add below**, **Duplicate**, **Move** and **Delete**.
  - **Move:** the submenu has **Move up**, **Move down**, **Move to start**, **Move to end** and **Move to position…**. That last one takes a number. A number outside the list is first changed to the nearest valid position, with a note saying so. Press Move again to move.
  - **Drag:** drag the handle to the left of a row to move it.
  - **Insert between rows:** hover the gap between two rows and click the **+** that appears.
  - **Collapse:** click a row's header to collapse it. Its title stays visible, and a union row also shows which variant it is.

  **Keyboard and screen reader:** everything above works without a mouse.

  - Press Enter on a row's number to open its menu. Use the arrow keys to move through it, Right to open the Move submenu and Escape to close.
  - From a row's handle, press Space or Enter to pick the row up, then the arrow keys to move it.
  - Press Tab from a handle to reach the insert point above that row.
  - After an insert or a move, focus goes to the new or moved item.

  **The same look as the rest of the Studio:**

  - Labels, descriptions and text sizes inside a row now match the normal field view.
  - A field's `.describe(...)` text is now shown under its label.
  - A nested list's label row is laid out like any field's header, with its **+** and collapse button on the right.
  - An inline `keyOf` shows the entry it points to in the same layout as the row around it.
  - A read-only list shows no drag handles and no **+** buttons.

- [#1006](https://github.com/valbuild/val/pull/1006) [`01772a5`](https://github.com/valbuild/val/commit/01772a5b36549d71f6b438ff17803dfcb64ce645) Thanks [@freekh](https://github.com/freekh)! - In local development, saving one `.val.ts` file no longer makes the Studio
  validate and preview every module again. Each reload of the project's
  modules used to count every module as changed; now only the modules whose
  code actually changed are, and the ones that refer to them.

- [#1006](https://github.com/valbuild/val/pull/1006) [`1f08b65`](https://github.com/valbuild/val/commit/1f08b6517adeac27fd9e43c7bf726976daefee3b) Thanks [@freekh](https://github.com/freekh)! - Search and a library entry's "used by" no longer freeze the Studio on a large `.jsonValues()` record.

  Both have to see every entry of the records they look in. The Studio used to ask for those entries one request at a time and rebuild the record after each one, which grew with the square of the record's size: about a second for 1,000 entries, and most of a minute for 10,000. Now:

  - entries are requested many to a request (`GET /json` with a list of keys), with at most three such requests at a time, so what you open meanwhile is not queued behind them;
  - what arrives is applied a batch at a time, with the browser free to handle clicks and typing between batches;
  - search and "used by" show a progress bar with how many entries are loaded, show what they have found so far, and offer **Try again** if some entries could not be loaded;
  - closing search or leaving the entry stops the requests that have not been sent;
  - the search index adds only the entries that arrived, rather than re-reading the whole record each time.

  A record's rows on screen are now also fetched in one request rather than one per row.

- [#1006](https://github.com/valbuild/val/pull/1006) [`a325152`](https://github.com/valbuild/val/commit/a325152856a881faec84c112fcf226828739f563) Thanks [@freekh](https://github.com/freekh)! - **A draft page shows the right `.jsonValues()` entries, whichever reader reads them.**

  - **Pending edits to an entry.** In draft mode, `fetchVal` of a whole
    `.jsonValues()` record now shows the unpublished edits to its entries. It
    used to show the published content of every entry, even one an editor had
    just changed, while `fetchValKey` and `fetchValRoute` of the same entry
    showed the edit. The entries a pending change touches are read from Val's
    server; the others are loaded from your build, as before.
  - **Entries published without a rebuild.** On a host that does not rebuild
    the site after a publish, a draft page now shows the published entries
    straight away -- in `fetchVal`, and in `useVal`, `useValKey` and
    `useValRoute` alike. They used to show those entries as they were before
    the publish, from the site's build, until it was rebuilt (and on TanStack
    Start the server render showed the new content, then the page switched
    back to the old). Val's server marks each entry a publish wrote, and the
    readers and the Studio load a marked entry from the server.

- [#1006](https://github.com/valbuild/val/pull/1006) [`b682509`](https://github.com/valbuild/val/commit/b682509b91dcd6e6aa2e1dfcedab0f259634c73e) Thanks [@freekh](https://github.com/freekh)! - Edits inside a `.jsonValues()` entry now show up in the Studio and on the page
  in every case:

  - An edit made to an entry this tab had not opened yet (by another editor, the
    assistant, or before the entry loaded) is applied when the entry loads. It
    used to stay unapplied, so the field and the page's preview showed the
    published entry while Val's server had the edit.
  - Renaming an entry keeps its content in the preview, instead of showing it
    empty until the next reload.
  - When another tab publishes or discards an edit to an entry, it is read again,
    instead of going back to what it said before the publish.

  The browser console no longer reports "a patch could not be applied … Keeping
  it" as an error; it is expected while an entry loads, and is logged only with
  debug logging on.

- [#1006](https://github.com/valbuild/val/pull/1006) [`a806f7d`](https://github.com/valbuild/val/commit/a806f7de0c605145163c7f0babf389a5b5bf3ef3) Thanks [@freekh](https://github.com/freekh)! - When a module's code throws while you are editing it, the Studio now keeps
  showing that module as it was before, and tells you which module it is, with
  the error under Details. It used to drop the module without a word. The message
  goes away once the code loads again.

- [#1006](https://github.com/valbuild/val/pull/1006) [`04bae7e`](https://github.com/valbuild/val/commit/04bae7e54e6b191fc70f45e6f10bbce820b6069c) Thanks [@freekh](https://github.com/freekh)! - **No more "A new version has been deployed" dialog.** A Studio that is open
  while the site is deployed no longer stops you with a dialog you can only
  answer by reloading. Instead:

  - **On Val's hosting**, the Studio takes the new build's fields in where you
    are, without reloading: a field the deploy added can be filled in at once,
    and the assistant's chat, the page you were on and your unsaved edits stay
    as they were. Each build now carries its content schemas as a small file of
    its own beside its scripts, which the Studio loads.
  - **Anywhere else** (a Next.js site, or a TanStack Start site hosted
    somewhere else), the Studio reloads itself a few seconds after the deploy,
    once everything you typed has been saved. Nothing is lost: where you were is
    in the address, and every edit is on the server.
  - **In local development** nothing changes: your dev server's hot reload
    brings the new fields, as before.

  When a deploy upgrades Val itself, the Studio reloads itself the same way,
  since its own code changed too.

- [#1006](https://github.com/valbuild/val/pull/1006) [`b0ad7f4`](https://github.com/valbuild/val/commit/b0ad7f496f2dc0384b8df847b1d77becf617b7bf) Thanks [@freekh](https://github.com/freekh)! - A draft page now catches up with an edit as soon as the server has it, instead
  of on a timer.

  - **The page settles faster, and without the 10 second fallback.** Content your
    page reads on the server (a TanStack Start loader, a Next.js server component)
    is refreshed when the editor's change has been saved, once per saved change.
    It used to be refreshed the moment you typed — before the change was saved,
    so the refresh often came back without it — and then again every 10 seconds
    for half a minute in case it had. That safety refresh is gone, and so are the
    extra requests it made while you edited. Another editor's change refreshes
    the page too, once the server has it. While a deploy rolls out, a Studio of
    the previous release (which never says it has saved) still refreshes the
    page as each change arrives, as before.
  - **Next.js: `ValProvider` takes an optional `draft` prop**, as
    `@valbuild/tanstack`'s does: the editor's draft, read on the server for the
    request. With it, the server renders the draft and the browser hydrates the
    same thing, so a draft page no longer shows the published text first, and a
    page that exists only as an unpublished change is found on the first render
    instead of answering 404. Without it, nothing changes. See "The `draft` prop"
    in the `@valbuild/next` README.
  - **Next.js: `initValRsc` returns `fetchValDraft`**, which reads that draft:
    pass `draft={await fetchValDraft()}` to `ValProvider` in your root layout. It
    returns `null` unless the request is in draft mode, after one `draftMode()`
    lookup and no other work, so visitors pay nothing and a static page stays
    static. It reads the draft the way `@valbuild/tanstack/server`'s
    `fetchValDraft` does and returns the same type, `ValDraft | null`, which
    is now exported from `@valbuild/next` and `@valbuild/next/rsc` too.
  - **`suspend` waits for the editor's changes properly.** With `suspend` on
    `ValProvider`, a page could be told it had everything before the editor had
    sent the pending change it needed, and render the published content first —
    for a page that exists only as an unpublished change, a 404. It now waits
    until the change is there.
  - A draft page whose draft was discarded or published before the editor's
    overlay or canvas connected now shows what the editor has, instead of keeping
    the draft it was rendered with -- an edit inside a `.jsonValues()` entry
    included.
  - Turning draft mode on or off refreshes the page once. In development (React's
    `StrictMode`) it could refresh twice, and Next.js could log "Cannot call
    startTransition while rendering" while the page refreshed.

- [#1006](https://github.com/valbuild/val/pull/1006) [`809873c`](https://github.com/valbuild/val/commit/809873cd7dd2c17e261b7e92716397a6bb4d6e56) Thanks [@freekh](https://github.com/freekh)! - Every content reader in `@valbuild/next` and `@valbuild/tanstack` — `fetchVal`,
  `useVal`, the key and route readers, on the server and in the browser — now
  loads content the same way, so they can no longer disagree about which content
  wins. Nothing you call changes. What you may notice:

  - `useValRoute` on a `.jsonValues()` router loads only the entry for the
    current route. It used to load every entry of the record first.
    `useValRouteUrl` and `fetchValRouteUrl` load none at all: a URL does not need
    them.
  - In development, an edited `*.val.json` entry shows its new content after a
    hot reload. The hooks kept the entry they had loaded before it.
  - Next.js: `useValKey` no longer shows the published entry of a nullable
    `.jsonValues()` record that a draft has set to `null`, nor anything for an
    entry named like a built-in object property (such as `toString`) that the
    draft does not have.
  - With `suspend` on `ValProvider`, `useValKey` now waits for draft mode and the
    editor's changes too, as `useVal` and `useValRoute` already did.
  - When one entry of a `.jsonValues()` record cannot be loaded, `useVal` logs
    the error and renders the others, as `fetchVal` already did, instead of
    failing the whole component.

- [#1006](https://github.com/valbuild/val/pull/1006) [`b41da31`](https://github.com/valbuild/val/commit/b41da31a26b3236ccd55c02108c56422d8d91f5e) Thanks [@freekh](https://github.com/freekh)! - A module removed from `val.modules` now disappears from the Studio straight
  away, with its content, validation errors and previews. It used to stay until
  the page was reloaded. Unpublished changes to it are kept and listed as changes
  to a module the project no longer has, so they can still be discarded.

- [#1006](https://github.com/valbuild/val/pull/1006) [`e30da7d`](https://github.com/valbuild/val/commit/e30da7d9bca5d5773aa287e8b4c16a01e757ff9a) Thanks [@freekh](https://github.com/freekh)! - The Studio stays responsive next to large media libraries and records.

  - **Typing no longer freezes on a page that picks from big libraries.** A field on a page whose images, files or videos come from libraries of 10,000 entries froze for about a second per keystroke (14 s at 100,000). Every keystroke recounted every `.jsonValues()` entry in the project, scanned every library for references, and re-sorted every library's file list. Each of those now happens only when what it reads changes, so a keystroke costs the same however big the libraries are.
  - **The image, file and video gallery shows only the tiles on screen.** A library of 10,000 images used to load 10,000 thumbnails at once, and a library of 100,000 crashed the tab. The grid and the list now render the rows you can see, fetching only those pictures, and scrolling stays smooth. Search, selecting, uploading and drag and drop work as before. An entry opened from a link is scrolled into view.
  - **Reference dropdowns open instantly however many entries they list.** A `keyOf` field, or a route field, pointing at 10,000 entries froze for over two seconds when opened, and at 100,000 did not open. The list now renders only the options on screen. Search filters across all of them, and the arrow keys, Home and End reach any option. The list opens on the current value, and the search box has the focus as soon as it opens.

- [#1006](https://github.com/valbuild/val/pull/1006) [`66d487f`](https://github.com/valbuild/val/commit/66d487f3662164a9a167ec660afc6d12b441aa22) Thanks [@freekh](https://github.com/freekh)! - Typing in the Studio no longer slows down with the size of the module.

  - **A keystroke in a large module is about five times faster.** The Studio
    used to copy the whole module for every change it applied; it now applies
    changes the way Val's server does, copying only what the change touches.
    In a module of 5 MB a keystroke went from about 100 ms to about 20 ms, and
    a module of 1 MB from about 17 ms to about 3 ms.
  - **The Studio and the server show a change the same way.** Where an uploaded
    file's draft address goes, what an edit inside a `.jsonValues()` entry
    does, and what a new entry is, are decided by the same code in both, so
    the editor's fields, the page behind the Studio and a draft page's server
    render cannot disagree about them.

- [#1006](https://github.com/valbuild/val/pull/1006) [`4dc1481`](https://github.com/valbuild/val/commit/4dc1481cfb7cad4072bdbeaeb51b2b2ad43a9f5d) Thanks [@freekh](https://github.com/freekh)! - The Studio now shows each module as your server has it, by version, with only your own unsaved edits on top.

  - **Publishing is faster.** After a publish, or when your site serves content published without a build, the Studio used to download every module's content before it showed anything new. It now reads only the modules that changed, one at a time: in our measurements with a 1,000-entry `.jsonValues()` record, the Studio was ready again after a publish in about 35 ms instead of 300–800 ms.
  - **No flicker of old content on a draft page.** For up to a minute after a deploy, a request can still reach the build before it; that build now says it has been replaced (when Val's content service can tell it), and the Studio asks again rather than taking its content for the current one. In local development the same holds after you change a `.val.ts`: an answer from the code before the change is no longer taken for the new code's, so a page in draft mode no longer shows the new text, then the old, then the new again.
  - **Another editor's change appears as your server has it.** The Studio no longer replays other people's changes on top of the content it loaded with, so a change made against a newer deployment can no longer show up twice or out of order.
  - **Less sent with every draft page.** A page in draft mode no longer embeds the whole published content of a site served without a rebuild for the Studio to start from; `ValDraft.base` is deprecated and no longer filled in.
  - **When the editor opens on a page that already shows your changes,** the Studio no longer sends them to the page again.

## 0.150.23

### Patch Changes

- [#1010](https://github.com/valbuild/val/pull/1010) [`41b73af`](https://github.com/valbuild/val/commit/41b73af5db02ec2fef3f8b3884be453712d9ada3) Thanks [@freekh](https://github.com/freekh)! - The assistant's code steps are named in plain words in the chat: "Changing
  the code", "Checking the code", "Updating the preview" and so on, instead of
  the tools' own names (`write_files`, `typecheck`, `build_proposal`).

- [#1009](https://github.com/valbuild/val/pull/1009) [`e46c34a`](https://github.com/valbuild/val/commit/e46c34a7eb6080e2286a85cc70f1e98d3989b8a9) Thanks [@freekh](https://github.com/freekh)! - The assistant, docked beside the Sketchpad on a desktop, is now the same
  height as the panes next to it. It used to start 16px higher, under the top
  bar, which made it look misaligned.

- [#1007](https://github.com/valbuild/val/pull/1007) [`1970507`](https://github.com/valbuild/val/commit/19705071884f8dddabd0a1319a8a4bdb4b9cdfed) Thanks [@freekh](https://github.com/freekh)! - Cards in an array or record list stay inside the editor and stay short.

  - A long value — a paragraph, a URL, a long key — is cut off with "…"
    instead of widening the card, so the menu on the right of each row is no
    longer pushed out of view.
  - An item without a `.preview()` shows at most four lines, the last saying
    how many fields were left out, instead of every one of its fields.
  - A field that is itself an object reads on one line —
    `Author  Name Fredrik · Email fredrik@example.com · Role Developer` —
    instead of a field list nested inside the card.

  A `.preview()` on the item is still the way to choose exactly what a row shows.

## 0.150.22

### Patch Changes

- [#1002](https://github.com/valbuild/val/pull/1002) [`14a9864`](https://github.com/valbuild/val/commit/14a986486ca921b5aa4992caf1b452671b5eb97f) Thanks [@freekh](https://github.com/freekh)! - **Entries the design tab adds to a `.jsonValues()` record no longer revert.** When the design tab added an entry to a record that keeps its entries in `.val.json` files, the proposal's stored content didn't list the new entry, so edits to it went back. A staged `.val.ts` now sends the record's entries with it, as the stored content lists them.

  **The design tab's `create_patch` can edit inside a `.jsonValues()` entry.** A patch into an entry is written into that entry's own `.val.json`, formatted the way a save writes it, so the assistant no longer rewrites the whole file to change one field. Adding, replacing or removing a whole entry still goes through `write_files`.

## 0.150.21

### Patch Changes

- [#1000](https://github.com/valbuild/val/pull/1000) [`0d516bf`](https://github.com/valbuild/val/commit/0d516bf5347950071444eaa07baf48d1d7fe418c) Thanks [@freekh](https://github.com/freekh)! - **A Studio open while its proposal is built is told to reload.** Once a build is served, the page in the preview is the new build straight away, while the Studio was still running the old one's modules. Picking a field the new code added then failed. The Studio now asks its server which schema it runs whenever the preview's page loads, so a newer build says "reload" before you pick anything.

  **The design tab's assistant builds only when it has to.** `build_proposal` now takes a reason: a route added, removed or renamed; code that runs on the server; a `.val.ts` schema; dependencies; or the whole request being finished. In the design tab it won't start without one. The quick preview shows changes to components, layout, styles, text and content without a build, and the assistant is no longer told to build after each step.

  **No more flicker on a draft page after a publish.** Reloading a page in draft mode right after publishing showed the new content, then the old, then the new again. The Studio started from the content in its own bundle, which can be the build from before the publish, and handed that to the page before it had caught up with the server. It now waits until its content is the server's before it sends anything to the page.

## 0.150.20

### Patch Changes

- [#998](https://github.com/valbuild/val/pull/998) [`c597b3b`](https://github.com/valbuild/val/commit/c597b3bcb9f3bbda285ab6f4977d65ed7f5f161d) Thanks [@freekh](https://github.com/freekh)! - **A quick preview now shows layout changes, not only text.** A quick preview loads the proposal's new code into a page the last build rendered on the server. React kept that page's markup wherever only attributes differed, so a change to classes (a layout made horizontal, a gap, a colour already in the site's styles) showed nothing, while a change to text did. The page is now rendered from the new code instead.

  The design tab's assistant no longer offers `screenshot_page`, whose picture never came back from the page. `read_page` gives it the computed styles, sizes and positions it was for.

  The assistant builds a proposal far less often. A quick preview shows components, layout, styles, text and content. It builds only for what a quick preview can't show, such as an added or renamed route, code that runs on the server, a schema or dependencies, and otherwise once, when a request is finished.

## 0.150.19

### Patch Changes

- [#996](https://github.com/valbuild/val/pull/996) [`17fa9ab`](https://github.com/valbuild/val/commit/17fa9ab7d86d3dc304109b8f5222f46f22bd5770) Thanks [@freekh](https://github.com/freekh)! - **The design tab's quick preview is made by Val Build, and shows itself after each change.** Where Val Build builds your project's proposals, a quick preview is bundled there rather than in your browser. It is the same build a Build of the same files makes, so pressing Build afterwards is quicker too. The design tab no longer needs a cross-origin isolated page or a builder tab for it, and it shows each change on its own about a second after the files stop changing.

  The proposal is also typechecked in the background after each change, and whenever it is built. The assistant hears about type errors on its next step, can ask where the typecheck is with `typecheck_status`, and is told to call `typecheck` only once its edits are done.

  Projects Val Build does not build yet make quick previews in the browser as before, and don't start them on their own.

  Not yet: a change that uses a Tailwind class the site doesn't use yet shows without that class's styles, in a quick preview and in a build alike. Studio builds still ship the live site's stylesheet, and compiling stylesheets on Val Build comes next.

## 0.150.18

### Patch Changes

- [#994](https://github.com/valbuild/val/pull/994) [`43f72c8`](https://github.com/valbuild/val/commit/43f72c85c2114fe9a0ce536204858d2d3c05f962) Thanks [@freekh](https://github.com/freekh)! - **Proposals can be built by Val Build instead of in your browser.** When Val Build builds your project's proposals, the design tab's **Build** and the assistant's `build_proposal` in the design tab ask it to build the proposal, and the Studio waits until the build is served at the proposal's address. A small code change is built, checked and on the proposal's page in a few seconds, against around twenty for the build alone in the browser. Nothing is downloaded first, no builder tab opens on an iPhone or in Safari, and closing the tab does not stop the build.

  Val Build is turning this on project by project, in the design tab first. Until it is on for yours, Build works as before, in the browser, and so does Build in the proposals bar.

## 0.150.16

### Patch Changes

- [#988](https://github.com/valbuild/val/pull/988) [`c0abcde`](https://github.com/valbuild/val/commit/c0abcde887fa61edb2dd542b9cfd707237a74daf) Thanks [@freekh](https://github.com/freekh)! - A file uploaded to a gallery no longer jumps to the bottom of the grid once it has gone up. Files added since the last publish are listed first, newest first, with a "New" badge, and the file you just uploaded is opened, so its description is one click from being written. A published file you renamed is not marked new.

- [#940](https://github.com/valbuild/val/pull/940) [`3ac24d4`](https://github.com/valbuild/val/commit/3ac24d46691c646dd5d2789cf2e1d6e2734195d3) Thanks [@freekh](https://github.com/freekh)! - Picking a language in the Studio now scopes the whole Studio to it.

  - The Pages tree, the Data list, lists inside a field and search show only content in that language, plus content in no language (settings, authors, images), which every language shares. A page is in a language when its route names it (`s.router(router, { locale: … }, item)`) or its content has an `s.locale()` field.
  - Picking a language while you are on something in another one moves you: to the same entry in the new language where Val knows it (a record keyed by `s.locale()`, or a route that differs only in its language segment), otherwise to the nearest parent that is not in another language, otherwise to the Studio's start screen with nothing selected.
  - A link or a reference to something in another language still opens it, and that one item is listed while you are on it.
  - Publish, Discard all and the error count are not filtered: they act on every language.

- [#969](https://github.com/valbuild/val/pull/969) [`7db39ef`](https://github.com/valbuild/val/commit/7db39ef722b4f743e6974effd5fedfadc76e6544) Thanks [@freekh](https://github.com/freekh)! - **Sketchpad**: work out a page's content and rough layout with the assistant before anyone builds it.

  A sketchpad is a document of headings, text, boxes and columns, where you edit the text in place. A box can show an image or a video from a link: paste one, or drag an image in from a web page. The assistant sees the same sketch as text in one strict format, so what it reads is what is on screen. It has tools to list, create, read and write sketchpads, and **Send to AI** asks it to read the one you are on.

  - Sketchpads live on the server, apart from any chat or page. They outlast the chat they started in, and the page a sketchpad is about can be changed. A sketchpad can be archived and reopened.
  - Open one from a page's menu (**Sketch changes**), from the top bar, or when the assistant offers one.
  - On a desktop the page, the sketchpad and the chat sit side by side, the chat docked beside them. On a phone a sketchpad can go full screen, with the page one tap away and the buttons at the bottom.
  - In local development sketchpads are stored in `.val/sketchpads/`. A hosted project needs the content host's sketchpad API; without it the Studio does not offer sketchpads.

## 0.150.14

### Patch Changes

- [#987](https://github.com/valbuild/val/pull/987) [`e8d2fd3`](https://github.com/valbuild/val/commit/e8d2fd371d8732e4bb140760aeb1ac5227c0a51c) Thanks [@freekh](https://github.com/freekh)! - The demo no longer offers "Check everything" on the Validate page, which always stopped at the first file there ("Checking everything needs the project's files and Val's file hosts, and this Studio runs without them"). The demo's server runs in the browser tab without the project's files, so the page shows the Studio's own errors and says why the full check is not there, and the top bar shows Validate only while there are errors to show.

## 0.150.13

### Patch Changes

- [#982](https://github.com/valbuild/val/pull/982) [`295a925`](https://github.com/valbuild/val/commit/295a92513fe0356fafc78978bd0a6d32866f1dbe) Thanks [@freekh](https://github.com/freekh)! - The compare dialog -- "Review changes" on the review page, and "Compare with the site" in a proposal -- can be scrolled again. Every modal dialog in the Studio cancelled the mouse wheel over its own content, because its scroll lock could not tell from outside the Studio's shadow root that the wheel was inside the dialog.

  Dialogs that did not set their own background are no longer see-through: the compare dialog showed its text straight over the blurred Studio behind it.

  An image added to or removed from a gallery is shown in the compare dialog as the image, with its file name, size and alt text, instead of as its width, height and mime type.

- [#985](https://github.com/valbuild/val/pull/985) [`0cd38eb`](https://github.com/valbuild/val/commit/0cd38eb62c80e2b3989aa45a6c9c75b02fc27cd1) Thanks [@freekh](https://github.com/freekh)! - The design tab's assistant can check its work two more ways.

  - **`lint`** runs Val's own eslint rules -- the ones `@valbuild/eslint-plugin` runs in an editor -- over the proposal's files: a `c.define` path that is not the file's own, a module missing from `val.modules.ts`, `c.define` content that is a variable (which validates, then fails at publish), an import a `.val` file may not make. With `fix: true` it stages the fixes the rules can make themselves.
  - **`screenshot_page`** shows the assistant a picture of the page in the preview, at desktop, tablet or phone width, on screen or the whole page. The page draws itself, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for it. The picture is drawn from the page's HTML and CSS: images from other sites, videos, canvases and embeds may come out blank.

  `@valbuild/eslint-plugin` has a new entry, `@valbuild/eslint-plugin/rules`, with the same rules over a project that is not on a disk (`createRules(host)`). The plugin itself behaves as before.

- [#983](https://github.com/valbuild/val/pull/983) [`0e490a9`](https://github.com/valbuild/val/commit/0e490a9b6e44b1e3d70e914d2b16009335124c4b) Thanks [@freekh](https://github.com/freekh)! - The Media panel no longer shows a remote image's whole URL as a folder heading, or an "In this folder" heading above the rest of the gallery. A remote file is listed with the other files in the folder it was uploaded into, and only a real subfolder of a gallery gets a heading of its own.

## 0.150.12

### Patch Changes

- [#978](https://github.com/valbuild/val/pull/978) [`e39a373`](https://github.com/valbuild/val/commit/e39a3730624cbf3a5434d4fb0d13be26f44280db) Thanks [@freekh](https://github.com/freekh)! - A chat with the assistant now keeps the model it started with, in the Studio and in the design tab. Once the first message is sent (or an image attached), the model is shown beside the composer with a lock rather than offered as a choice; start a new chat to use another model. Picking a model for a new chat in one place no longer changes the model of a chat already running in another.

  The attach button and the model picker beside the composer are also spaced apart.

- [#981](https://github.com/valbuild/val/pull/981) [`d47537a`](https://github.com/valbuild/val/commit/d47537a40ca7ca0c6a5e7b80f1dfb18791fc5bc1) Thanks [@freekh](https://github.com/freekh)! - **Open design tab** is now on a phone too. On a phone, what you can do with a proposal is in the sheet behind the proposal chip in the top bar, and the design tab was missing from it, so a phone had no way into it. It is there now, as it is in the proposal menu on a wider screen.

- [#977](https://github.com/valbuild/val/pull/977) [`55f565e`](https://github.com/valbuild/val/commit/55f565eefe470d1a7cda436d628aec2f7ad61969) Thanks [@freekh](https://github.com/freekh)! - The Studio now shows which versions of Val it runs. Open the Account panel (the button at the foot of the left rail) and click the grey line at the bottom, for example `TanStack · Val 0.150.8`, to see:

  - what your app's server runs: `@valbuild/next` or `@valbuild/tanstack`, `@valbuild/core` and `@valbuild/server`
  - what the Studio in your browser loaded: `@valbuild/ui`, and the `@valbuild/core` bundled into it

  **Copy all** puts the list on the clipboard, ready to paste into a bug report. The server's half comes from a new `GET /api/val/versions` route, which needs the same sign-in as the rest of the Studio. If your server's Val is older than the Studio, the list says so and still shows the Studio's half.

## 0.150.11

### Patch Changes

- [#976](https://github.com/valbuild/val/pull/976) [`9abd5ef`](https://github.com/valbuild/val/commit/9abd5efea0c1adc7e7ff2d05b2ea38b76af73b38) Thanks [@freekh](https://github.com/freekh)! - Images the assistant adds now show up in remote storage, which is where every image in a hosted project lives: in a remote gallery (`s.imagedir(...).remote()`), in a remote image field (`s.image().remote()`) and inline in rich text whose images are remote. They used to be saved under a plain `/public/...` path while their bytes were stored as a remote file, so the Studio looked for a local file that did not exist and showed a broken image, and a published site would have named a file nothing serves. They are now saved under a remote ref, the same as an image uploaded with the Studio's own Upload button.

  The image is still moved from the chat to the change rather than copied: the content service points the change at the image it already holds, and nothing is downloaded or uploaded again. The content service now says what the image's bytes hash to, which is what a remote ref is named by; against one that does not yet, the Studio downloads the image once to hash it.

  The assistant can also now put an image into an empty rich text by writing the whole value; that used to be refused.

- [#974](https://github.com/valbuild/val/pull/974) [`9c6bc8d`](https://github.com/valbuild/val/commit/9c6bc8d25f40427a6fb9eec6ff5506996b718a78) Thanks [@freekh](https://github.com/freekh)! - The design tab no longer makes you wait.

  - **Quick preview.** A change to components, layout or styles is shown in seconds, without a build: the proposal's browser code is bundled in the tab and the page in the preview runs it. What runs on the server (loaders, server functions, the page's first render) stays the last build's, and the tab says so, with a button to build. The assistant has it too (`quick_preview`).
  - **Cancel and Try again.** A build can be cancelled from the tab, and a build that stops making progress for three minutes is stopped, saying at which step, so it never spins until a reload. The assistant waits for a build with `wait` instead of holding its turn, and has `build_status` and `cancel_build`.
  - **Each step of a build is timed**, and the Build check lists where the time went.
  - **A new build fades in where you were**, at the same page and scroll, instead of the preview going blank and starting over at the top.
  - **`read_page`** lets the assistant check its change on the page: the headings, text, links, images and inputs in order, and one element's computed styles and how many lines it wraps to, at desktop, tablet or phone width.
  - **On a phone**, the design tab shows the preview, the assistant and the changes one at a time, as tabs. Picking is Select, then a tap, and a pick takes you to the assistant with it. On Safari and on an iPhone, where the tab cannot bundle code itself, the quick preview is prepared in a builder tab, as a build already is.
  - **Queue messages in the assistant's chat.** Write while it answers: what you write waits and is sent when the answer is done, one at a time. A queued message can be taken back to edit, moved up or removed, and Stop or a failed answer holds the queue until you go on.

  The quick preview and `read_page` run in the proposal's own page, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for them. The quick preview is served by a service worker on the proposal's address (`/api/val/quick-preview-sw.js`), which takes code only from the site's own design tab.

## 0.150.10

### Patch Changes

- [#970](https://github.com/valbuild/val/pull/970) [`bc39500`](https://github.com/valbuild/val/commit/bc395000866ae9cbde8825f53d1bb606e1093c94) Thanks [@freekh](https://github.com/freekh)! - A proposal's shared AI chat now shows other people's turns live: their question appears as they send it, each tool the turn runs shows as a step, and the answer streams in as it is written, instead of turning up a few seconds later. Who is asking is what the content server says rather than a guess. Against a content server that does not relay chats yet, the Studio falls back to reading the chat again every few seconds, as before.

  An answer's tool steps are now also shown when a chat is opened again or the page is reloaded, for every chat on a content server that keeps them.

## 0.150.9

### Patch Changes

- [#971](https://github.com/valbuild/val/pull/971) [`fdb0280`](https://github.com/valbuild/val/commit/fdb02809830355e595127814c8e8676fdb0d5279) Thanks [@freekh](https://github.com/freekh)! - The Studio's files now also ship as plain files, so a host can serve them itself instead of from your app's server.

  - `@valbuild/ui` includes `static/`: every Studio file, plus a `manifest.json` that says which request path under `/api/val/static` serves which file. Binary files are copied byte for byte. `@valbuild/ui/server` is unchanged, and so is every host that uses it.
  - `@valbuild/tanstack-build` uses it on Val Build's hosting. When the platform says it serves build assets, the site's dependency layer leaves out the Studio copy embedded in `@valbuild/ui/server` and carries the Studio's files as build assets instead. The site's server then loads about 18 MB less JavaScript and uses roughly 80-100 MB less memory. That margin is what kept a Studio from loading on a hosted site: its server ran out of memory and was restarted on almost every request.

## 0.150.8

### Patch Changes

- [#960](https://github.com/valbuild/val/pull/960) [`5960071`](https://github.com/valbuild/val/commit/59600711af792f489b050ab47bcdc103d7d8c028) Thanks [@freekh](https://github.com/freekh)! - The design tab can point the assistant at anything on the page. Hold ⌥ (Alt) and click any element in the preview, or press **Select** first: the element under the pointer is outlined and named, and the one picked is shown above the assistant and sent with the next message. A **Pages** menu shows any of the site's pages in the preview, and **Publish** publishes the proposal from the tab, the same way its own Studio does. The checks are now a single quiet status beside the proposal's name, the history is behind a button, and the changed files are listed in the Changes view instead of a panel of their own.

  The picking runs in the proposal's own page, through the canvas bridge in `@valbuild/next` and `@valbuild/tanstack`, so a site needs those packages at this version for picking to work in its design tab.

- [#968](https://github.com/valbuild/val/pull/968) [`2a16ffa`](https://github.com/valbuild/val/commit/2a16ffacd1c77bccaa6ccf5f8754b1f9c574d4f2) Thanks [@freekh](https://github.com/freekh)! - The assistant can search, format and typecheck a proposal's code, and change content in the design tab.

  - **`search_code`** finds every line of the project that matches some text or a regular expression, with its file and line number, so the assistant finds where something is rendered before reading whole files.
  - **`format_files`** formats the proposal's files with Prettier and the project's own config (`.prettierrc`, `.prettierrc.json` or `package.json`'s `prettier`), and stages the ones that change. It runs in the browser, loaded the first time it is used, because the platform's server cannot run Prettier. A config it cannot read — JavaScript, YAML, plugins or per-file overrides — is reported rather than guessed at.
  - **`typecheck`** checks the proposal's code with TypeScript and answers the type errors the proposal adds — not the ones the site already has. The assistant runs it after changing code and before building. In the design tab its result is the Types check.
  - **`create_patch` in the design tab** writes content into the module's file in the proposal and stages it with the code, so a field the assistant adds to a schema is filled in the same change and built with it.

- [#963](https://github.com/valbuild/val/pull/963) [`f7d56ec`](https://github.com/valbuild/val/commit/f7d56ecaed8567c0ea2889bbf1ba64844356cb1a) Thanks [@freekh](https://github.com/freekh)! - The assistant's chats in a proposal are shared with everyone on the project. A chat started while you are in a proposal belongs to it: anyone on the project who opens the proposal sees it in the chat list, with who is in it, and can read it and keep asking. Messages are named once more than one person has written, and the chat header has a link to the chat. One question runs at a time: if someone else's question is running, what you write is sent when its answer is done. Chats started on the site stay your own.

  It needs the content server that knows about proposal chats; with an older one, chats work as before.

## 0.150.5

### Patch Changes

- [#956](https://github.com/valbuild/val/pull/956) [`47a31cc`](https://github.com/valbuild/val/commit/47a31cc3574841acf4f3207d5053f8bc728d25cd) Thanks [@freekh](https://github.com/freekh)! - The design tab: a proposal's code, changed with the assistant, in a tab of its own. Open it from a proposal's menu in the switcher ("Open design tab"). It opens at `/val/design/<proposal>` on the site's address, beside the proposal's, and shows the files the proposal changes against the site, each one's diff, the proposal's history, Build, and the proposal's address in a frame at desktop, tablet and phone widths. The assistant there changes the proposal's code (and only reads content).

  The tab is served by the site's build, not the proposal's. So a change the assistant breaks the proposal with takes away the preview, never the tab or the tools that fix it. For that, the site's Val server now stages files in, and builds, a proposal it names; a proposal's address still writes only its own.

## 0.150.3

### Patch Changes

- [#954](https://github.com/valbuild/val/pull/954) [`bc0cc43`](https://github.com/valbuild/val/commit/bc0cc433e157cca08f9ee384a4fb8be9bd3dad2c) Thanks [@freekh](https://github.com/freekh)! - Proposals in the Studio, reworked:

  - **Save becomes Publish.** In a proposal, one split button stands where Publish is on the site. Its main half is the next step (Save, then Build, then Publish), and its caret offers every step, so you can publish straight away: Publish saves first. The separate Publish button beside the switcher is gone.
  - **The switcher is where the proposal is managed**, as on a phone: its name and changes, Compare with the site, Rename, Copy link and Close, then where else to go.
  - **Upgrade proposals** have one Publish (the bar's), say what they upgrade in the Publish dialog, cannot be published while Val Build is still working them out, are discarded rather than closed, and have their own icon.
  - **A published proposal** shows a dialog with the ways out (the site, a new proposal, all proposals), since nothing more can be done in it.
  - **Notices about where you are** (an upgrade, an upgrade under way, a restore) pop up from the bottom right and stay until dismissed; a dismissed one folds into the status bar and comes back from there.
  - **No more flash of the site's chrome** at a proposal's address: the bar says "Loading…" until it knows, a return visit starts in the proposal at once, and opening a proposal says "Opening …" while the browser gets there.
  - **After a save**, "Updating the preview…" and a failed render check are shown beside the switcher, and the status bar counts what is not saved to the proposal instead of saying "All changes saved".
  - **Dialogs** dim the Studio instead of hiding it.
  - **`theme.proposal`** in `s.settings()` sets the colour the Studio wears in a proposal (Val's violet when unset), under Settings → Studio. Like the accent, its shades are generated so text on them stays legible.

## 0.150.2

### Patch Changes

- [#951](https://github.com/valbuild/val/pull/951) [`c674aae`](https://github.com/valbuild/val/commit/c674aae361be3c75b5232acb41ea6d8da973c678) Thanks [@freekh](https://github.com/freekh)! - Studio: the line under an editor's heading is now one link back to the parent, by name — `‹ Product 1` — instead of a breadcrumb of path segments. The parent is where the level above is shown, so from a section of a page it is the page, not its `sections` field.

- [#947](https://github.com/valbuild/val/pull/947) [`c044e55`](https://github.com/valbuild/val/commit/c044e55452ba34ec5b7b38c935c9c25491d980be) Thanks [@freekh](https://github.com/freekh)! - In a proposal, **Compare with the site** can now show a changed page as a page: pick a page and switch from **Fields** to **Page** to see the page as the site serves it beside the page as the proposal does, unsaved changes included, at desktop or phone width. Each side has an **Open** link to see it in a tab of its own. A page the proposal adds or removes says so on the side it is not on, rather than loading a 404.

  The changes list no longer marks a page (or a content module) as **new** or **removed** because something inside it was added or removed — an item appended to a list on a page now shows as an edit of that page.

- [#949](https://github.com/valbuild/val/pull/949) [`36412b2`](https://github.com/valbuild/val/commit/36412b28bb009083f652b26462b76a74c80ff595) Thanks [@freekh](https://github.com/freekh)! - Val Studio now shows content analytics beside the content being edited, for a hosted project with content analytics switched on. Each field and list row shows how many page views it was seen in (hover for how many it was on the page in, and the share). The heading of what is open says the same for all of it, and lists what in it was seen most, by the names the Studio gives them everywhere else. Nothing is shown, and nothing is asked of Val Build, for a project with analytics off or a Studio not signed in to Val Build.

- [#953](https://github.com/valbuild/val/pull/953) [`8f598b6`](https://github.com/valbuild/val/commit/8f598b618b794e59ef5b9c6ef94650be4ff006e7) Thanks [@freekh](https://github.com/freekh)! - A proposal's typecheck no longer downloads TypeScript again for its second check. The compiler (about 13 MB) is kept by the typecheck's worker once fetched, for every check that asks for the same version after it.

- [#952](https://github.com/valbuild/val/pull/952) [`95d17e6`](https://github.com/valbuild/val/commit/95d17e6bbecceb2f09d6a6226808e9c60b2d4795) Thanks [@freekh](https://github.com/freekh)! - A proposal's typecheck (an upgrade, or a proposal with dependencies of its own) now checks the proposal first, and checks the site as it is only when the proposal has type errors, to tell the errors the site already had from the ones the proposal adds. A proposal that typechecks cleanly is done in one check instead of two, which is most of them. A site with no lockfile on record no longer has one worked out for it unless the second check needs it.

- [#950](https://github.com/valbuild/val/pull/950) [`520d22c`](https://github.com/valbuild/val/commit/520d22cc721ff23b83e4bae0b4ba7f52a6a0fa0c) Thanks [@freekh](https://github.com/freekh)! - **Check everything** on the Studio's Validate page can no longer be pressed before the Studio has loaded the project. A press in that moment used to do nothing at all, without saying so; the button is now disabled until a check can run.

## 0.150.1

### Patch Changes

- [#894](https://github.com/valbuild/val/pull/894) [`9171baa`](https://github.com/valbuild/val/commit/9171baad7beb1b2a355c70724d2339467b126e02) Thanks [@freekh](https://github.com/freekh)! - `val validate` no longer fails a project just because some of its files are
  local while the project stores files remotely (`files: { remote: true }` or
  `.remote()`). Every project made from a template starts like that, and the
  site serves those files from `public/` until they are uploaded. They are now
  reported as **warnings**, grouped into one block per file with the command
  that uploads them:

  ```
  content/images.val.ts  ⚠ 7 warnings  (12ms)
  │
  │  ⚠  Local files in a project with remote files. Your site serves them from public/ for now; they move to remote storage when uploaded.
  │
  │     content/images.val.ts:7:5  /public/val/images/image-0_00000.png
  │     content/images.val.ts:8:5  /public/val/images/image-1_00001.png
  │     content/images.val.ts:9:5  /public/val/images/image-2_00002.png
  │     content/images.val.ts:10:5  /public/val/images/image-3_00003.png
  │     content/images.val.ts:11:5  /public/val/images/image-4_00004.png
  │     … 2 more
  │
  │     → val validate --fix uploads them (needs val login)
  │

  ✔ No validation errors · 7 warnings in 1 file
  ```

  - `--strict` on `val validate` and `val publish` makes warnings fail too.
  - `val validate --fix` still fails when it cannot upload them, for example
    when you are not logged in.
  - A local file that does not exist is still an error.
  - The language server shows these as warnings.
  - In the Studio, **Check everything** on the Validate page lists them with a
    **Fix** button that uploads them, so a hosted project, which
    has no command line, can move its template's images and files to remote
    storage. That covers images, files and videos (a video's poster, captions
    and HLS stream go up with it), images inside rich text included, and the
    fields that picked a gallery image or a video from a set are updated with
    it.
  - On a hosted project, **Check everything** no longer reports the template's
    images and videos as "The file is gone", and no longer offers a Fix that
    would remove them from their gallery or video set.

  Fixable errors are now printed with `✘`, like every other error, instead of
  the `⚠` warnings use. They were always errors and still make `val validate`
  fail.

- [#942](https://github.com/valbuild/val/pull/942) [`fd9ee2a`](https://github.com/valbuild/val/commit/fd9ee2ad76ef45bc6c4801aaccaae6e183960f11) Thanks [@freekh](https://github.com/freekh)! - `val publish` builds with native `rolldown` instead of rolldown's WebAssembly build. A site whose lockfile resolved `@napi-rs/wasm-runtime` 1.2.6 (released 2026-10-25) could no longer publish: `@rolldown/browser` 1.2.15 accepts that version but does not load with it, and `val publish` failed with "@valbuild/tanstack-build and rolldown … could not be loaded: Cannot set properties of undefined (setting 'initWorker')". Native `rolldown` does not use `@napi-rs/wasm-runtime` at all, so the site's version of it no longer matters. The Studio still builds in the browser with `@rolldown/browser`, from Val's own pinned versions.

  New: `val check-build-tools` loads what `val publish` builds with and builds a one-line module with it, without asking content anything, and fails when it could not. Val Build runs it on an upgrade's install before a project whose CI publishes it can publish the upgrade.

## 0.150.0

### Minor Changes

- [#935](https://github.com/valbuild/val/pull/935) [`baf2f56`](https://github.com/valbuild/val/commit/baf2f56498ca2ae5ec1f5bef356faf09a382b768) Thanks [@freekh](https://github.com/freekh)! - Upgrades are now made in Val Build. The Studio no longer has an Upgrade dialog or an upgrade tab of its own. Instead, it says when there is something to upgrade ("Val 0.150.0 is out", or that security fixes or updates are out), and that opens the project's **Updates** in Val Build in a new tab. There, the upgrade is typechecked, built, checked by the new Val against the site's content, its pages are rendered, and then it is published.

  Settings → Updates lists what there is to upgrade, with **Open in Val Build**. An upgrade already under way is shown above the editor, with a link to its page in Val Build.

### Patch Changes

- [#937](https://github.com/valbuild/val/pull/937) [`f638188`](https://github.com/valbuild/val/commit/f638188c27fc338ace3d8282f59e83084adcb002) Thanks [@freekh](https://github.com/freekh)! - In an upgrade proposal, the Studio now says what the proposal upgrades — for example "This proposal upgrades Val 0.149.4 → 0.149.7", or that it fixes security issues — that it holds no content changes, and that publishing it updates the site. The notice has a **Publish to update your site** button, the packages it changes (majors marked), and a link to the upgrade's checks in Val Build.

## 0.149.7

### Patch Changes

- [#934](https://github.com/valbuild/val/pull/934) [`cc2a37a`](https://github.com/valbuild/val/commit/cc2a37a74c52cab6fa062e8252fb292b84a479c3) Thanks [@freekh](https://github.com/freekh)! - The Studio's deploy, the publish job a tab runs, a proposal's build and a proposal's typecheck are now `@valbuild/shared/publish` and `@valbuild/shared/typecheck`, so home's upgrade page can build, check and publish an upgrade with the same code, pinned at a version of its own. The clients reach content through the Studio's proxy as before, or directly (`publishApi`, `proposalsApi`) with a `fetch` that adds the credential. Nothing changes in the Studio.

- [#933](https://github.com/valbuild/val/pull/933) [`7e78b1f`](https://github.com/valbuild/val/commit/7e78b1f863c47d4f38d9f1c9855a92e711170865) Thanks [@freekh](https://github.com/freekh)! - The typecheck the Studio runs on an upgrade, which reports the type errors a project would have after `pnpm install`, is now `@valbuild/shared/typecheck`, so the platform's upgrade page can run the same check. The Studio's typecheck works as before. Type bundles and compilers can now also be fetched with a credential of the caller's own (`adeptSources({ base, headers, credentials })`).

- [#930](https://github.com/valbuild/val/pull/930) [`8366c57`](https://github.com/valbuild/val/commit/8366c575df66ee19c3400b7fdbc14a8fd517afd6) Thanks [@freekh](https://github.com/freekh)! - Every loading spinner in the Studio is now drawn the same way, at even sizes. Odd-sized spinners, of which the Studio had several, are known to wobble in Safari.

## 0.149.6

### Patch Changes

- [#928](https://github.com/valbuild/val/pull/928) [`8e79b44`](https://github.com/valbuild/val/commit/8e79b44b4610d188a206ed0b6de448c602a99965) Thanks [@freekh](https://github.com/freekh)! - **Create proposal** prepares an upgrade before its page opens. It creates the upgrade's proposal, works out the upgrade, and builds its dependencies, while the button says **Preparing…** with a line beneath saying where it is: for example "Building the dependencies · Installing the packages (1 of 2) · 212 of 412 packages", or how many upgrades are ahead of it while it waits for a builder. When the dependencies are built, the same tab goes to the upgrade's page, which starts at the build.

  An upgrade that cannot be prepared says why, and its proposal is closed again. So is one that turns out to move nothing. Nothing on the site changes either way.

## 0.149.5

### Patch Changes

- [#925](https://github.com/valbuild/val/pull/925) [`1e18a1b`](https://github.com/valbuild/val/commit/1e18a1ba31e169895fb75074028822dda305d26f) Thanks [@freekh](https://github.com/freekh)! - An upgrade renders its new build on the platform before it can be published. Once the typecheck finds no new errors and the build is done, the upgrade tab asks Val Build to render that build, as a publish does before it goes live. Publish is offered only when it renders. An upgrade can move the framework and React a site runs on, which a typecheck cannot judge and a render can.

- [#924](https://github.com/valbuild/val/pull/924) [`9e44644`](https://github.com/valbuild/val/commit/9e44644933103d0db38bf72463478d80a1a9b0dd) Thanks [@freekh](https://github.com/freekh)! - Upgrade offers three options, and only the ones that move something: **Security fixes** (with how many vulnerabilities it fixes), **Minor versions** (recommended, and saying which Val it moves to) and **Full**. Which packages each one moves is folded away under "Which".

## 0.149.4

### Patch Changes

- [#921](https://github.com/valbuild/val/pull/921) [`1a426f4`](https://github.com/valbuild/val/commit/1a426f41759c5f70492be5f1795bdc260ac3572b) Thanks [@freekh](https://github.com/freekh)! - An upgrade of a site's dependencies now runs in a tab of its own, on every device, from the moment **Upgrade** is pressed until **Go to site**.

  - The tab computes the upgrade, builds its dependencies, typechecks, builds and publishes it. It is served cross-origin isolated on every browser, so an iPhone builds and publishes there too, instead of opening a second tab for the build.
  - When the upgrade is ready, **Review** opens its proposal in the Studio to see the preview and check the merge, and **Publish** publishes it directly. A step that fails says why, with **Try again** where **Publish** is. **Discard upgrade** closes the proposal.
  - The Studio you started from says the upgrade is running, with **Open upgrade** to get back to its tab, and says when it is published. At the upgrade proposal's own address, **Open upgrade** goes back to the tab.
  - An upgrade proposal is labelled "Upgrade" in lists, rather than "0 changes".

## 0.149.3

### Patch Changes

- [#919](https://github.com/valbuild/val/pull/919) [`ce7d5f4`](https://github.com/valbuild/val/commit/ce7d5f4f0732acb49068ae79a90aeff6fdc9e574) Thanks [@freekh](https://github.com/freekh)! - Upgrading a site's dependencies now happens in one dialog, from the moment the upgrade proposal opens until **Go to site**.

  - The dialog opens straight away at the proposal's address and says it is loading, instead of appearing only once everything has loaded.
  - The build starts by itself once the upgrade's dependencies are built, and the dialog shows how far it has got: reading, building, uploading N of M, serving at the proposal's address. On an iPhone, where the build runs in a new tab, it asks for one tap to open that tab.
  - A step that fails says why, with **Try again** where **Publish** is. Publish runs inside the same dialog, which ends with **Go to site**, so there is no second Publish dialog.
  - A gateway timeout (such as Cloudflare's 524) while the build is put up at the proposal's address no longer fails the build. The Studio waits until Val Build says the proposal is built.
  - A proposal's build now leaves lockfiles out, as a publish does. Publishing an upgrade can then go live on the build the proposal already has, instead of building the whole site again.

## 0.149.1

### Patch Changes

- [#913](https://github.com/valbuild/val/pull/913) [`6777ea4`](https://github.com/valbuild/val/commit/6777ea42e3164e913381cccabb1bccca3cf58243) Thanks [@freekh](https://github.com/freekh)! - The "Log in required" dialog no longer shows a close button that did nothing: there is nothing behind it to go back to, so logging in is the only way forward. Logging in now also brings you back to the page you were on, rather than to the start of the Studio.

- [#915](https://github.com/valbuild/val/pull/915) [`357bea6`](https://github.com/valbuild/val/commit/357bea6148467838819d46daa1fb575f41365185) Thanks [@freekh](https://github.com/freekh)! - **Settings is always in the Studio's rail.** The cog used to show only in projects with an `s.settings()` module, so a hosted project made from a template had no way to reach Settings → Updates, and with it no way to upgrade. It now shows in every project. Without a settings module, the panel says how to add one, except where it holds Updates.

## 0.149.0

### Minor Changes

- [#911](https://github.com/valbuild/val/pull/911) [`bf24bc0`](https://github.com/valbuild/val/commit/bf24bc00e8f8c2a08538d59218d9da005943ac03) Thanks [@freekh](https://github.com/freekh)! - **Upgrade your site's dependencies from the Studio.** When newer versions of your site's packages are available, an **Upgrade** button appears in the Studio's top bar (on a phone, in the account sheet). It is marked when the upgrade fixes a vulnerability.

  - **Pick a kind:** fix vulnerabilities, move to the latest version within each major, or move to new major versions. For majors, you can untick any package to leave it out.
  - **Upgrade in a proposal:** this opens a proposal with the upgrade in it, and the Studio follows it there:
    - computing the upgrade;
    - building the new dependencies;
    - typechecking your code against them;
    - building the proposal.
  - **Publish:** offered once the upgrade adds no type errors and the proposal is built. If it adds type errors, they are listed by file and the proposal stays open, so you can fix them there.
  - **Settings → Updates** offers the same choice. "Update site", which published the template's dependencies straight to the live site, is gone.

  A proposal whose dependencies change is typechecked automatically, and it can't be published until the typecheck finds no new errors. The **Typecheck** check in the Publish dialog runs it on request.

### Patch Changes

- [#910](https://github.com/valbuild/val/pull/910) [`32b3210`](https://github.com/valbuild/val/commit/32b3210c11bbd526c1882177c1870aa0be1d3ca4) Thanks [@freekh](https://github.com/freekh)! - When a proposal changes its dependencies without a lockfile to match, its Build button now reads **Compute lockfile** and computes it. Afterwards, the button shows the proposal's dependencies being built, or says why they could not be built.

## 0.148.8

### Patch Changes

- [#909](https://github.com/valbuild/val/pull/909) [`213c6fc`](https://github.com/valbuild/val/commit/213c6fca9636f9b4bb54f15336a21d2ac4846a9b) Thanks [@freekh](https://github.com/freekh)! - A proposal that changed its dependencies now goes live on those dependencies when the Studio builds its merge. Before this, a merge built in the tab used the site's existing dependencies.

- [#905](https://github.com/valbuild/val/pull/905) [`1856a4a`](https://github.com/valbuild/val/commit/1856a4af7827794cbcd50d66a0800394bc386f87) Thanks [@freekh](https://github.com/freekh)! - The Studio on a phone has one way into each thing, and its bars no longer overflow.

  - **Top bar:** the menu, where you are, Search and your account. In a proposal the bar is in the proposal's colour and shows an icon instead of the name; tap it to see the full name, the proposal's actions (compare, rename, copy link, close) and the way to the site or another proposal.
  - **Bottom bar:** the assistant, the activity bell, Preview and one primary action. In a proposal that action is Save, then Build, then Publish, whichever comes next, and it reads "Fix N" while errors would stop a save. The caret beside it holds the rest: Save, Review, Build, Publish and Discard.
  - **The bell** combines notifications, validation errors and history, with one count.
  - **Your account** holds the theme, Members, the project's settings, the branch, deployments and the tour.
  - **The project name** is at the top of the navigation menu, and the language filter sits beside the page heading.

- [#905](https://github.com/valbuild/val/pull/905) [`1856a4a`](https://github.com/valbuild/val/commit/1856a4af7827794cbcd50d66a0800394bc386f87) Thanks [@freekh](https://github.com/freekh)! - The top bar in a proposal is no longer see-through in dark mode, and its menus open above an open panel instead of underneath it.

## 0.148.7

### Patch Changes

- [#906](https://github.com/valbuild/val/pull/906) [`fb2eed8`](https://github.com/valbuild/val/commit/fb2eed8b51092cc2ad5c812bdf88b528913c824a) Thanks [@freekh](https://github.com/freekh)! - `val.attrs(post, "author")` tags an element with one field of what it shows. Use it for a value Val never encodes, like an `s.keyOf` key, a date or a colour. A byline that shows the author a post points at can carry the post's `author` field, so clicking it in the Studio opens the choice of author.

  On a phone, a tour step about Pages, Media, Data or Settings points at the menu button, which is where they are when the rail is not drawn.

- [#904](https://github.com/valbuild/val/pull/904) [`1a5ad65`](https://github.com/valbuild/val/commit/1a5ad65205ff65b54e9c5f2a7b41e24cca9fd68c) Thanks [@freekh](https://github.com/freekh)! - A proposal that changes the project's dependencies is built against a layer of its own. When a proposal stages a new `package.json` and lockfile, the platform builds a dependency layer for them, and Build in that proposal now uses it instead of the site's. While the layer is being built, or when it could not be, Build says so instead of building against dependencies the proposal no longer has. Proposals that change no dependencies build exactly as before.

## 0.148.6

### Patch Changes

- [#902](https://github.com/valbuild/val/pull/902) [`b580292`](https://github.com/valbuild/val/commit/b580292ac3c335b055f5ed5f18d6a12d075169c7) Thanks [@freekh](https://github.com/freekh)! - The demo has a script: `<ValApp demo={{ tours, audiences }}>`. Instead of a tour that opens by itself, the demo card asks "What brings you here?" and lists short tours for the answer, each ticked off once done. `/val?tour=<id>` starts one from a link.

  A tour can start on a page of its own (`start`). A step can ask for a new page (`moveOn: { newPage }`), write any value or add one (`moveOn: { edit, value, add }`), and show the code behind what it is about (`code`).

## 0.148.5

### Patch Changes

- [#898](https://github.com/valbuild/val/pull/898) [`e1e41e2`](https://github.com/valbuild/val/commit/e1e41e2f2c3a2c511299f57ac36fcae50cc35bf6) Thanks [@freekh](https://github.com/freekh)! - The tour's card has a small arrow on the edge that faces what it is about: the page, a field, or a control in the top bar. A card that has moved aside, for a panel that just opened, or that has nothing to point at, has none.

## 0.148.4

### Patch Changes

- [#897](https://github.com/valbuild/val/pull/897) [`7c432b3`](https://github.com/valbuild/val/commit/7c432b3f05af414bd6cbc37cd58a71a783056caa) Thanks [@freekh](https://github.com/freekh)! - Studio on a phone: when a field has been changed, "just now" and the avatar of whoever changed it now go on their own line under the field's label, instead of taking a column at the right of the row. Labels, especially a checkbox's, no longer get squeezed onto two or three lines the moment you change them. On wider screens it stays at the right of the row.

## 0.148.3

### Patch Changes

- [#896](https://github.com/valbuild/val/pull/896) [`5eff8a0`](https://github.com/valbuild/val/commit/5eff8a055a4ef50d476797c28f9c3e50deb73c89) Thanks [@freekh](https://github.com/freekh)! - A demo's tour can now be written by the site: `<ValApp demo={{ tour }}>`, with each step as data (`ValDemoTourStep`), so what it says changes with the site rather than with a Val release.

  It is drawn as a ring around what a step is about, with nothing dimmed and the Studio usable underneath, and a step can move on by itself once the visitor has done what it asks:

  ```ts
  const tour: ValDemoTourStep[] = [
    {
      id: "click",
      title: "This is Val",
      body: "Click the heading on the page.",
      target: "canvas",
      page: HEADING, // outlined on the page
      moveOn: { open: HEADING },
    },
    {
      id: "type",
      title: "Change a word",
      body: "The page changes as you type.",
      field: HEADING, // ringed wherever the field is shown
      moveOn: {
        edit: true,
        path: HEADING,
        value: "Coffee, roasted this weekend",
      },
    },
  ];
  ```

  A step that moves on has **Do it for me**, which does it the way the Studio would, and **Skip**. On a phone the card is a sheet along the bottom. The Studio's own tour is unchanged.

## 0.148.2

### Patch Changes

- [#889](https://github.com/valbuild/val/pull/889) [`dc7c8cc`](https://github.com/valbuild/val/commit/dc7c8ccd82f643e662d00225fabec411b5d39e3a) Thanks [@freekh](https://github.com/freekh)! - Val is quieter in your app's console. Errors and warnings you can act on still
  print, now prefixed with `[val]` so you can filter them. Val's own debug
  output, which used to reach your terminal and browser console, is now off by
  default. That includes the `Invalid JWT` line that printed on every request
  with an expired session cookie, the "verifying draft mode" and polling notices,
  and the Studio's sync and WebSocket chatter.

  To turn the debug output back on, for example when reporting a bug:

  - on the server, set `VAL_DEBUG=1`
  - in the browser, run `localStorage.setItem("val:debug", "1")` in the console.
    It takes effect immediately, with no reload. Remove the key to turn it off
    again.

## 0.148.1

### Patch Changes

- [#888](https://github.com/valbuild/val/pull/888) [`fff5681`](https://github.com/valbuild/val/commit/fff5681b9ac9a24b873ba74ca636240d83404e46) Thanks [@freekh](https://github.com/freekh)! - The Studio opens pages whose route has an optional segment, such as TanStack Start's `{-$locale}`. A browser percent-encodes `{` and `}` in an address, and the Studio read the module path back without decoding it, so every page of a site with its language in the URL showed "This page can no longer be found", including pages the Studio had just linked to.

## 0.148.0

### Minor Changes

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - **Check everything** on the Studio's Validate page now checks media directories
  (`s.imagedir()`, `s.filedir()`, `s.fontdir()` and `s.videodir()`) by the files
  they list:

  - An entry whose file is gone has a **Fix** that removes it from the directory.
  - An image or file entry whose recorded size or type does not match its file has
    a **Fix** that corrects it from the file, keeping its alt text.
  - A video entry whose file is gone is reported, and is removed by hand: its
    posters and captions may still be in use.
  - A remote entry is checked with its host, like any remote file.

  `val validate --fix` fixes media directories exactly as before.

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - The Studio has a **Validate** page, at `/val/validate`, and a button for it in
  the top bar with the number of errors left.

  It lists the errors the Studio already shows, as the errors page did, and adds
  **Check everything**: a check of every module on the server, including whether
  each image's and file's recorded size and type match the file itself. It runs
  only when you press it, can be stopped, and its results stay for the session.

  Where the Studio can make the fix itself — a missing or wrong width, height or
  mime type on an image, file or video — the row has a **Fix** button. A fix is an
  ordinary change: it shows up in Review, is published with everything else, and
  can be undone from the row. Fixes that need a terminal show the
  `val validate --fix` command to copy.

  `/val/errors` still works and opens the same page.

  Also fixed: `.jsonValues()` entries no longer report every image in them as
  "not checked against the file" when validated on the server.

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - **Check everything** on the Studio's Validate page now checks remote images and
  files too.

  - A remote image or file whose address no longer matches what is recorded about
    it (its size, type or the schema's options changed since it was uploaded) has
    a **Fix**, which re-reads the file and corrects it, as `val validate --fix`
    does.
  - A remote host that does not answer is shown once, at the top of the page, with
    how many files it holds and a **Try again**, rather than as an error on every
    image.
  - A file its host no longer has is shown at the image or file that uses it.

  Images and files in your unpublished changes are not asked about until they are
  published; the check makes sure the change still has them.

### Patch Changes

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - Remote files are now addressed on the host the project's settings name. For a
  project hosted by Val, that is the project's own address, and its remote images
  and files are served from there rather than from `remote.val.build`. Every other
  project is unchanged.

  - The Studio, `val validate --fix` and the MCP image tool all take the host from
    the project's settings, falling back to `remote.val.build` as before.
  - Re-reading a remote file whose recorded size or type is out of date keeps it
    on the host it was on.
  - When a remote file's host cannot be reached, tooling downloads it from the
    project's permanent `<id>.valstart.dev` address instead, and keeps it only if
    its bytes match the file the address names.

- [#818](https://github.com/valbuild/val/pull/818) [`562d032`](https://github.com/valbuild/val/commit/562d03280c3fcf97a80562e8b017dd2125ac4ad1) Thanks [@freekh](https://github.com/freekh)! - Remote files served from a project's own site (addresses like
  `https://www.acme.no/_val/file/…`) are now checked for whether that address
  still serves the project. When a custom domain has been removed or moved to
  another project, the image or file is reported, and **Fix** on the Studio's
  Validate page — or `val validate --fix` — points it at the project's permanent
  `<id>.valstart.dev` address. Nothing is uploaded or downloaded: only the address
  changes.

  Remote file addresses with a `/_val` prefix after the host are now recognised.

- [#886](https://github.com/valbuild/val/pull/886) [`4176757`](https://github.com/valbuild/val/commit/41767579b01849473a94779122fd39c07dd99234) Thanks [@freekh](https://github.com/freekh)! - The unlinked `/val/adept` page can now typecheck the live site against the
  lockfile it computed, in the browser. It works out the `node_modules` that
  `pnpm install` would make from the lockfile alone, fetches the type
  declarations of the packages the site's imports reach, and checks every
  `tsconfig.json` with the project's own TypeScript (a 6.x when the project uses
  TypeScript 7, which has no compiler that runs in a browser). It shows the
  errors by file and how long the layout, the types and the check took.
  Packages whose types could not be fetched are listed, since errors that
  involve them may be wrong, with Try again when that can help.

  This is the check the Upgrade button will run before it offers to merge an
  upgrade; nothing else in the Studio uses it yet.

## 0.147.0

### Minor Changes

- [#816](https://github.com/valbuild/val/pull/816) [`2f09cd5`](https://github.com/valbuild/val/commit/2f09cd5e2f4fc37f06917899f24f9ad2ee8d3a8b) Thanks [@freekh](https://github.com/freekh)! - Routers can give each route parameter a schema, and a URL can say which language a page is in.

  - **`s.router(router, params, item)`** takes a schema per route parameter, by the name the route file gives it (`$slug`, `[slug]`, `{-$locale}`). Each key's parameters are validated against them, and a name the route does not have is a schema error.

    ```ts
    s.router(tanstackRouter, { locale: urlLocale, slug: s.string() }, item);
    ```

  - **`s.enum(...).locales({ ... })`** says which of the project's languages each value means, so `/nb/…` can mean `nb-NO`. The tags are checked against `locales.available` in the settings module, like `s.locale()`. On a nullable enum, a second argument names the language of a URL that leaves the segment out, which only a router parameter may use:

    ```ts
    const urlLocale = s
      .enum("nb")
      .nullable()
      .locales({ nb: "nb-NO" }, { null: "en-US" });
    ```

    A router with a locale parameter makes each page a locale scope, so the Studio and validation know which language every page is in.

  - **A route's language segment can no longer be forgotten.** In a project that declares `locales.available`, a page route with a `locale` or `lang` segment (`{-$locale}`, `[lang]`) whose module gives that parameter no schema is reported, saying what to add. Any schema answers it, so a `$lang` that is not a language is silenced with its own, e.g. `{ lang: s.enum("typescript", "python") }`. It is an ordinary validation error: the Studio still opens and `val validate` lists it, but a project that already has such a route will see it after upgrading, and it blocks publishing until the parameter has a schema.
  - **The Studio's new-page form offers a language as a list.** A route parameter whose schema is a locale is picked from the project's languages, each named in its own language, with "no prefix" where the URL may leave the segment out. Other enum parameters get a list of their values, and every parameter's description is shown under it. The URL row previews what the choice puts there.
  - **TanStack optional segments (`{-$param}`)** are now understood: route validation, `useValRoute` and the Studio's new-page form accept keys with and without the segment.

- [#876](https://github.com/valbuild/val/pull/876) [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd) Thanks [@freekh](https://github.com/freekh)! - Demo mode: run the Val Studio with no account and no backend (TanStack Start).

  `<ValApp demo>` starts Val's own server in the visitor's browser tab, and the Studio talks to it there instead of to `/api/val`. Edits show up in the page as they are typed and are held in the tab's memory: nothing is sent anywhere, and a reload starts over. Images and videos can be uploaded too: a small service worker, served by `initValDemoServer()`, hands the upload and the unpublished files to the server in the tab, so an uploaded photo or video shows in the page with nothing leaving the browser. Uploads are capped by their size after encoding. Pair `<ValApp demo>` with `<ValProvider demo>` on the site and `initValDemoServer()` from the new `@valbuild/tanstack/demo` entry on the API route. In a demo the Studio opens with a guided tour, Publish explains what it would do instead of publishing, and Preview in a new tab is shown but disabled.

  Also:

  - `@valbuild/server/browser` is a new entry: Val's request handling, bundleable for a browser. The TypeScript compiler, which only publishing and history need, is loaded when they ask for it, so a browser bundle of the server is about 140 KB rather than 3.6 MB.
  - `s.image({ encode })` now scales an image down in browsers that cannot write WebP (Safari), as a JPEG or PNG in the image's own format, instead of uploading it at full size.
  - `GET /profiles` answers with no profiles, rather than an error, when edits are stored locally and no project is configured.

### Patch Changes

- [#876](https://github.com/valbuild/val/pull/876) [`cb04e58`](https://github.com/valbuild/val/commit/cb04e586db1e3ffd20ec1fee744561b1c8f8cffd) Thanks [@freekh](https://github.com/freekh)! - `s.image({ encode: { type: "webp" } })` now produces WebP in Safari too, including on iPhone and iPad.

  Safari's canvas cannot write WebP, so the Studio used to fall back to a JPEG (or a PNG) there, or to the original file when `accept` allowed only WebP. Now it encodes those images with libwebp, compiled to WebAssembly, at the same quality and size as everywhere else. The encoder is downloaded only by a browser that needs it, once per page, from `content.val.build`, the same place the Studio's bundler is served from. Browsers that can already write WebP never download it. If it cannot be loaded, uploads still work: the image is scaled down as a JPEG or PNG as before, or the original is uploaded.

  A deployment that cannot reach `content.val.build` can serve the encoder itself and point the Studio at it with `globalThis.__VAL_WEBP_SIMD_WASM_URL__` and `globalThis.__VAL_WEBP_WASM_URL__`, the same way `__VAL_ROLLDOWN_WASM_URL__` works for the bundler.

## 0.146.4

### Patch Changes

- [#879](https://github.com/valbuild/val/pull/879) [`59ff6c3`](https://github.com/valbuild/val/commit/59ff6c367bc313b2bb7718b00c1641aaccab949d) Thanks [@freekh](https://github.com/freekh)! - Review changes now works on a phone. On anything narrower than 1024px the
  compare dialog fills the screen and shows one side at a time, with the list of
  changes in a drawer. Before, it squeezed the desktop layout into the screen
  and every value wrapped one letter per line.

  Reverting on a phone has its controls at the bottom of the screen: **Revert
  all** and **Done** sit under the diff instead of above it, and each change has a
  ↶ button at the end of its row, next to who made it. On any touch screen a
  change's undo action and its authors are always shown, since there is no
  hover to reveal them.

- [#877](https://github.com/valbuild/val/pull/877) [`c31f609`](https://github.com/valbuild/val/commit/c31f609fdeed79aa0e139fa4f652ba0684e96ea3) Thanks [@freekh](https://github.com/freekh)! - The Studio has an unlinked page, `/val/adept`, for trying out dependency
  upgrades on a hosted project: it computes a lockfile for the live site's
  `package.json`, previews each kind of upgrade from it, and fetches the type
  declarations and TypeScript compiler a typecheck would load. It only shows
  results; nothing on it is staged or published. Nothing links to it yet.

  For it, the server now forwards Val Build's `/adept/*` routes for a signed-in
  Studio session: lockfiles, upgrades, their jobs, type bundles and the
  compiler. Like everything else the Studio asks Val Build for, they go with the
  project's own credential, and they are open at a proposal's address too,
  since they publish nothing.

## 0.146.2

### Patch Changes

- [#871](https://github.com/valbuild/val/pull/871) [`e4913e1`](https://github.com/valbuild/val/commit/e4913e1f1178e09987a7c03fd540909ab4b499b0) Thanks [@freekh](https://github.com/freekh)! - An image, file or video picked from a gallery is checked against the gallery as it is now. Picking one uploaded since the site was built (still unpublished, saved in a proposal, or published without a rebuild) used to fail with "The gallery does not have an image at …" and refuse the save. In a proposal, Save now reads "Fix N" and goes to the validation errors instead of being refused by the server, as Publish does on the site.

- [#867](https://github.com/valbuild/val/pull/867) [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9) Thanks [@freekh](https://github.com/freekh)! - When a publish breaks a page on a site with proposals, its changes are no longer
  held back on the site: they move into a proposal of their own, with any later
  changes to the same pages, so everyone else keeps publishing. The Studio says
  so — "Publishing broke the site" — and offers **Open the proposal**, where the
  changes can be fixed and published. Sites without proposals hold the changes
  back as before.

- [#867](https://github.com/valbuild/val/pull/867) [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9) Thanks [@freekh](https://github.com/freekh)! - Publishing a proposal is no longer blocked by other people's unpublished changes
  on the same pages. When Publish is pressed in a proposal, Val works out which of
  those changes conflict with it: those move into a new proposal, named "Moved when
  “…” was published", which the people who wrote them own together; the rest stay
  unpublished on the site, where they were. The Publish dialog says beforehand how
  many changes will move and whose they are.

  If someone changes those pages while the proposal is being published, the
  publish stops and asks you to press Publish again, so nothing moves on an
  outdated plan.

- [#867](https://github.com/valbuild/val/pull/867) [`04f81ba`](https://github.com/valbuild/val/commit/04f81baeee4a98054c0673ca9fdc34bc5cadacb9) Thanks [@freekh](https://github.com/freekh)! - Publish only some of your changes: tick them in Review and press **Publish
  selected**. On a site with proposals, Val moves them into a proposal of their
  own and publishes it straight away; everything else stays unpublished, as it
  was.

  Some changes cannot be published apart — two edits to the same list, say — so
  the confirm says what comes with your selection and whose it is before anything
  moves. If the site is published while yours is being prepared, nothing is
  published and you are asked to press it again. If publishing stops after the
  changes have moved, they are safe in their proposal, and Review offers to open
  it as well as to try again.

## 0.146.1

### Patch Changes

- [#865](https://github.com/valbuild/val/pull/865) [`2db91a5`](https://github.com/valbuild/val/commit/2db91a5d2a280727eb2b1064e853a03be283289f) Thanks [@freekh](https://github.com/freekh)! - The Studio no longer fills the browser console with `Schema not found for …`
  errors on projects with an `s.imagedir()` or `s.videodir()`. The fields an
  entry holds beside the ones the gallery edits (an image's `hotspot`, a video's
  `poster`, `posterTime`, `startTime`, `endTime` and `captions`) were reported as
  missing schemas on every change, thousands of times per page.

## 0.146.0

### Minor Changes

- [#861](https://github.com/valbuild/val/pull/861) [`89b0fa8`](https://github.com/valbuild/val/commit/89b0fa82a3ae0d8ccd5d0282c1034f1f40cc4e26) Thanks [@freekh](https://github.com/freekh)! - Proposals can be brought up to date with the site, like a pull request.

  - **Update from the site** merges what was published on the site since a proposal started into the proposal, field by field. Where the site and the proposal changed the same field, the Publish dialog shows both and asks which to keep.
  - **With code:** a proposal that changes code, or a site whose code changed since the proposal started, is updated too. The Studio runs each version's schemas in the tab, and the merged code is built before it can be published.
  - Publish offers **Update from the site** whenever the site has moved under the proposal.

- [#864](https://github.com/valbuild/val/pull/864) [`f0c7d27`](https://github.com/valbuild/val/commit/f0c7d27846c21f81ff6ce79c579185150bc0d063) Thanks [@freekh](https://github.com/freekh)! - Patch groups are removed. **Publish** now publishes every pending change, and
  the Review list shows everyone's pending changes in one list. To keep changes
  out of a publish, move them to a proposal.

  Draft reads no longer send `own_patch_groups_only`, `patch_id` or
  `include_patch_groups`, and the server no longer has the patch-group routes or
  fields. A content host that still sends them is fine: they are ignored.

## 0.145.1

### Patch Changes

- [#860](https://github.com/valbuild/val/pull/860) [`a45f595`](https://github.com/valbuild/val/commit/a45f595a5e20b009d4110bbef8ebdc08b2d731d7) Thanks [@freekh](https://github.com/freekh)! - `val publish` and the Studio now tell Val Build which version of the platform's React and TanStack a build was made against. If the platform is updated while a build is running — a project's CI can take several minutes — that build is no longer published onto a platform it was never checked against: the publish stops with a message saying the platform was updated and to build again, and the next build is checked against what it will run on. A build published with `val publish --artifacts` was made elsewhere and does not say, and publishes as before.

## 0.145.0

### Minor Changes

- [#859](https://github.com/valbuild/val/pull/859) [`f085be0`](https://github.com/valbuild/val/commit/f085be0eb5bdc195e9d8cdb15dd5f8acfdabe23c) Thanks [@freekh](https://github.com/freekh)! - An edit Val Build refuses to save because of the project's plan — the Free plan's 1,000 changes a week are used, or a Hosted trial has ended — is now kept in the Studio instead of being reverted.

  - `PUT /patches` answers such a save with a `403` of type `plan-refused`, carrying Val Build's reason and fix as data and which patches of the request it did save. It used to answer `400 patch-error`, which the Studio reads as a bad patch and drops.
  - The Studio keeps the refused edits and any made after them, shows the plan notice with **Upgrade** or **Add a card** beside it, and saves them by itself once the plan allows it: as soon as Val Build says editing is open again (an owner added a card, the week moved on), and otherwise by trying again now and then. A publish or a restore that meets held edits says why, in Val Build's words, instead of suggesting the connection.
  - The MCP write tools answer a refused write as `forbidden`, with Val Build's sentence, instead of `internal`.

- [#858](https://github.com/valbuild/val/pull/858) [`dda5c52`](https://github.com/valbuild/val/commit/dda5c523698395c6dfb96ae8e39dae04307ec332) Thanks [@freekh](https://github.com/freekh)! - The Studio now says what a project's Val Build plan allows, before a save is refused and when one is, with the next step beside it.

  - **Hosted trial:** the top bar shows the days left, how many of the trial's 3 publishes are used and how much of the trial's usage is gone, with **Add a card**. When the 3 publishes are used, editing carries on and a notice says a card is needed to publish again. When the trial has ended, the Studio is read-only and the notice says until when the site keeps running.
  - **Free:** from 800 changes in 7 days the top bar shows how many are left this week (publishing is never limited), with **Upgrade to Pro**. At 1,000 the notice says when editing opens again, in your own time zone.
  - **Hosted usage:** past 80% of a month's included usage, and once traffic or storage is used up, the notice says what happens and offers **Allow extra usage** on the project's page.
  - **Remote files on Free:** an image or file upload Val Build refuses says that remote files are part of Pro, with **Upgrade to Pro**.

  Owners get the button that fixes it. Everyone else is told who the owners are, by name, and can email them from the notice. A refused save, publish or upload makes the Studio ask Val Build again, so the right notice appears straight away, and the error toast of a refused write gets **Open Billing** (or **Ask an owner**) beside it.

### Patch Changes

- [#851](https://github.com/valbuild/val/pull/851) [`b6cb939`](https://github.com/valbuild/val/commit/b6cb9395d8bdcd5182e9c6ba84f5284930de2fa5) Thanks [@freekh](https://github.com/freekh)! - New `s.int()` for whole numbers, `.step()` on `s.int()` and `s.number()`, and a slider for both:

  ```ts
  s.object({
    columns: s.int().min(1).max(6),
    opacity: s
      .int()
      .min(0)
      .max(100)
      .step(5)
      .render({ as: "slider", min: 0, max: 100 }),
    lineHeight: s.number().render({ as: "slider", min: 1, max: 2, step: 0.1 }),
  });
  ```

  - `.min()`, `.max()` and `.step()` are rules the validator checks. A step is counted from `min`, or from 0 when there is none.
  - `.render({ as: "slider", min, max, step? })` is how the field is edited: a slider, with a box beside it for typing an exact value. `min` and `max` are required. The slider's step defaults to the schema's `.step()`, then to 1.
  - The slider can only produce values the schema accepts. A slider outside `.min()`/`.max()`, with a step that is not a multiple of `.step()`, or with decimals on an `s.int()` throws where the schema is defined.
  - A value outside the slider's range is still valid content. The field says it is out of the slider's reach and offers "Set to" the nearest stop. A value that breaks a rule offers "Round to" the nearest allowed value.
  - Fixed: `.min(0)` and `.max(0)` on `s.number()` were ignored.
  - A new item of a number schema starts at the nearest allowed value instead of `0`, so `s.int().min(1)` starts at 1.

- [#856](https://github.com/valbuild/val/pull/856) [`ac0bb7c`](https://github.com/valbuild/val/commit/ac0bb7cb5a99df022b198326a5f8a0cf61e45388) Thanks [@freekh](https://github.com/freekh)! - The Studio's read-only notice no longer speaks of an organization's trial. On Val Build an organization has no trial of its own any more, and a whole organization's Studio is read-only only after a failed payment, so the notice says that, with **Update payment** for an owner. A read-only reason the Studio does not know is still shown, with Billing for an owner.

## 0.144.12

### Patch Changes

- [#854](https://github.com/valbuild/val/pull/854) [`2193e3a`](https://github.com/valbuild/val/commit/2193e3ae133cd05dd73d0937dde7c15c88417f71) Thanks [@freekh](https://github.com/freekh)! - On an iPhone or in Safari, **Publish** in a proposal opens a builder tab only when the merge has something to build. A proposal of content alone, or one whose code is already built, is now published from the page itself. A merge that turns out to need a build asks for the tab with one more tap, and that tap now publishes the proposal rather than the site's own pending changes.

## 0.144.11

### Patch Changes

- [#852](https://github.com/valbuild/val/pull/852) [`c606395`](https://github.com/valbuild/val/commit/c60639571f9e836726dfef38e6bd0defc503d726) Thanks [@freekh](https://github.com/freekh)! - A proposal's code can be built from every browser, an iPhone included. Where the Studio cannot build itself (Safari, and every browser on iOS), **Build** hands the build to a builder tab at the proposal's address, as Publish does, and follows it to the end. If the browser does not let the tab open — the assistant's `build_proposal` is not a tap — the button becomes **Open the tab to build**.

## 0.144.10

### Patch Changes

- [#849](https://github.com/valbuild/val/pull/849) [`0a061c1`](https://github.com/valbuild/val/commit/0a061c124408aa127c5042c9e3a602d7dd9daf13) Thanks [@freekh](https://github.com/freekh)! - An unpublished change to a `.val` file that has since been renamed or deleted no longer holds the Studio on "Loading unpublished changes…". The Studio now names the file and offers **Discard** beside the message. If the file comes back, the change applies again.

## 0.144.9

### Patch Changes

- [#846](https://github.com/valbuild/val/pull/846) [`c44b561`](https://github.com/valbuild/val/commit/c44b5611cf9e557b6b744704703dbff0cb8b23b0) Thanks [@freekh](https://github.com/freekh)! - History is shown for projects hosted by Val Build and inside a proposal, where it lists the proposal's own saves. On the site of a project with proposals, a restore — one field, one module, or "Put everything back" — opens a new proposal with the restored values in it, so it is reviewed there before it is published.

  History also reads a hosted project's first commit, which has no parent: "Go back to this point" failed on it.

  "Go back to this point" on the site brings back the code as well as the content: the proposal it opens stages the files of the build the site served then, and serves that build at once.

- [#848](https://github.com/valbuild/val/pull/848) [`a2125af`](https://github.com/valbuild/val/commit/a2125af79d2b2401c40bce3d8fcf0431bb101cbf) Thanks [@freekh](https://github.com/freekh)! - The deployments list says when each publish started, and nothing about how it went: the status bar's one status (Live, Building, Reaching edges) says where the site is. "Reaching visitors" is now "Reaching edges".

## 0.144.8

### Patch Changes

- [#844](https://github.com/valbuild/val/pull/844) [`6fd8f79`](https://github.com/valbuild/val/commit/6fd8f791a83d37f95dc3ae12bd8025ccf81e4a7c) Thanks [@freekh](https://github.com/freekh)! - Publishing a proposal that changes only content no longer builds the site. Its content goes live on the build the site already serves, the way a content-only publish on the site does.

- [#844](https://github.com/valbuild/val/pull/844) [`b67c03e`](https://github.com/valbuild/val/commit/b67c03ee1876803c31098098ae0becf3f4ad6ade) Thanks [@freekh](https://github.com/freekh)! - Publishing a proposal now says what blocks it, and what to do about it:

  - When the site's code changed after a proposal with code changes started, the Publish dialog offers **Update from the site**. It moves the proposal onto the site as it is now, and its code then needs building again ("Build required").
  - When someone published changes to the same page since the proposal started, the dialog names the fields each side changed.

## 0.144.7

### Patch Changes

- [#842](https://github.com/valbuild/val/pull/842) [`45ee083`](https://github.com/valbuild/val/commit/45ee0831393345dab08093575d4ed652e20e1229) Thanks [@freekh](https://github.com/freekh)! - In a proposal on a hosted project, the Studio's assistant can now change the project's code, not only its content:

  - `list_files` and `read_file` read the project's code. In a proposal they read the proposal's version of it.
  - `write_files` stages whole files in the proposal, or deletes them.
  - `build_proposal` builds those files in the tab, so the proposal's preview shows them. Nothing is published: the site changes only when the proposal is published.

  The top bar shows **Build required** while staged code is not in the preview yet, and the same button builds it. A failed build says why on the button, and pressing it again builds again.

  On the site itself, code is never changed directly. A code change asked for there is refused, and New proposal opens so the change can be made in one.

## 0.144.6

### Patch Changes

- [#840](https://github.com/valbuild/val/pull/840) [`4e237c9`](https://github.com/valbuild/val/commit/4e237c9b66e059344fa4c800587c572d125aa8f9) Thanks [@freekh](https://github.com/freekh)! - On val.build, "Reaching visitors" after a publish now takes about 10 seconds instead of a minute. Visitors read the published site from a cache the platform refreshes every few seconds, so when the indicator stops, everyone sees the change.

## 0.144.5

### Patch Changes

- [#839](https://github.com/valbuild/val/pull/839) [`39e8db3`](https://github.com/valbuild/val/commit/39e8db34cf56c6c43ffff0d3acfe8e0839fa55a9) Thanks [@freekh](https://github.com/freekh)! - A publish that breaks a page no longer stops everyone else publishing. On val.build, the changes it had are held back: the Publish button says how many, and publishes go without them until someone presses Try again or Discard on the failed publish.

  Publish can be pressed while this tab is still building the last publish. The new publish waits its turn and is built when the current one ends.

  Discarding a change that is being published now says so, instead of failing silently. From there you can cancel the publish, which then discards the change, or wait for the publish to end.

## 0.144.4

### Patch Changes

- [#835](https://github.com/valbuild/val/pull/835) [`e70a261`](https://github.com/valbuild/val/commit/e70a261ed8c0938b635214721fc4e445704b1f1f) Thanks [@freekh](https://github.com/freekh)! - A build is now named by what it was built from rather than by what it produced, so publishing the same project files again reuses the build the site already has. When that build is still held, the Studio skips building and uploading it.

## 0.144.3

### Patch Changes

- [#833](https://github.com/valbuild/val/pull/833) [`99fcac5`](https://github.com/valbuild/val/commit/99fcac527f2d5ba37c4b132ef08189b955d69e51) Thanks [@freekh](https://github.com/freekh)! - A draft page no longer flips back to the text from before a content-only publish.

  After content was published without a build, the Studio's overlay on a draft page started from the text compiled into the build, which still held the old content, and handed it to the page. Depending on which arrived first, an editor reloading the page saw the new text, then the old, then the new again, in a freshly opened tab and long after the publish. Visitors were not affected.

  The page now hands the overlay the content it serves (`ValDraft.base`, from the content version and any proposal's saves), and the overlay starts from that instead of the build's text, so the two never disagree.

  The same holds for `.jsonValues()` entries: where the overlay has not loaded an entry, `useValKey` and `useValRoute` now fall back to the content version's entry, as the server did, before the build's.

- [#833](https://github.com/valbuild/val/pull/833) [`0e09e9c`](https://github.com/valbuild/val/commit/0e09e9cdac4918bdfa1c01a92a8968a516f8c0c6) Thanks [@freekh](https://github.com/freekh)! - Publishing only text from an iPhone, or from the overlay on a site, no longer opens a builder tab.

  A page that cannot build a site (every iOS browser, and the overlay) used to open a tab to build every publish. A publish that changes only content goes live on the build already there, so that tab did its first step and closed. The page now publishes it itself. A tab still opens, during the tap, when the publish adds or removes a file kept in the project. If the server decides the publish needs a build after all, a **Build in a new tab** button finishes that same publish.

  The overlay now shows a card for a publish it makes itself: **Publishing**, then **Live after** a few seconds, or why it failed. If the publish needs a build after all, the card offers **Build in a new tab**.

## 0.144.2

### Patch Changes

- [#832](https://github.com/valbuild/val/pull/832) [`ab0ea20`](https://github.com/valbuild/val/commit/ab0ea2046e3872c4955f34b363881f76d48d1b1e) Thanks [@freekh](https://github.com/freekh)! - A site served by Val's platform can now be given its content separately from its build. When the platform hands a TanStack app a content version (`VAL_CONTENT`) that differs from what the build bundles, Val renders that content, in the Studio and in draft mode too. It reads it the way it already reads a proposal's saved content.

  Nothing changes for an app that is not given one, and nothing hands one over yet. This is the reading side of publishing content without rebuilding the site.

  A version too large for one environment variable can name others under `refs` (`"env://VAL_CONTENT_1"`), each holding one module's Source or one file's text. Only `refs` is resolved, never a string inside your content, and only variables named `VAL_CONTENT_<n>` are read.

  At a proposal's address, a proposal's saved content is shown over the content version the site serves, so modules the proposal did not change show what the site shows rather than what the build bundles.

  When Val's platform puts a publish live without building the site, because it changed only content, the Studio shows it being checked and going live instead of "Building".

- [#829](https://github.com/valbuild/val/pull/829) [`44a5636`](https://github.com/valbuild/val/commit/44a5636955e005a40f2e6c8544e5cf4378fd0fdf) Thanks [@freekh](https://github.com/freekh)! - Val Studio now shows errors in a gallery's keys, and does not publish them. A remote URL in an `s.imagedir()`, `s.filedir()` or `s.videodir()` gallery that is not `.remote()`, a remote URL that is not valid, or one outside the gallery's directory was hidden in the Studio and did not stop a publish, because it was treated as something saving would repair. Nothing repairs it, so the entry's tile is now marked with the error and publishing waits until it is fixed. `npx val validate` already reports these errors.

## 0.144.0

### Patch Changes

- [#788](https://github.com/valbuild/val/pull/788) [`a84271c`](https://github.com/valbuild/val/commit/a84271c534822071c1e428cf9990602459682d25) Thanks [@freekh](https://github.com/freekh)! - Fixes to `npx val validate` for `s.imagedir()` and `s.filedir()`, and the `s.image(galleryVal)` / `s.file(filesVal)` fields that use them:

  - **`--fix` now updates every field that uses an uploaded image or file.** When `--fix` moves an entry of an `s.imagedir(dir).remote()` or `s.filedir(dir, options).remote()` to Val Remote, the entry's key changes from the local path to the remote URL. Fields that held the old path were left pointing at it, and reported "The gallery does not have an image at …" with nothing to fix it. Now `s.image(galleryVal)` and `s.file(filesVal)` fields, and images in rich text (`s.richtext({ img: s.image(galleryVal) })`), are updated in the same run. The VS Code extension's "upload to Val Remote" updates them in the same edit, including fields inside `.jsonValues()` entries, which live in their own `*.val.json` files.
  - **A field that uses an image or file from a `.remote()` gallery is no longer reported as "Expected local image, but found remote".** The gallery decides whether its files are on Val Remote; the field only has to name a file the gallery has. Before, `--fix` would download the file and point the field at a path the gallery did not have.
  - **Images uploaded through a field into a `.remote()` gallery.** When you upload an image through an `s.image(galleryVal)` field in Val Studio, the field stores the remote URL and the gallery stores the image under its local path. Validation now accepts this, and `useVal` / `fetchVal` now fill in the image's `width`, `height` and `mimeType` from the gallery for it, as they do for every other gallery image.
  - **Errors in a gallery's keys are reported.** A remote URL in a gallery that is not `.remote()`, a remote URL that is not valid, or one outside the gallery's `dir` was silently ignored by `npx val validate`. It is now reported as an error. `--fix` does not change it: you decide whether the key or the gallery's options are wrong.
  - **A file is no longer reported as valid when it still has an error.** When `--fix` fixed one error in a file and another error was left, the file could be printed as "✔ valid".

## 0.143.1

### Patch Changes

- [#820](https://github.com/valbuild/val/pull/820) [`49969c1`](https://github.com/valbuild/val/commit/49969c1e9f7c39f9cea1a97c91d59dbba6fe3f95) Thanks [@freekh](https://github.com/freekh)! - The progress spinner in the AI chat no longer flashes a green box on iPhone.

  One of the spinner's frames was a character iOS draws as an emoji, a green square with a star in it. It has been replaced with a similar star that is always drawn as plain text.

- [#823](https://github.com/valbuild/val/pull/823) [`ee8e2a2`](https://github.com/valbuild/val/commit/ee8e2a23272a512b43a03fb5f61fc0ddecd61dc4) Thanks [@freekh](https://github.com/freekh)! - New proposal always makes a new proposal. The Name field starts with a random two-word name you can keep or type over, and pressing Create twice, or again after a lost answer, still makes only one.

- [#823](https://github.com/valbuild/val/pull/823) [`d6cc677`](https://github.com/valbuild/val/commit/d6cc6777cf9c2bbef3ba25e43a6227631523758e) Thanks [@freekh](https://github.com/freekh)! - Publishing a proposal now works on an iPhone.

  An iPhone cannot run the bundler in the Studio page, so Publish in a proposal failed there with "The bundler needs a cross-origin isolated page", and left the proposal stuck while its merge waited for a tab that could build it. Publish in a proposal now does what the site's Publish already did: it opens a tab that can build, and that tab presses the merge, builds it and sees it go live. A proposal with unsaved changes is saved first, and Publish asks for a second tap to open that tab.

  Any Studio tab that is handed a waiting merge can now also build it.

- [#823](https://github.com/valbuild/val/pull/823) [`54aacab`](https://github.com/valbuild/val/commit/54aacab71893a95145183e4e9fefbfac945be24d) Thanks [@freekh](https://github.com/freekh)! - Publishing a proposal now goes through the same publish as the site: the status bar follows it, a failure offers Try again in the same place, and it is built in a new tab on devices that cannot build, exactly as a site publish is.

- [#822](https://github.com/valbuild/val/pull/822) [`2577f4e`](https://github.com/valbuild/val/commit/2577f4e8ff19f5ea155040d4d9588b2dbc756ad9) Thanks [@freekh](https://github.com/freekh)! - The Studio's top bar no longer has a Share button. Members is the one people button now, on a phone and on a computer. To invite someone who is not in the organization yet, open Members and use "Invite to {org}".

## 0.143.0

### Minor Changes

- [#813](https://github.com/valbuild/val/pull/813) [`f7c25bd`](https://github.com/valbuild/val/commit/f7c25bd4b44c288db8e5ab914e6d8a72c0216ba5) Thanks [@freekh](https://github.com/freekh)! - New: `s.font(fontsVal)`, a field that picks a font from an `s.fontset()`.

  ```ts
  s.object({
    headingFont: s.font(fontsVal),
    title: s.string(),
  });
  ```

  It stores `{ path }` like `s.file(fontsVal)` does, and refuses a module that is not a font set. In the Studio, a font field is shown among its object's other fields as a small row — the letter "A" set in the chosen font, and the font's file name. Click it to open the field, which shows every font in the set to pick from, an upload button, and a full specimen of the chosen font. This applies to `s.file()` fields that point at a font set too.

- [#813](https://github.com/valbuild/val/pull/813) [`729c4ed`](https://github.com/valbuild/val/commit/729c4edfa28f5a2942c435ccf225e65858b080cc) Thanks [@freekh](https://github.com/freekh)! - New: `s.fontset()`, a collection of fonts.

  ```ts
  const fontsVal = c.define(
    "/content/fonts.val.ts",
    s.fontset({ dir: "/public/val/fonts" }),
    {},
  );
  // a field that picks one of them
  s.object({ headingFont: s.file(fontsVal) });
  ```

  It is an `s.fileset()` whose `accept` defaults to the web font formats (`font/woff2`, `font/woff`, `font/ttf`, `font/otf`); pass `accept: "font/woff2"` to allow only WOFF2. Fonts are not converted on upload.

  The Studio now previews fonts set in themselves — in the gallery, in the picker of a field that points at a font set, and in the field — wherever a file is a font, including fonts in an ordinary `s.fileset()`.

  Font uploads are typed from their bytes, so a font is stored as `font/woff2`, `font/ttf` and so on even when the browser reports no type for it. Files ending in `.ttf`, `.otf` and `.woff` now map to the `font/` types rather than the older `application/x-font-*` names, which are still accepted where they are already stored.

### Patch Changes

- [#817](https://github.com/valbuild/val/pull/817) [`8cadf84`](https://github.com/valbuild/val/commit/8cadf840e8a47168172286ce6a9ac4b15dfe596c) Thanks [@freekh](https://github.com/freekh)! - Saving twice in a row in a proposal now works.

  After a Save in a proposal, the Studio went back to showing the content from before that save, although the proposal had it. The next edit was then made on top of content the proposal had already moved past, and its save failed. Two changes fix it:

  - A change this tab saved is no longer mistaken for one that was thrown away when it leaves the server's list of pending changes. It stays on screen.
  - After a Save in a proposal, the Studio reads the proposal's new content straight away, instead of on its next periodic check, which could be twenty minutes away.

## 0.142.0

### Minor Changes

- [#806](https://github.com/valbuild/val/pull/806) [`f14e0aa`](https://github.com/valbuild/val/commit/f14e0aabedba07b832b1453d49635af5d2fbc019) Thanks [@freekh](https://github.com/freekh)! - New: a **Members** button in the Studio's top bar, beside Share, for projects connected to Val Build.

  It lists who can open the project: the organization's owners, and the people chosen for it. Owners and developers can add someone from the organization or remove them, and owners see what each seat costs. "Invite to {org}" in the same panel brings in someone new. Share still lists the organization's members and invites.

  An invite created from a Studio's Share panel now also lets the person open that project. Before, they only joined the organization, which no longer opens its projects.

- [#812](https://github.com/valbuild/val/pull/812) [`521fe94`](https://github.com/valbuild/val/commit/521fe9400c0b660aa5b3642942cd0cc26622f193) Thanks [@freekh](https://github.com/freekh)! - New: when a project's organization on Val Build is read-only, the Studio says so above the editor before anyone starts typing. An organization becomes read-only when its trial has ended, or when a payment failed and the grace period has run out.

  The site keeps running, but nothing can be saved or published until the plan is fixed. An owner gets a button to Billing (**Start Pro** or **Update payment**). Everyone else sees who the owners are and gets a button to email them.

### Patch Changes

- [#814](https://github.com/valbuild/val/pull/814) [`1671bce`](https://github.com/valbuild/val/commit/1671bce6f0b65dac77e51655f24ef825f4671ebb) Thanks [@freekh](https://github.com/freekh)! - Publishing from an iPhone no longer gets stuck on "Starting the publish".

  On a phone, Publish opens a builder tab to build the site, and iOS pauses the page you pressed Publish on as soon as that tab opens. That page used to be the one that started the publish, so the builder tab could wait for it indefinitely. It happened most often when you pressed Publish right after making a change, while that change was still being saved. The builder tab now starts the publish itself, waits for your last change to be saved first, and the page you came from picks it up when you go back to it. "Try again" on a failed publish and "Update site" work the same way.

  If something does go wrong, the builder tab now says what happened and what to do instead of spinning: a publish that could not reach Val is retried, and one that cannot go ahead says why.

  Reloading the builder tab, going back to it or opening its link again now shows how that publish went instead of starting it again.

- [#805](https://github.com/valbuild/val/pull/805) [`bb63738`](https://github.com/valbuild/val/commit/bb63738aabed1cf1287611ecaab7c35fc4b08a12) Thanks [@freekh](https://github.com/freekh)! - Publish in a proposal: merging it into the site. The dialog shows whether it can go now, and names who to ask when it cannot; Publish saves anything unsaved, builds the site with the proposal in this tab, and content checks it renders and makes it live as one change. A merged proposal is finished: its Studio says so above the editor, and anything written in it while it merged is moved to a new proposal, which the Studio offers to open. Review in a proposal now compares it with the site, saved and unsaved changes alike.

- [#805](https://github.com/valbuild/val/pull/805) [`3d2b9e8`](https://github.com/valbuild/val/commit/3d2b9e8c11aa6a4449527e2a1bbb363566797a14) Thanks [@freekh](https://github.com/freekh)! - Proposals in the Studio, for projects on the Val platform that have them turned on: a switcher in the top bar to move between the site and its proposals, New proposal, Rename, Close and All proposals (with Reopen), and — inside a proposal — Save where Publish is, in the proposal's colour. Nothing is shown for a project without proposals. At a proposal's address the server now refuses to publish to the site, so a Save there can never start a site build.

- [#815](https://github.com/valbuild/val/pull/815) [`a3236a5`](https://github.com/valbuild/val/commit/a3236a5f2c41b92422b40340dba060b53218c6ab) Thanks [@freekh](https://github.com/freekh)! - Fixed: a project that is not connected to Val Build yet (no `project` in `val.config`) no longer gets errors from the Studio on every page load. The Studio used to ask for the assistant, its conversations and the project's members anyway, and got `401` and `500` answers that showed up in the browser console and as an issue badge in the Next.js dev overlay. It now asks only once there is a project to ask about, and the assistant is hidden until there is. The chat used to say "Login to use AI chat" in that state, which no login could fix.

  A project named only in the `VAL_PROJECT` environment variable counts as connected, as it always did on the server.

## 0.141.1

### Patch Changes

- [#809](https://github.com/valbuild/val/pull/809) [`6faacda`](https://github.com/valbuild/val/commit/6faacda398fc92bec187b7afe07a53228a6f2a3b) Thanks [@freekh](https://github.com/freekh)! - After a publish fails, the Studio no longer looks as though it is still publishing.

  - The status bar shows "Not published" as soon as your publish fails. It used to show "Reaching visitors" for up to a minute when the publish before it had gone live less than a minute earlier.
  - The Publish button is offered again for the changes that did not go out. It used to read "Publishing" beside the "Could not publish" message until the Studio next heard from the content service, which could take up to twenty minutes.

- [#808](https://github.com/valbuild/val/pull/808) [`14b18d7`](https://github.com/valbuild/val/commit/14b18d7cb145cec1bc1cd832b9ca857ff4b45adc) Thanks [@freekh](https://github.com/freekh)! - A project with `files: { remote: true }` can save text edits without remote-file credentials: in local development without `val login` or a project id, and on a server without `VAL_API_KEY`.

  Before, a save asked for remote credentials whenever any schema in the project was remote. With `files: { remote: true }` that is every media schema, so every save was refused, even a typo fix. Now it asks only when the change being saved contains a remote file.

  When uploads are unavailable, the Studio now shows a card above the editor. It says what is wrong and gives the fix: a link to admin.val.build or the `val login` command to copy. When the cause is missing setup (no project id, not logged in, no API key) it also says that text edits still save and publish. Dismissing it leaves an "Uploads off" item in the status bar, or in the account sheet on a phone, that brings it back. This replaces the red bar that covered the top of the Studio, the Publish button included, and the login dialog that opened on every load.

## 0.141.0

### Minor Changes

- [#802](https://github.com/valbuild/val/pull/802) [`199e214`](https://github.com/valbuild/val/commit/199e21471d98806fb34c579cb876560078c928b9) Thanks [@freekh](https://github.com/freekh)! - New: `files: { remote: true }` in `val.config.ts` stores every image, file and video on Val's remote content host.

  ```ts
  const { s, c, val, config } = initVal({
    project: "myorg/myproject",
    files: { remote: true },
  });
  ```

  With it, `s.image()`, `s.file()`, `s.video()`, `s.imageset()`, `s.fileset()`, `s.videoset()` and `s.richtext({ img: true })` behave as though `.remote()` had been written on them. Images already in the project are reported as `image:upload-remote` until they are uploaded; `npx val validate --fix` does that.

  **Required in the Val app.** A project running there (`VAL_ENV=app`) refuses to start without it, with an error that says what to add, and `val publish` refuses before it builds.

  **Breaking:** `files.directory` has been removed from `val.config.ts`. Local files that have no `dir` of their own are stored in `/public/val`, which was the default.

- [#779](https://github.com/valbuild/val/pull/779) [`ba3f330`](https://github.com/valbuild/val/commit/ba3f3300a3dd8649e154097cdfca3b64db209d89) Thanks [@freekh](https://github.com/freekh)! - New: `s.video()`, for mp4/WebM files and HLS streams.

  ```ts
  const schema = s.object({
    intro: s.video({ stream: { type: "hls" } }),
  });
  ```

  - **Upload and play in the Studio.** A video field shows a player, the file's size and length, and progress while it uploads.
  - **HLS streaming without a video service.** With `stream: { type: "hls" }`, the Studio converts an upload to an HLS stream in the editor's browser before it uploads it. It makes one H.264 rendition per height (1080p, 720p and 480p by default, and never larger than the upload) and stores them as a folder of files next to your other uploads. Nothing is installed in your app for this: the converter ships inside the Studio and is only downloaded when someone uploads to a streaming field. A browser that can't convert (no WebCodecs, or a non-https address) uploads the original file and says so.
  - **Poster:** pause on a frame and choose "Use current frame". The frame is saved as an image, and `posterTime` records where it was taken.
  - **Start and end:** play part of a video without cutting the file.
  - **Focal point:** marks what must stay in frame when the page crops the video.
  - **Description:** text for people who can't see the video.
  - **Captions:** one WebVTT file per language. `.srt` files are converted on upload.
  - **`<ValVideo>`** in `@valbuild/next` and `@valbuild/tanstack` renders all of the above and is click-to-edit. For HLS in browsers that can't play it natively, pass `hls={() => import("hls.js")}`. It is only loaded when it's needed.
  - **Rename** a video in the Studio. An HLS stream is renamed as a whole: every playlist and segment moves to the new folder.
  - `npx val validate --fix` fills in `mimeType`, `width`, `height` and `duration` for a hand-written `.mp4`, `.mov`, `.webm`, `.mkv` or HLS video, on disk or on Val Remote. A remote video is not downloaded: only its headers are read, usually in one to three small requests.
  - `.remote()` works for videos. `npx val validate --fix` moves a video to Val Remote, or back into the project, together with its poster, captions and every file of an HLS stream.

  A video value always has a `mimeType`: it is how a page knows whether it has an `.mp4` or an `.m3u8`.

  New: `s.videoset()`, a collection of videos, like `s.imageset()` for images.

  ```ts
  const videosVal = c.define(
    "/content/videos.val.ts",
    s.videoset({ dir: "/public/val/videos", stream: { type: "hls" } }),
    {},
  );
  const schema = s.object({ intro: s.video(videosVal) });
  ```

  - **Upload once, set it up once, use anywhere.** A set's entry holds what is true of the file (its type, size and length) and, as defaults, a description, poster, start and end, focal point and captions. A field that picks from the set (`s.video(videosVal)`) gets all of those, and can override any of them on its own. For example, the same clip can open one page at 0:02 and every other page where the set says.
  - **Media in the Studio.** A set is listed under Media and opens as a gallery of videos, with each video's poster as its thumbnail. Hovering a video previews it, and the selected video plays in a real player (HLS streams too) beside the poster, times, focal point and captions you edit for it. You can upload into the set (with `stream`, uploads become HLS streams, and each upload gets a poster), rename a video, and delete a video that nothing uses. Renaming a video updates every field that uses it. An HLS stream is one entry, and renaming or deleting it moves or removes all of its files.
  - **Picking.** A set-backed field picks from the set, or uploads into it. Each value the set provides is marked "From gallery · Override", and once overridden, "Overridden · Use gallery's".
  - `useVal` and `fetchVal` fill in what the set holds (`mimeType`, `width`, `height`, `duration`, and every default the field does not override), so `<ValVideo>` works the same either way.
  - `.remote()` works for sets. `npx val validate --fix` fills in missing metadata for an entry, adds untracked videos found in the set's directory, and moves a set's videos to Val Remote.

  Image and file galleries use the same new gallery layout: a grid or list of entries, with the selected one open in a panel beside it.

  - An `s.imageset()` entry can hold a default focal point, as well as its description. An `s.image(galleryVal)` field shows both, and can override either.
  - Fixed: outside draft mode, `useVal` and `fetchVal` now fill a gallery-backed image or file from its gallery (dimensions, mime type, description). Before, a published page got only the `path`.

### Patch Changes

- [#801](https://github.com/valbuild/val/pull/801) [`9cbe428`](https://github.com/valbuild/val/commit/9cbe42895d006d55c3d993dc27f0779808b85306) Thanks [@freekh](https://github.com/freekh)! - Emptying a field in the preview's "On this page" list no longer removes it from the list while you are editing it.

  The list shows what the page renders, and a field you empty often renders nothing: an empty rich text, an image set to none, or a link whose label was cleared. The row you were typing in used to vanish, taking your cursor with it, and clearing a link's label also removed its URL from the list. Now a field you have worked on stays where it was, marked "Not on page", until you reload the page with the canvas's reload button or go to another page. A field you delete from the content, such as a removed list item, still goes away at once.

- [#804](https://github.com/valbuild/val/pull/804) [`fb5f097`](https://github.com/valbuild/val/commit/fb5f09721ac07f4d90b8502fdbee3fb3884d9688) Thanks [@freekh](https://github.com/freekh)! - A remote image, file or video field no longer uploads a file as local when it is picked right after the Studio opens. The field stays disabled until the Studio has chosen a remote bucket, as remote galleries already did. Before that, a file picked in that moment was given a local path and uploaded as a local file, even though the field was remote.

- [#798](https://github.com/valbuild/val/pull/798) [`6473a2e`](https://github.com/valbuild/val/commit/6473a2efe874f1749b27ed6f8ac4e0d19805edb1) Thanks [@freekh](https://github.com/freekh)! - Pressing Save or Publish while your last edit is still on its way to the server no longer fails with "Cannot publish: your latest changes could not be saved". Before, the Studio gave that edit 5 seconds to arrive. A save that was only slow was then refused as if it had failed, even though the change reached the server a moment later and the status bar said "All changes saved".

  This happened most often in local development, when you saved twice in a row: saving rewrites your `.val.ts` files, the dev server recompiles, and the next save waits for that rebuild.

  The Studio now waits for a save that is still in progress. It stops waiting, and tells you, when the save keeps failing, or when the server has not answered at all after 60 seconds.

## 0.140.2

### Patch Changes

- [#792](https://github.com/valbuild/val/pull/792) [`df1e5f5`](https://github.com/valbuild/val/commit/df1e5f5f94391f25c71839cc476a51198b90db4d) Thanks [@freekh](https://github.com/freekh)! - The Publish button no longer turns green while a publish is still running, in any tab or on any device. Before, the changes being published still counted as unpublished until the publish went live. So from about 64% on the progress, Publish lit up over them again: in the tab that pressed it, in every other open Studio, and on another device.

  The button now reads "Publishing" for those changes until the publish is live, and you can press it again only for changes made since. If a publish fails, its changes become publishable again straight away.

  Val Build's content service now reports which changes a running publish holds, and the Studio reads that from `/stat` and the live connection. A content service that doesn't report it keeps the previous behaviour, except in the tab that pressed Publish.

## 0.140.0

### Minor Changes

- [#769](https://github.com/valbuild/val/pull/769) [`cb93874`](https://github.com/valbuild/val/commit/cb938748aec15fd0ac3814c1696a2dd78ad63c27) Thanks [@freekh](https://github.com/freekh)! - The project name in the Studio's top bar is now a project switcher, for projects connected to Val Build. It shows the project you are in, the projects you pinned and the five you opened most recently, and searches every project in your organisations. Choosing one opens its Studio.

  The top bar also gets a **Share** button (an icon on a phone). It shows who is in the project's organisation. Owners can create invite links for a role (each works once and expires after 7 days), see and revoke pending links, and change members' roles. Everyone else can see the members and which owners to ask.

  The assistant can be set up from the Studio too. Settings › Assistant shows the AI key this project runs on and whether it works. From there you can add a key, update it, remove it, or choose one that already exists: the organisation's, your own, or another project's. The assistant's empty state offers the same when no key is set up. Every key is checked with the provider before it is saved, and once a key is saved the assistant turns on without a reload.

  The panels are served by Val's content server (`content.val.build/wc/v1/project-switcher.js`, `members.js` and `ai-setup.js`), beside the API they read and write, so they can improve without a Val release. The Studio draws the project name and the Share button itself, and loads the switcher and Share panels only when the button is first hovered or clicked, so opening the Studio fetches nothing extra. If a panel cannot load, for example offline or under a strict Content Security Policy, the click opens the same page in Val Build instead, and the AI setup is a link to the project's AI keys there. If your app sets a CSP, allow `script-src https://content.val.build` to get them.

  They reach Val Build through a new route on your app's Val server, `/api/val/admin/proxy/*`, which adds the editor's existing Val Build session. That route forwards only to the Studio API on Val's content server (`/v1/studio/*` on `VAL_CONTENT_URL`, `https://content.val.build` by default), and only with the `x-val-studio` header that a cross-site request cannot send.

  In local development they appear once you have run `val login`, and use that login. Without one the Studio keeps the plain project name, as before; it does not load them just to say you are not logged in.

## 0.139.2

### Patch Changes

- [#789](https://github.com/valbuild/val/pull/789) [`4d9e12c`](https://github.com/valbuild/val/commit/4d9e12c5286f981c7a8a7820db1bf580e327d2ea) Thanks [@freekh](https://github.com/freekh)! - A change you publish no longer disappears from your open Studio while the site is building.

  Before, when a publish was made for you on the server (or from another of your tabs or browsers), an open Studio could go back to showing the value from before the publish, and offer to publish again, until the page was reloaded. It now keeps showing the published value until the new build is live, the same as a reload does.

- [#787](https://github.com/valbuild/val/pull/787) [`1c3eb3a`](https://github.com/valbuild/val/commit/1c3eb3af91f6dfeff94a95d80d5291a1acf1baf2) Thanks [@freekh](https://github.com/freekh)! - Staging or unstaging a change while the Studio is still saving an edit no longer gets undone by that save.

  Saving an edit also adds it — and whatever it was written on top of — to your staged changes, and the server applies a save and a stage/unstage in whatever order they arrive. Unstage something while an edit on top of it was still being saved, and the save could land second and quietly stage it again; or the edit could end up staged without the change beneath it, which a reload then showed. Now a stage or unstage made during a save is sent once the save has been answered, an unstage takes with it any just-saved edit that depends on what it removes, and what is staged after a reload is what you last chose.

## 0.139.1

### Patch Changes

- [#785](https://github.com/valbuild/val/pull/785) [`238057d`](https://github.com/valbuild/val/commit/238057d2f17a6bdd22d0bd4316dd8e3a8843a85d) Thanks [@freekh](https://github.com/freekh)! - Publishing has one indicator in the Studio's status bar, and it spins until every visitor sees the change.

  - **Publishing 42% → Reaching visitors 94% → Live**, with a progress bar. Live is not the end: each edge may serve the previous version for up to a minute after the site switches, so the indicator keeps spinning, and the bar keeps filling, until that has passed. When it stops, every visitor sees the change. The step ("Building", "Uploading 3 of 7") is on hover.
  - **It spins for anyone's publish**, not only yours: another editor's publish shows here too.
  - **One "Published" toast**, for the person who published, when every visitor sees the change, instead of at the moment the site switched.
  - **The Deployments list no longer opens by itself.** Click the indicator to see it.
  - **Safari:** the Studio no longer shows a second progress card while the builder tab works. The builder tab now reports its percentage, so the Studio's bar matches it, and the card only appears when the tab was blocked or failed.

- [#777](https://github.com/valbuild/val/pull/777) [`8f08418`](https://github.com/valbuild/val/commit/8f0841882d13c991d31dfbb03dd4873c9ab636b4) Thanks [@freekh](https://github.com/freekh)! - Changes you make in one browser or tab now show up in your other open Studios without a reload, and are included when you publish from them.

  Before, a Studio that was already open kept showing the old value for a change you had made somewhere else, and publishing from it left that change out, until the page was reloaded. A change you have unstaged in a Studio stays unstaged there.

- [#785](https://github.com/valbuild/val/pull/785) [`238057d`](https://github.com/valbuild/val/commit/238057d2f17a6bdd22d0bd4316dd8e3a8843a85d) Thanks [@freekh](https://github.com/freekh)! - The publishing percentage no longer falls back after the upload. A publish built in the Studio tab used to climb to about 60%, drop to 8% while the tab handed the build over, and then jump to 64%. It now goes straight from the upload to the site check.

- [#780](https://github.com/valbuild/val/pull/780) [`db13bed`](https://github.com/valbuild/val/commit/db13bed902f9f9147feb5be07ce47fe8b5b143f9) Thanks [@freekh](https://github.com/freekh)! - When a new version of your site with a changed schema is deployed while Val Studio is open, the Studio now asks you to reload before you keep editing, instead of carrying on with the old schema.

- [#781](https://github.com/valbuild/val/pull/781) [`5ea70ce`](https://github.com/valbuild/val/commit/5ea70cefde3c74961cfa76b4a5f4c333b850b60a) Thanks [@freekh](https://github.com/freekh)! - Every open Studio now shows the same changes, staged the same way, as a reload would.

  - Staging or unstaging a change in one browser or tab now shows up in your other open Studios right away, without a reload, and publishing from any of them ships the same set.
  - A change you stage before you have made any edit of your own is saved straight away, instead of being kept in the tab until your first edit and lost if you reloaded first.
  - If staging a change fails, the Studio now goes back to showing what is actually saved, instead of keeping the failed change on screen until a reload.

  This needs the Val Build content service released alongside this version.

## 0.139.0

### Minor Changes

- [#776](https://github.com/valbuild/val/pull/776) [`3eb5031`](https://github.com/valbuild/val/commit/3eb503167ae466ee586303c95efcc14665129481) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `.render({ as: "inline" })` now goes on the list, not on its items.

  You now write `s.array(item).render({ as: "inline" })` and `s.record(item).render({ as: "inline" })`. Each item is then edited in its own row instead of in a preview row you click into. The list decides. The item schema stays reusable, and a page builder made of tagged blocks needs nothing on each block:

  ```ts
  // before
  s.array(
    s.discriminatedUnion(
      "type",
      hero.render({ as: "inline" }),
      text.render({ as: "inline" }),
    ),
  );

  // after
  s.array(s.discriminatedUnion("type", hero, text)).render({ as: "inline" });
  ```

  What changed:

  - Only `s.array()`, `s.record()` and `s.keyOf()` have `.render(...)` now. On every other schema the method is gone, so the old placement shows up as a type error. Move the render out one level.
  - The render only affects the list's own items. A list nested inside one of those items keeps its default unless it has its own `.render`.
  - `s.router()`, `s.imageset()` and `s.fileset()` throw if you give them a render, because pages and media have their own editors.
  - `s.keyOf(...).render({ as: "inline" })` means the same as before: the selected entry's content is shown below the dropdown.

  **Watch for one case that still compiles:** an array or record that is itself the item of another list. `s.record(s.array(s.string()).render({ as: "inline" }))` used to show the record's arrays inline. Now it shows each array's strings inline. To keep the old layout, write `s.record(s.array(s.string())).render({ as: "inline" })`.

## 0.138.6

### Patch Changes

- [#774](https://github.com/valbuild/val/pull/774) [`9d28775`](https://github.com/valbuild/val/commit/9d287750631b239b70bc7545e3b9fa9011e81db7) Thanks [@freekh](https://github.com/freekh)! - Publishing from a phone is quicker to follow, and fails less.

  - The builder tab closes once it has built and uploaded your change. Checking that the site renders and putting it live no longer need the tab, so you don't have to keep it open.
  - After the builder tab closes you get one "Published" message, not three.
  - If a publish fails, the builder tab gives the same reason as the Studio's message, not a vaguer one.
  - If the builder tab is closed, or your phone pauses it in the background before it finishes, you're no longer stuck with Publish greyed out until you reload. After a short wait the Studio says the tab stopped answering, and pressing Publish again picks the publish up where it left off. Nothing is lost or published twice.
  - A publish no longer fails with "This deployment cannot prepare a publish job for this project" when the site happens to answer from a server that hasn't loaded your changes yet.

## 0.138.5

### Patch Changes

- [#772](https://github.com/valbuild/val/pull/772) [`c532afc`](https://github.com/valbuild/val/commit/c532afc1818ee0249ad227a7da029c3e8d06baa8) Thanks [@freekh](https://github.com/freekh)! - Publishing a Git-connected project no longer locks the Studio while it waits for CI, and works from a phone.

  - The Publish button stays available while a publish waits for the server or for CI. You can publish your next changes straight away, and they go out as a new publish. It is only held while this browser is building or uploading.
  - On an iPhone or iPad, the Studio now builds the site in a separate builder tab instead of waiting for CI. Safari, and every other iOS browser, can't run the build on the Studio's own page. Projects without a repository already worked this way.

## 0.138.4

### Patch Changes

- [#771](https://github.com/valbuild/val/pull/771) [`63bff05`](https://github.com/valbuild/val/commit/63bff0589b6df42efaa63ec606688d20a9670439) Thanks [@freekh](https://github.com/freekh)! - Changes that are already published no longer briefly vanish from the Studio, or show up twice, right after a publish in app mode.

  A build the Studio makes in the browser now records which publish it was made for, so Val knows exactly which changes the running site already has. Before this, Val worked that out from whichever build was live, and was wrong for a moment while a publish was going live. A reload in that moment could hide changes that were not on the site yet, or apply ones that were a second time. Projects set up before this release need no changes.

- [#770](https://github.com/valbuild/val/pull/770) [`0a885b1`](https://github.com/valbuild/val/commit/0a885b1f0304517b167b959958464066194732d0) Thanks [@freekh](https://github.com/freekh)! - Publishing a Git-connected app-mode project now puts your changes on the site in seconds, instead of waiting for CI.

  - The Studio builds the site in the browser, the same way it does for a managed project. Val pushes the commit to your repository as before. When nothing but content has changed since the build the site is serving, the browser's build goes live right away. If a developer has pushed code in between, the site waits for CI's build, so their code is never taken off the site.
  - If the browser cannot build, the publish still goes through and CI delivers it. This happens when the page is not cross-origin isolated, or when the build keeps failing. Your changes stay visible in the Studio until the site serves a build that has them.
  - Content that would break a page is caught before anything is pushed to your repository.

- [#753](https://github.com/valbuild/val/pull/753) [`8b1e47e`](https://github.com/valbuild/val/commit/8b1e47e50f9556d8469358af93ba32a084e2e131) Thanks [@freekh](https://github.com/freekh)! - URLs in rich text become links without the link dialog.

  - **Paste** a URL, or text with several in it, and each becomes a link. A chip under the paste says so, and **Keep as text** undoes just the linking (⌘Z still undoes the whole paste). Pasting one URL over selected text links the selection.
  - **Type** a URL and it becomes a link when you type the space or press Enter after it.
  - **Ctrl/⌘+K** links the URL the cursor is on. On a link or a selection, it opens the link editor.
  - A bar under the field lists URLs that are still plain text: **Link all**, or **Review** to choose which ones.

  A URL on the site itself becomes an internal link: pasting `https://blank.no/jobb` into blank.no's Studio gives `/jobb`. If there is no such page, it is not linked. It is highlighted as an error, both in the text and in the bar. Links that already point at the site's full address can be fixed the same way.

  In a field that can only link to the project's routes (`s.richtext({ a: true })` or `a: s.route()`), an external URL can only be linked once it is one of the project's external pages. If the project has an external pages router, the bar offers **Add & link**: it adds the URL there and links it. Without one, or for a URL the router's `schemes` or the field's `include` / `exclude` would refuse, the bar only says it can't be linked.

  The site is recognised by the address the Studio is open on. So on a local dev server, URLs copied from production are treated as external.

- [#767](https://github.com/valbuild/val/pull/767) [`4268beb`](https://github.com/valbuild/val/commit/4268beb4beec53cb52584f59f9bbd5ffdcc9095d) Thanks [@freekh](https://github.com/freekh)! - The compare dialog on the review page can now be linked to. `/val/review?compare` opens it, and `/val/review?compare=<source path>` opens it on that change and highlights the row. Closing the dialog removes the parameter from the URL. A link to a change that isn't staged opens the review page without the dialog, so the change shows under Unstaged.

  "View in Compare" in a media gallery's file properties now uses this: it's a real link that opens the dialog on that file's change, instead of going to the old compare view. It also appears for files whose only change is the description (alt text). Before, an edited description didn't count as a change, so neither the link nor the file's authors were shown.

- [#768](https://github.com/valbuild/val/pull/768) [`e79451f`](https://github.com/valbuild/val/commit/e79451faab37f46e2039d681a19eea06d537dc44) Thanks [@freekh](https://github.com/freekh)! - The Studio no longer blinks while you type.

  - The Publish button kept switching between "Fix 1" and "Publish" on every pause in typing whenever the module being edited had a validation error, and the error message under an invalid field disappeared and came back each time. Errors now stay on screen while the module is re-checked, and are replaced when the new result arrives.
  - The status bar stays on "Saving…" while you type, then settles on "All changes saved", instead of switching between the two after every pause.
  - The save indicator keeps the same width in every state, so the items beside it in the status bar no longer shift.

## 0.138.3

### Patch Changes

- [#759](https://github.com/valbuild/val/pull/759) [`a6cefc8`](https://github.com/valbuild/val/commit/a6cefc870436c9f981d6b831c318416eb6f506e6) Thanks [@freekh](https://github.com/freekh)! - The AI assistant now shows how long a reply is taking and how many tokens it has written, under each reply.

  - **While the assistant works**, a line under the reply says what it is doing — `Thinking…`, `Writing…`, or `Working…` while it runs a tool — with a timer and a count of output tokens that climbs as it goes: `Working… 1m 05s · ↓ 2.1k tokens`. The count also moves while a model thinks or writes a large edit before saying anything, where the service reports it. This line replaces the three dots.
  - **When the assistant asks you a question**, the timer pauses and the line reads `Waiting for your answer`, so the time shown is the assistant's, not yours.
  - **When the reply is done**, the line settles to the total: `1m 34s · 3.4k output tokens`. A stopped reply says `Stopped after 18s`, a failed one `Failed after 31s`. A count marked `~` is an estimate made in the browser, shown when the service did not report an exact one.
  - Only **output** tokens are counted: what the model wrote, including its thinking and tool calls. The context sent back to the model on every tool call is left out.
  - **Long replies are no longer cut off at two minutes.** The assistant gave up on any reply still running after two minutes, showing "Response timed out" and dropping the answer when it arrived. It now gives up only after two minutes with no activity at all, so a reply that keeps writing, calling tools or reporting progress runs as long as it needs.
  - Conversations reopened from history show no timer or count. Those are only kept for replies you watched arrive.

- [#764](https://github.com/valbuild/val/pull/764) [`9d062c2`](https://github.com/valbuild/val/commit/9d062c23597d47d80b66a94091442c5409e7e415) Thanks [@freekh](https://github.com/freekh)! - Pressing Save (or Publish) right after typing now saves what you typed. With changes already pending, pressing the button the moment you finished typing did nothing and showed nothing: the press is what writes your last edit, and the button switched itself off while that write was on its way, so the click was dropped. The button now stays pressable, and the save waits for the last edit before it runs. The button also no longer remounts whenever it switches between enabled and disabled.

## 0.138.2

### Patch Changes

- [#763](https://github.com/valbuild/val/pull/763) [`2beb226`](https://github.com/valbuild/val/commit/2beb226446c76eb71026f43e04c13943da4a1e31) Thanks [@freekh](https://github.com/freekh)! - When a publish fails because the Studio could not build the site, the editor is now told why. The tab that built it sends its reason with the failed step, so the message reads, for example, "build failed 3 times: Tailwind's '@plugin' is not supported here…" instead of just "build failed 3 times". This needs the content service that accepts the reason; an older one ignores it and shows the message as before.

- [#760](https://github.com/valbuild/val/pull/760) [`cf3bbc8`](https://github.com/valbuild/val/commit/cf3bbc8fc89ff349aac5ab101d0b4f28164583e6) Thanks [@freekh](https://github.com/freekh)! - Files and images can now be renamed in the Studio, for local files and remote ones.

  - **Rename a file in a gallery** from its properties: click the pencil next to the file name. Every field that uses the file is updated to the new name in the same step, including images inside rich text, and the dialog says how many places will change before you save.
  - **Rename the file of an image or file field** with the new **Rename** button. A field that picks its file from a gallery sends you to the gallery instead, because other fields may use the same file.
  - **You choose the name, Val keeps the rest.** The short hash at the end of the name (`_a1b2c`) and the file extension stay as they are, so two different files can never end up with the same name. The name is cleaned up the same way an upload's is: lower case, and characters that do not belong in a URL are dropped.
  - **Renaming a local file moves it.** The file is saved under the new name and the old file is deleted when you publish, so nothing is left behind to clean up. If another field uses the same file without going through a gallery, pick the file again in that field.
  - **Renaming a remote file is instant.** Remote files are stored by their content, so a published remote file only gets a new address and nothing is uploaded again.
  - **Gallery images used in rich text now count as references.** A gallery file used only inside rich text could be deleted, which left the text pointing at nothing. It is now listed under the file's references and blocks the delete like any other use.

## 0.138.1

### Patch Changes

- [#755](https://github.com/valbuild/val/pull/755) [`1d1bb1e`](https://github.com/valbuild/val/commit/1d1bb1e5937a4194f79e1df040cb800e6bbcb865) Thanks [@freekh](https://github.com/freekh)! - The focal point of an image is now saved where you click, images are shown centred on it, and the image field has a new look.

  - **The saved focal point was wrong for images narrower than the field.** A portrait photo was letterboxed inside the picker, so a click was measured against the empty space around the picture as well as the picture itself, and then shifted 6px up and to the left. Clicking a subject at 70% across could save 55%. Clicks now land exactly where the marker is drawn. You can also drag the point, and a drag saves once when you let go. From the keyboard, tab to the point and move it with the arrow keys (hold Shift for bigger steps). Focal points saved before this fix are not changed; re-pick any that look off.
  - **The image preview dialog is centred on the image.** It used to fill most of the screen, with a portrait image pinned to its left edge and the focal-point marker drawn in the empty space beside it. The dialog is now the size of the image, the marker is on the picture, and a footer shows the file name, dimensions and focal point.
  - **Thumbnails are cropped around the focal point.** They used to shrink the whole image into the tile, which showed a portrait image as its top strip and a landscape one as a thin band. Thumbnails in image fields, galleries and the media picker now fill the tile and keep the focal point, or the centre when none is set, in frame. Images smaller than the tile are still shown at their own size rather than enlarged.
  - **The image field shows the image as a page would.** A 16:9 preview cropped around the focal point replaces the small thumbnail, with the file name, dimensions, type and focal point under it. Click it to see the image large. Replace and Remove appear over the image on hover, and stay visible on touch screens and while a keyboard is focused on the card.
  - **Drop an image onto an image field** to upload it. An empty field is a drop zone, and dropping onto a filled one replaces the image. A file the field does not accept is refused with a message saying which types it takes, checked after any conversion the field is set to do.
  - **Upload progress** is a bar along the bottom edge of the field instead of a spinner over the picture.
  - **Transparent images show a checkerboard** behind them (PNG, WebP, GIF, AVIF and SVG), in the field, the focal point picker and the large preview, so a logo on a transparent background is visible in dark mode too.
  - **Where there are many images or little room** — a list whose items are edited inline, the canvas side panel and the in-page editor — the field is a smaller card, with the file name and buttons beside the picture instead of a full-width card per item.
  - **Images in list rows are square thumbnails cropped at the focal point**, the same as in record rows. They used to be the whole image shrunk to fit, so every row was a different shape. A just-uploaded image in a row now shows straight away instead of appearing broken until saved.

## 0.138.0

### Minor Changes

- [#754](https://github.com/valbuild/val/pull/754) [`6216172`](https://github.com/valbuild/val/commit/62161729aa40f737590b0a8093c0394385fffd8d) Thanks [@freekh](https://github.com/freekh)! - Connected projects hosted on the Val platform publish as a queued job too.

  For a project with a GitHub repository whose site runs on the Val platform, pressing **Publish** is now a request, just as it is for a managed project. The Studio sends the job's changes; the content service pushes them as one commit on top of whatever is on the branch at that moment, so a developer's code push in between is kept. CI then builds it. A developer's change to the site's content files that this deployment has not seen stops the publish before anything is pushed, and says so.

  - A build that CI reports as failed shows "Published, not on the site yet", with **View run**. The next publish builds again.
  - New CLI command, `val ci-report --status failed|succeeded`, for a workflow's last step. It reads the commit, the branch and the run's address from GitHub Actions, uses the same `VAL_PROJECT_TOKEN` as `val publish`, and never fails the job.

  Connected projects on a host of their own (for example Vercel) publish exactly as before.

- [#754](https://github.com/valbuild/val/pull/754) [`40e933d`](https://github.com/valbuild/val/commit/40e933da7fe01cfe1c3f4a43c156f0b2f8a11f62) Thanks [@freekh](https://github.com/freekh)! - Publishing a managed project is now a queued job, and a publish is either live or it did not happen.

  Pressing **Publish** in a managed project no longer commits first and builds after. It asks the content service for a publish job and returns at once; the Studio tab that pressed builds the job and uploads it, and the content service checks the build renders and makes it live — recording the commit only then. So there is no longer a "Saved, not yet live" state to get stuck in, and no **Finish publishing** button to get out of it.

  - A press made while another publish is going out is queued behind it, and built when its turn comes by whichever open Studio tab is free.
  - A tab that closes after uploading costs nothing: the rest of the publish is the content service's.
  - A publish that fails before it goes live says so, with **Try again** and **Discard changes**. Your changes are kept either way.
  - Publishing from the site (a page that cannot build) still opens a Studio window to build it; the window now runs the publish job for the page.

  Connected projects (with a repository) that are hosted on the Val platform publish as a queued job too — see the note on connected projects. Those hosted elsewhere, for example on Vercel, publish exactly as before.

  For the Val server: the publish proxy now forwards the publish-job routes, `/api/val/publish-job-prepare` renders a job's sources and hands content its archive, and `/api/val/built-source` is removed.

- [#751](https://github.com/valbuild/val/pull/751) [`5876fe0`](https://github.com/valbuild/val/commit/5876fe075fdee1f76f1cdaa2488ac52c58c894a8) Thanks [@freekh](https://github.com/freekh)! - Publishing no longer asks for a commit message by default.

  - **Publish publishes.** In HTTP mode, pressing Publish goes straight to publishing, just as Save already did in local development. Where an AI model is available it writes the commit message (the button reads "Preparing" meanwhile, for up to 15 seconds). Otherwise the message is built from what changed, and names the exact path when a single field changed, e.g. `Update hero.title in /content/home.val.ts`. When several things changed, the message body lists the changed modules and their fields: up to six modules and five fields each, then how many more.
  - **`studio.commitMessage: "required"`** in `s.settings()` brings the box back, redesigned. Editors can turn it on from the Studio too: Settings → Studio → "Ask for a commit message". It opens empty rather than pre-filled, so a message cannot be published unread. The AI fills it in when it can, and Publish stays disabled until there is a message. Nothing publishes on its own: the countdown that published while the AI was still writing is gone.
  - **The overlay menu stays open** while the commit message popover is open, or a publish is under way. Before, moving onto the popover collapsed the menu and the popover moved with it.

### Patch Changes

- [#752](https://github.com/valbuild/val/pull/752) [`57af895`](https://github.com/valbuild/val/commit/57af8959cc46519a405b1ed7441623f8bf2e6d27) Thanks [@freekh](https://github.com/freekh)! - `s.date()` now reports a value that is not a real `YYYY-MM-DD` day as a validation error. It used to check only `from` / `to`, and compared those as plain strings, so a typo like `"19f81-12-30"` passed a `.from("1900-01-01").to("2024-01-01")` range without a word. Impossible days such as `"2023-02-29"` are rejected too, and a `from` / `to` bound that is not a valid date is reported as a schema error.

  The Studio's date field no longer shows a year below 100 (`"0050-01-01"`) as empty: it was read as 1950 and discarded.

- [#744](https://github.com/valbuild/val/pull/744) [`c523506`](https://github.com/valbuild/val/commit/c523506c8b5e148864f401c005b913330e436499) Thanks [@freekh](https://github.com/freekh)! - A deploy that has reported itself as queued or building for more than an hour is now shown as **Status unknown** instead of building.

  The build state comes from the hosting provider. When those updates stop arriving, a publish used to show a spinner indefinitely. The status bar, the deploy list, Recent activity and the compare view now all say "Status unknown" once the hour has passed, and switch over at that moment without needing a reload. A publish the site is already serving still shows as live. In a project the Studio deploys itself, a commit is recorded only once its build is live, so a row the site does not serve was superseded and reads "Published".

- [#744](https://github.com/valbuild/val/pull/744) [`c523506`](https://github.com/valbuild/val/commit/c523506c8b5e148864f401c005b913330e436499) Thanks [@freekh](https://github.com/freekh)! - The first edit after a publish no longer says "1 change was added to your changes".

  A published patch stays in the list of changes until the deploy lands. The Studio took it for an earlier edit that yours depended on, sent it along with your save, and showed the toast. Published patches are now treated as already shipped, which is how the publish check already treats them.

## 0.137.0

### Minor Changes

- [#676](https://github.com/valbuild/val/pull/676) [`daecf41`](https://github.com/valbuild/val/commit/daecf416f51990569a47a6a9ee9174b1a57f98c2) Thanks [@freekh](https://github.com/freekh)! - External pages have their own place in Val Studio.

  They used to be a second list under the site map in the Pages panel: two dozen
  flat rows that pushed the site map out of view and answered none of the
  questions anyone opens them with. There is now a button at the bottom of the
  Pages panel — with a count, and a second count for how many want looking at —
  and behind it a dialog built around what external pages actually are: a list of
  URLs.

  - **Grouped by domain**, so a project's `status.`, `portal.` and `shop.` links
    read as one cluster rather than three strangers. Flat is a toggle away. A
    `mailto:` groups under the domain it writes to, beside that organisation's
    web pages; a `tel:` gets a heading of its own.
  - **Where each URL is used.** Every row says how many places link to it, and
    opening one lists them and takes you there. A link nothing points at is the
    one you can delete; a link twenty things point at is the one you cannot
    rename casually — and until now neither was visible.
  - **What is behind it**, without leaving the list: the entry's own fields in a
    detail pane beside the URLs.
  - **Add and remove.** A URL can be added from the dialog — which then opens and
    scrolls to what it added, rather than dropping it somewhere in a list sorted
    by a grouping you were not thinking about — and removed from it, but only
    once nothing links to it, which is a thing you could not previously find out
    without reading the project.
  - **Validation errors per entry.** A `.validate(...)` your project wrote on the
    external router's item schema now shows on the row it is about, and says what
    it found in the detail pane. Every external page lives in one module, so a
    module-level count said the same thing on every row and was left off
    entirely.
  - **Checks.** Press Check on a selection, or on everything, and Val reads the
    URLs for the mistakes that get made while typing and then never looked at
    again: a key the router will refuse, a password pasted into a URL, the same
    page listed twice, an `http://` link whose `https://` twin is already in the
    list, a localhost address someone added from their laptop, tracking
    parameters.
  - **Link checking.** The same button also opens each URL through your own
    server and reports what answered: 404 and 410 as errors, a redirect that
    still works as a warning naming where it went, and 401/403/429 as "may be
    fine for a visitor, cannot be checked from here" rather than as broken. URLs
    go up ten at a time and failures are retried, so checking a few hundred links
    is polite to the sites on the other end. A `mailto:` or `tel:` is reported as
    having nothing to open, never as unreachable.

    The report is the findings, not a transcript: the clean rows are a number,
    and each flagged one is one line, worst first. Twenty clean URLs are "All 20
    look fine."

    The endpoint this adds makes outbound requests to addresses your content
    supplies, so it refuses to connect to anything that is not a public internet
    address - loopback, private ranges, and the cloud metadata service that hands
    out credentials - checked on the resolved address, at every redirect hop.

- [#746](https://github.com/valbuild/val/pull/746) [`e2bfc0e`](https://github.com/valbuild/val/commit/e2bfc0e40383fe25d3ec0473d1032f6264a8939f) Thanks [@freekh](https://github.com/freekh)! - A site hosted on Val (a managed project, with no repository of its own) can now be updated from the Studio. **Settings → Updates** says whether a newer version of the software the site runs on is available, lists the packages that move and their versions, and offers **Update site**.

  Updating rebuilds the site in the browser on the new versions and publishes it through the ordinary publish, so it is checked before it goes live: if the updated site does not render, nothing changes and the site keeps running the old versions. Unpublished changes are kept and are **not** published by an update. After it goes live, reload the Studio to use the new one.

  In Safari, which cannot build the site in the Studio's own page, Update site opens a tab that builds and publishes it, the same way a publish does there, and the Studio follows its progress.

  A Studio that was opened before the site was updated no longer publishes: pressing Publish asks you to reload first, and nothing is saved until you do. Your unpublished changes are kept. Without this, a Studio left open from before an update would have built the site with the previous version of itself.

  The versions come from the template the project was made from, as the platform last built it. A project whose code lives in a repository is not offered this; its dependencies are updated there.

  For hosts: `@valbuild/server` forwards `GET` and `POST /api/val/publish-api/update-target` to the content service, beside `/build-target` and `/project-source`.

### Patch Changes

- [#738](https://github.com/valbuild/val/pull/738) [`8f60073`](https://github.com/valbuild/val/commit/8f60073e5490971a615cebbe8ea1243c67e43530) Thanks [@freekh](https://github.com/freekh)! - When a publish has to be handed to the builder (a publish from the page overlay, or from the Studio in desktop Safari), the builder now opens as a small window over the page instead of a full browser tab. It is sized to the progress card and still closes itself once the change is live. "View the site" and "Open the Studio" open a normal tab and close the builder window. On an iPad the builder is still a tab, because iPadOS always opens one.

- [#717](https://github.com/valbuild/val/pull/717) [`af7a4ba`](https://github.com/valbuild/val/commit/af7a4baa63da5d8a226166377a354cf2fc0c1d77) Thanks [@freekh](https://github.com/freekh)! - **See what has changed on a page.** The fields view of the preview ("On page")
  now marks every field with an unpublished change, and a **Changed** chip beside
  the title filters the list down to just those, so you can scan a page's edits
  before you publish. The chip shows how many fields have changed and fits on the
  title row, so it takes no extra room on a phone. A field counts as changed when
  its value differs from the published one, which is the same comparison the
  review screen makes: an edit typed back to the original is not listed, and
  neither is a field in a module nobody has touched.

- [#722](https://github.com/valbuild/val/pull/722) [`9b09bf3`](https://github.com/valbuild/val/commit/9b09bf38c9d5912f41fec1c18aa87455fd32f616) Thanks [@freekh](https://github.com/freekh)! - A review page for what is about to be published, and a compare dialog beside it

  Review used to open a diff. A diff answers "what changed"; the decision in
  front of an editor about to publish is "what is going out", which is made over
  the whole list at once — so Review now opens `/val/review`, a page of exactly
  that, with the diff one click away.

  - **Staged and unstaged, everywhere.** Two sections, with one vocabulary
    behind them: a change is staged or it is unstaged, and nothing is "held
    back" any more. What each means is in a tooltip on the heading rather than a
    paragraph under it.
  - **Selection, filters and authors.** Rows are multi-select with presets, the
    list can be narrowed to one author, and an author is shown with the same
    avatar the rest of the Studio uses.
  - **Revert without leaving the page**, over the current selection or over
    everything.
  - **Compare works in `fs` mode.** The dialog compares the staged changes
    against what is on disk — there is no published history to compare against
    there, so it does not offer one, and it says "save" where a deployed project
    says "publish".
  - **History is a route** (`/val/history`) rather than a panel, so a commit — or
    the list you pick one from — can be linked to. It stays hidden in `fs` mode,
    where restore is not supported.

  Nothing in any of these screens shows a module file path. A page is named by
  its URL and located by it; a data module is named by its own name and located
  by its folders, spelled the way the left nav spells them.

- [#745](https://github.com/valbuild/val/pull/745) [`8e49bf4`](https://github.com/valbuild/val/commit/8e49bf41ad6a8ad3b01e502fb7ce0369baa316db) Thanks [@freekh](https://github.com/freekh)! - On a phone, the Studio's bottom bar now floats above the bottom edge, with its full border and rounded corners, instead of running into the screen's rounded corners, which cut off its ends and its buttons' bottom borders.

  In the canvas's On page view, the field you are typing in is outlined once. Before, the input's focus ring was drawn inside a second accent border on the field's card.

- [#729](https://github.com/valbuild/val/pull/729) [`370d0df`](https://github.com/valbuild/val/commit/370d0df7ea45aeeafb4520318018d7c4e1c040d6) Thanks [@freekh](https://github.com/freekh)! - Publish is no longer disabled after the server refuses a change. Previously a refused change turned the button into a disabled "Fix errors" that only discarding the change could clear, even when publishing again would have worked (for example once the deployment had caught up with the previous publish). The server still refuses the whole commit when a change does not apply, so retrying cannot publish anything wrong. The refusal is still shown, and it is now cleared once a retry publishes the change. Validation errors still block publishing.

- [#676](https://github.com/valbuild/val/pull/676) [`14877a8`](https://github.com/valbuild/val/commit/14877a85c5add4daa16836470b8739180a9fe8c6) Thanks [@freekh](https://github.com/freekh)! - Finding out where a route is linked from is no longer slow on a large project.

  The scan walked the full source tree of every module in the project looking for
  `s.route()` fields, including the modules whose schema has no route field in it
  anywhere — which on a real project is most of them. It now asks the schema
  first, and only walks the source of a module that could actually hold a
  reference.

  Measured on a synthetic project of 41 modules and 4.5 MB of source: 18.2 ms per
  scan before, 0.10 ms after. The scan runs once per route key, so anything asking
  about several routes at once saves that much again per route.

- [#748](https://github.com/valbuild/val/pull/748) [`beda04b`](https://github.com/valbuild/val/commit/beda04bd326cbab18ed103e8d43917b16f43bd8c) Thanks [@freekh](https://github.com/freekh)! - A save is no longer refused once because an older answer from the server arrived after a newer one. The content service now reports a version of its list of changes, which goes up with every save, discard and publish. The Studio ignores any answer older than one it already has, including the answer to its own last save, discard or publish, so a discarded change can no longer briefly come back, and a published one can no longer briefly show as unpublished.

## 0.136.10

### Patch Changes

- [#743](https://github.com/valbuild/val/pull/743) [`fef29b0`](https://github.com/valbuild/val/commit/fef29b0d9e826e4e7e63a3ae61553137a3f9d280) Thanks [@freekh](https://github.com/freekh)! - Saving no longer gets stuck on "Changes cannot be saved: something else keeps changing them first" when another editor has an unpublished change and later work has been published.

  A new change is now written on top of the latest change the content service has registered, which it reports alongside the list of pending changes, instead of the last change this deployment was shown. Since changes can be published independently, those two can differ for good: an unpublished change can sit before published ones that the running deployment already contains. The Studio and the MCP tools both name the reported head, and fall back to the old behaviour against a content service that does not report one.

## 0.136.9

### Patch Changes

- [#730](https://github.com/valbuild/val/pull/730) [`c2bd7e7`](https://github.com/valbuild/val/commit/c2bd7e7e537f00a269a54b72274fe5efb81c0ae9) Thanks [@freekh](https://github.com/freekh)! - Changing a field back to its old value after publishing no longer disables Publish. Between a publish and the deploy that follows it, the Studio compared edits against the deployed content rather than what had just been published, so changing "Old Value" to "New Value", publishing, and then changing it back to "Old Value" was treated as "no changes" even though publishing would change the field.

## 0.136.8

### Patch Changes

- [#737](https://github.com/valbuild/val/pull/737) [`35577be`](https://github.com/valbuild/val/commit/35577be50981fec35fc27ee9435a092a26909395) Thanks [@freekh](https://github.com/freekh)! - After a publish, the Studio no longer loses edits or applies a list reorder twice while the new build is rolling out.

  The Studio shows the content built into the page it loaded, with the unpublished changes on top. Which changes those are comes from the server, and the server lists them relative to its own build. For a while after a publish the two can be different builds: a tab opened before the publish keeps its page, and a managed project's new build reaches each location up to a minute apart. The Studio then applied one build's list of changes to another build's content. Published edits went missing, or were applied a second time, which is invisible for a text replacement but reorders a list again, or removes the wrong item.

  The server already says which build answered (`sourcesSha`), and the Studio now computes the same fingerprint for the content it holds. When the two differ, it fetches the answering build's content and puts it in place together with that build's list of changes, in one step, so nothing on screen shows a half-updated state. Going back to its own build needs no fetch. When they match, which is almost always, nothing extra is requested.

## 0.136.7

### Patch Changes

- [#735](https://github.com/valbuild/val/pull/735) [`5f7a4a5`](https://github.com/valbuild/val/commit/5f7a4a5f86dfe4581fbfb402059bba70e029afdc) Thanks [@freekh](https://github.com/freekh)! - Publishing no longer gets stuck at "Building", and a publish from Safari or an iPhone keeps the edit it was made for.

  - **The site builder runs in a Web Worker.** It ran on the page, and rolldown's threaded WebAssembly sometimes has to wait for one of its own threads, which a page is not allowed to do. The build then stopped with no error and "Building" spun forever. How often depended on timing, and it happened in every browser, most visibly on iPhones. In a worker the same builds finish every time. If a build ever does stop answering, the publish now fails after five minutes with a message, instead of spinning.
  - **The builder tab builds from the files the save wrote,** as a publish built in the Studio does. It used to rely on reading the project's current source back from the site, so a publish from Safari could go live without the edit it was made for.

## 0.136.6

### Patch Changes

- [#733](https://github.com/valbuild/val/pull/733) [`562713a`](https://github.com/valbuild/val/commit/562713a2e972e603abb43259f40ccfbf06990fe5) Thanks [@freekh](https://github.com/freekh)! - Publishing works in Safari and on iPhone, and a failed publish says what happened in plain words.

  - **Safari and iOS can publish.** WebKit does not support the header that lets the Studio build in place (`Cross-Origin-Embedder-Policy: credentialless`), so a Studio in Safari, or in any browser on an iPhone, could not build at all. Its Publish, and Finish publishing, now hand the build to a small builder tab. The Val platform isolates that tab in every browser, and it closes itself once the change is live. Chrome, Edge and Firefox still build in place and open no tab.
  - **A failed publish leads with a sentence,** such as "This browser cannot build the site, so it could not be published from here", with the technical message under **Details**. This applies to the Studio's error, the builder tab and the overlay's card.

## 0.136.5

### Patch Changes

- [#731](https://github.com/valbuild/val/pull/731) [`28a71c3`](https://github.com/valbuild/val/commit/28a71c3beb40d15d628b99959c5161cee09d1871) Thanks [@freekh](https://github.com/freekh)! - The Studio's publish shows how far it has got and what it cost, and a new image no longer disappears while it is being published.

  - **An uploaded image stays visible through its publish.** Pressing Publish used to switch a new image to its published URL at once, before any build had it, so it showed as broken (and stayed broken across a reload) until the build went live. It is now served from the saved change until a deployment serves it, the same way the text of the edit is.
  - **Publishing N%** replaces the separate progress line in the status bar while a publish runs, and goes away when it is done.
  - **"Live"** once a publish is out (was "Deployed"), and a publish that went live from this browser is shown as live straight away instead of reading "Saved, not yet live" until the next status check.
  - **The deployments list** shows the step and percentage of a running publish, and how long each step took once it is live.

## 0.136.4

### Patch Changes

- [#727](https://github.com/valbuild/val/pull/727) [`d19b1f6`](https://github.com/valbuild/val/commit/d19b1f67360b057e63536ac020f7109bd2496389) Thanks [@freekh](https://github.com/freekh)! - Publishing now says how far it has got, and works from the overlay.

  - **Progress.** A publish built in the Studio shows the step it is on and how long it has run, in the status bar: loading the builder, building, uploading _n of m_, checking the site renders, going live. After it goes live the Studio waits until the site actually serves the new build where you are, and only then says "Live after 42s". A Cloudflare location can serve the previous build for up to a minute. Each publish also logs its steps and their durations to the browser console.
  - **Publishing from the overlay.** A page of the site cannot build: the bundler needs a cross-origin isolated document, and only the Studio is one. So the overlay's Publish, after you write the message, opens a Studio tab that builds and publishes the commit. A card on the page follows it to "Live after 42s". Before, a publish from the overlay was committed and then stayed at "deploying". If the browser blocks the tab, the card offers it as a button; nothing is lost.
  - The overlay's Publish button is round, the size of the buttons beside it.

## 0.136.3

### Patch Changes

- [#719](https://github.com/valbuild/val/pull/719) [`38d24f7`](https://github.com/valbuild/val/commit/38d24f723639ee109d1007854507c4571bc82575) Thanks [@freekh](https://github.com/freekh)! - A literal field in an object, such as `type: s.literal("bento-box")`, now shows its value in the Studio as a read-only text field. Before, it showed the error "Literal fields are not editable".

- [#726](https://github.com/valbuild/val/pull/726) [`3b19534`](https://github.com/valbuild/val/commit/3b19534bb7aa16452a104906d9594083c3bc3e89) Thanks [@freekh](https://github.com/freekh)! - A Studio publish of a project with no repository now ships every edit that was saved, and keeps the site styled.

  - A host that embeds the project's source can hand it to Val as `projectSource` (`initValServer(..., { http: { projectSource } })`). A publish then patches that text, not text fetched from the content service at a commit, which a project with no repository does not have. The build platform's wiring passes the build's own source, so `.val.ts` can be rendered for a project made on `/new`. Before, its first save produced no files, and the build that followed carried none of the save's edits.
  - New route `GET /api/val/built-source`: the `.val.ts` text of every module changed since the running build, with every commit since it applied. The Studio builds from it, so an edit whose own publish failed, and a Finish publishing, are no longer left out of the next build.
  - A Studio build that compiles no stylesheet (a browser cannot run Tailwind `@plugin`s) keeps the live site's. A Studio save never changes a stylesheet or a component, so the live CSS is still the right one.

- [#725](https://github.com/valbuild/val/pull/725) [`fa28164`](https://github.com/valbuild/val/commit/fa28164dfd1e05ff53eccf375334741d857fd2ef) Thanks [@freekh](https://github.com/freekh)! - When content refuses a Studio publish, the error now lists content's reasons, one line per problem (for example `COMMIT_INVALID: …`), instead of only "This publish cannot be declared".

## 0.136.2

### Patch Changes

- [#720](https://github.com/valbuild/val/pull/720) [`f76cd56`](https://github.com/valbuild/val/commit/f76cd56b9f1c1bcc0a608a7a4de24b1e776adccb) Thanks [@freekh](https://github.com/freekh)! - A managed project published from the Studio keeps its images, and a project created from a template can publish from the Studio at all.

  - A publish from the Studio carries over every file under `public/` that the site already serves, so the favicon and images no longer disappear after the first Studio publish. When content published the live build, it already holds those files and nothing is uploaded again. When it didn't (a project cloned from a template), the Studio reads them from the site it runs on and builds with them.
  - An image uploaded in the Studio is now part of the build that publishes it. For a managed project, `/save` returns the files the commit wrote (`binaryFiles`), the same way it already returns the `.val.ts` text.
  - `/save` also returns the project's branch for a managed project, and the Studio's build uses it. A project cloned from a template was wired at no commit and no branch, so its first Studio publish went out branchless and the platform refused it.
  - When neither content nor the platform can say which public files the live site serves, the Studio refuses to publish and says so, rather than publishing a site without them.

## 0.136.1

### Patch Changes

- [#716](https://github.com/valbuild/val/pull/716) [`cf89e74`](https://github.com/valbuild/val/commit/cf89e7429a79c4304ecbedd4f8b571a0de0f145f) Thanks [@freekh](https://github.com/freekh)! - A publish from a managed project now builds and ships the site, instead of stopping at the commit.

  There is no repository and no host watching one, so nothing outside the browser would have turned that commit into a running site. The publish button stays busy until the build is live, and a build that fails says the changes are saved and the site has not been rebuilt — which is the truth, and the state `Finish publishing` exists to resolve.

  A project whose pages are files under `src/routes` needs a route tree generator, which is TanStack's over babel and is not something this package can carry. A deployment supplies one on `globalThis.__VAL_ROUTE_TREE_GENERATOR__`; without it such a project is refused by name.

- [#716](https://github.com/valbuild/val/pull/716) [`c219574`](https://github.com/valbuild/val/commit/c21957498f3c7f4f47cef197c5dc0d591aa744ca) Thanks [@freekh](https://github.com/freekh)! - `Finish publishing` — a way out of `Saved, not yet live`, on the row that names the commit that is stuck.

  A managed project has nobody else to build it, so a commit whose build never ran stays that way forever: a browser closed mid-publish, a failed build, a builder that could not load. The action is the same pipeline as a publish with the gate and the commit skipped.

  It is offered per row rather than as one button, because a project can be stuck at more than one commit and a single button could only ever mean one of them.

- [#716](https://github.com/valbuild/val/pull/716) [`e673b43`](https://github.com/valbuild/val/commit/e673b43feaf48b7f30881d6786c858a0cb6a44a2) Thanks [@freekh](https://github.com/freekh)! - The Studio can run a whole publish: read what to build and what to build it from, build it, and hand the result to the content service.

  The two reads go through the same proxy and the same credential as the publish conversation, and both are validated rather than cast — an error page from a gateway in between would otherwise fail several layers down inside the bundler with a message about a module specifier.

  Generating a route tree for a file-based project is a capability the deployment supplies, like `routeSplitter` and `loadCssModule` already are. Without one, such a project is refused by name rather than failing with `UNRESOLVED_ENTRY`.

- [#716](https://github.com/valbuild/val/pull/716) [`d2f385a`](https://github.com/valbuild/val/commit/d2f385a04978992a5036379235e447ba7775faef) Thanks [@freekh](https://github.com/freekh)! - The Studio works again when served from the published package, and a managed project's publish now puts the saved edit on the site.

  - **The Studio did not start in 0.136.0.** Its main bundle imports sibling chunks by relative path, and the Studio is served at `/api/val/static/<version>/app`, so those imports resolved to paths the handler did not know and came back as the HTML fallback — which a browser refuses as a module script. Preview was gone with it. The handler now serves those chunks, and the package build follows every import the bundle makes before it lets a release through.
  - **The in-browser builder could not load.** The Studio's bundle carried rolldown's Node WASI binding, which throws `process is not defined` in a tab. It now uses the browser binding, and the build refuses a bundle that contains the Node one.
  - **A managed publish builds what was just saved.** `/save` returns the source files the commit wrote, the Studio builds with them laid over the project's stored source, and publishes that source back with the build — so the next edit starts from this one rather than undoing it. The save's commit is also passed through to the build, which previously ran as though no commit had been made.
  - **The bundler's WebAssembly is served from `content.val.build/v1/static`** (`DEFAULT_STATIC_HOST`), still addressed by its SHA-256. `globalThis.__VAL_ROLLDOWN_WASM_URL__` still overrides it.
  - The `val.server.ts` that `@valbuild/tanstack-build` generates no longer hands a save's files to the platform (`platform.internal/__api/source`). A managed project's Studio builds in its own tab, and the platform has closed that door. `isWired` recognises files wired either way.
  - `@valbuild/tanstack-build/constants` exports the contract paths and the artifact key namespace from an entrypoint that imports nothing else, for callers that must not load the bundler. The namespace gains a `source` key.

## 0.136.0

### Minor Changes

- [#713](https://github.com/valbuild/val/pull/713) [`f3a4bb7`](https://github.com/valbuild/val/commit/f3a4bb7aea604943b92545c122243798c759715c) Thanks [@freekh](https://github.com/freekh)! - The Studio can load a bundler, and it stops telling a managed project that its
  publish is on its way out.

  **A managed project is one with no repository and no host watching one.** There
  is nothing outside the browser to pick a commit up, so the Studio has been
  showing it a story that belongs to a project with a repository: a `Building`
  spinner, waiting for an event that can never arrive. It does not resolve on a
  reload, on a retry, or tomorrow, and there is no way to tell it from a deploy
  that is merely slow.

  The content service now reports which kind of project this is, as `sourceMode`
  on `/stat`, and the Studio narrates accordingly:

  - a **connected** project keeps the deploy feed and keeps `Building`, because
    there a host genuinely does pick the commit up;
  - a **managed** one says `Saved, not yet live` instead — a durable condition,
    not a phase, because nothing else will ever resolve it.

  A server that reports no source mode keeps the behaviour it has today. Absence
  means "not reported", never "managed": `fs` mode has no project to have a mode,
  and neither does a content service that predates the field.

  **The Studio also loads `@valbuild/tanstack-build` in the tab**, at mount and at
  idle, for the managed projects that will need it — a browser that is the
  deployer needs a bundler. This is the groundwork for browser-side publishing;
  the publish path itself is unchanged in this release.

  That bundler is `@rolldown/browser`, whose WebAssembly binary is 10.9 MB and is
  **not** in the npm package. It is served from `static.val.build`, addressed by
  the SHA-256 of its own bytes, so the build and the binary it needs cannot drift
  apart. A deployment that must not reach that host — an air-gapped install, a
  mirror — sets `globalThis.__VAL_ROLLDOWN_WASM_URL__` before the Studio loads and
  needs no rebuild.

  **Building in the browser requires a cross-origin isolated page.** Rolldown runs
  WebAssembly on worker threads that share memory, and a browser will not hand a
  `SharedArrayBuffer` to a worker otherwise. Without
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp` on the document Val is mounted in,
  loading the bundler now fails with a message that says exactly that, instead of
  a `DataCloneError` thrown from inside a worker. Nothing else in this release is
  affected: a Studio that never builds in the browser never asks.

## 0.134.0

### Minor Changes

- [#680](https://github.com/valbuild/val/pull/680) [`eaa265e`](https://github.com/valbuild/val/commit/eaa265e78d9f6d2a1b685c38901612b8a3704eed) Thanks [@freekh](https://github.com/freekh)! - Add `s.view()`: point at another module, so editors can reach it from the page it belongs to.

  Content that has to live in its own module — a `keyOf` target, shared settings, a route-keyed record — is invisible from the page an editor thinks of it as part of. A view field puts a row on that page's screen that leads to it:

  ```ts
  import employeesVal from "../data/employees.val";

  const schema = s.object({
    title: s.string(),
    employees: s.view(employeesVal),
  });

  export default c.define("/app/menneskene/page.val.ts", schema, {
    title: "Våre folk",
    employees: { view: "/data/employees.val.ts" },
  });
  ```

  The source is a pointer and nothing else. The module it names keeps its own source, patches, validation and address, and an editor who follows the row lands on that module's own screen — so it is clear they are changing something other pages use too.

  A few things worth knowing:

  - **The path autocompletes, and a wrong one does not compile.** A module now carries its own id in its type, so the source type of the field above is the literal `{ view: "/data/employees.val.ts" }`.
  - **It is not readable in code.** `useVal(pageVal).employees` is a `ValView<…>` — an opaque pointer with no fields on it. Read the module it names directly, as before.
  - **`view` is now a reserved object key**, like `_type` and `patch_id`: `s.object({ view: ... })` no longer compiles. A single `view: string` key is what a view pointer looks like, and an ordinary object with that shape would be indistinguishable from one.
  - **Views may not form a cycle.** `A → B → A`, and a module viewing itself, are reported as module errors by `val validate` and in the Studio.
  - **A pointer that disagrees with its schema is repaired automatically.** It can only happen in hand-written JSON, and the schema is the authority, so `val validate --fix` and saving in the Studio both write the module the schema names.
  - **A view's `hidden` and `readonly` are its own, never the module's it points at.** A view whose target is hidden is still shown, and still leads there.

  That last one comes with a change to what `hidden()` means on a **module's own schema**, which is the other half of making a shared module usable:

  ```ts
  // Not in the nav, and on exactly one page.
  export default c.define("/data/employees.val.ts", s.record(...).hidden(), { ... });
  ```

  It now means the nav does not list the module — the Explorer for an ordinary module, Media for a gallery — and nothing more. Previously it also blanked the module's own page, so a module you had hidden was still in the nav and showed nothing when opened. A hidden module is now reached from an `s.view()` row, from search or from a validation error, and renders in full when you get there.

  One gap worth naming rather than leaving to be discovered: a view pointing at a
  module the project does not have is reported by the FIELD — the row says the
  target is missing — but not by `val validate`. The schema check compares the
  pointer against the schema, and the cycle check deliberately skips a target that
  is not a module of the project, so neither catches it. A project-level check
  belongs with them and is not here yet.

### Patch Changes

- [#692](https://github.com/valbuild/val/pull/692) [`1c31dcc`](https://github.com/valbuild/val/commit/1c31dcca7f1bb0199350567fd579de29f48bb26d) Thanks [@freekh](https://github.com/freekh)! - `hidden()` on a module now keeps it out of every part of the nav, not just the Explorer

  `hidden()` on a module's own schema means "the nav does not list this" — a module has no parent to be hidden from, so it can mean nothing else. That rule now reaches every destination the menu has:

  - **Pages** — a hidden page router contributes no rows to the sitemap.
  - **Media** — a hidden `s.imageset()` / `s.fileset()` gallery is not offered.
  - **Settings** — a hidden settings module is not offered.
  - **Explorer** — as before.

  A hidden module is still reachable and still fully editable: from an `s.view()` row, from search, or from a validation error. Only the listing changes.

  One thing to be deliberate about: hiding a **page router** takes its pages out of the sitemap with it, so the site's URLs are listed nowhere in the Studio. That is the rule working as stated, but it is rarely what you want — hide the router only if the pages are reached some other way.

  Two settings modules remain an error rather than becoming a way to pick between them: the settings module is resolved first and dropped afterwards if it is hidden.

- [#705](https://github.com/valbuild/val/pull/705) [`688b9e3`](https://github.com/valbuild/val/commit/688b9e36b821323cda6870cdff03dd36ec3e782f) Thanks [@freekh](https://github.com/freekh)! - Fix a nullable image or file that could be filled in but never emptied.

  `s.image(gallery).nullable()` had two ways to go wrong, and between them an
  editor who added a cover image was stuck with one:

  - The tick box a nullable field is given decided which way a click went by
    looking at the source alone. A media field has a third state — no file yet,
    but the field shown, because a media value without a file is not something
    that can be written — and that state looked exactly like "off", so a field
    turned on and then off again re-ran the turn-on branch. The box stayed
    ticked and the image stayed.
  - That tick box is only drawn for a field inside an object. An image opened on
    its own — an array item, a record entry, a module whose root is the image —
    had nothing that wrote `null` at all, and a gallery-backed field could be
    pointed at a different entry but never at none.

  The field itself now offers **Remove** whenever the schema allows `null` and
  there is a file to remove, so it works on every surface, and the tick box
  decides on what it shows rather than on the source.

## 0.133.0

### Minor Changes

- [#700](https://github.com/valbuild/val/pull/700) [`802412b`](https://github.com/valbuild/val/commit/802412b92c06bc1abbca78c86885e39c8710dd83) Thanks [@freekh](https://github.com/freekh)! - http mode no longer needs a git repository

  A Val app can now run in http mode with no commit and no branch — its content
  service is the store of record, and git is an optional mirror of the code. This
  is what `fs` mode has always done: it has never had git, and it works.

  Before this, `VAL_API_KEY` and `VAL_SECRET` were not enough. `VAL_GIT_COMMIT`
  and `VAL_GIT_BRANCH` were required too, so a deployment with no commit to name
  either threw at boot or fell through to `fs` mode and reached for a working
  tree that was not there.

  **Breaking, if you pass `http` options in code.** `gitCommit` and `gitBranch`
  are replaced by one optional `git`:

  ```diff
   initValServer(valModules, config, {
     http: {
       apiKey,
       valSecret,
  -    gitCommit: process.env.VAL_GIT_COMMIT,
  -    gitBranch: "main",
  +    // Only for a project whose content is mirrored into a repository.
  +    // Omit it entirely otherwise.
  +    git: { commit: process.env.VAL_GIT_COMMIT, branch: "main" },
     },
   })
  ```

  `VAL_GIT_COMMIT` and `VAL_GIT_BRANCH` still work and are still read; they are
  simply no longer required. Set both or neither — a commit without a branch, or
  a branch without a commit, is refused at startup with a message naming the
  missing half, rather than failing later at a publish.

  **What a commit is for, where you have one.** Turning pending patches into new
  `.val.ts` text means reading the current text first, and that read goes to the
  content service at that commit. It is the publish path, not the serving path: a
  committed render reads the source compiled into the build and asks the content
  service nothing. With no repository there is nothing to write `.val.ts` into,
  so a publish records the module's data and its schema and skips the file — and
  that data is what history reads, so nothing is lost.

  **A publish can now be refused by name, before it is attempted.** If a project
  mirrors its commits into a repository but the running deployment was built
  before that repository existed, it has no commit to write the mirror against.
  Publishing anyway would save the content and silently leave the repository
  behind. The Studio now disables Publish and shows why, and `/save` refuses with
  a `no-base` code instead of failing partway.

  **Also:** `ValCommit` and `HistoricalCommit` have nullable `parentCommitSha`
  and `clientCommitSha`, and `/stat`'s `commitSha` is optional. A root commit has
  no parent, and a publisher with no repository does not report where it was. If
  you read these fields, handle `null`.

### Patch Changes

- [#674](https://github.com/valbuild/val/pull/674) [`2b9a51b`](https://github.com/valbuild/val/commit/2b9a51b7dbe2dff53b7686a4f3b7eb9bc5784fae) Thanks [@freekh](https://github.com/freekh)! - Checkboxes in Val Studio are now visible before you tick them.

  Every checkbox — the auto-save toggle, boolean fields, the change selector in
  the publish dialog — drew its border in a colour that never existed. It named
  `--primary-foreground`, a leftover shadcn token declared only under `:root` and
  `.dark`, and the Studio renders inside a shadow root where neither selector
  matches. So the border fell back to whatever colour the text beside it happened
  to be, and on a pale surface the box could not be found at all until it was
  ticked.

  Checked and indeterminate now fill, rather than differing from unchecked only
  by a small tick, and a checkbox that starts checked without being controlled
  (`defaultChecked`) draws its tick instead of rendering empty.

## 0.132.1

### Patch Changes

- [#693](https://github.com/valbuild/val/pull/693) [`c9a5cd3`](https://github.com/valbuild/val/commit/c9a5cd3a4ab5908ecb9757b7a95db17a77e3b173) Thanks [@freekh](https://github.com/freekh)! - The canvas now shows the page at the width of the pane, from the top

  The preview opened zoomed further out than it needed to be, with empty canvas
  down both sides. It was fitting the WHOLE page into the pane, and a page is
  given the height of a viewport — so the height was usually the side that ran
  out first, and the width paid for it. A 24px margin on every edge came off the
  top of that.

  It now fits the width and pins the top: the page reaches both edges of the
  pane and starts where the page starts. What does not fit is a scroll away, and
  zooming out to see more of it at once is still the `-` button. A layout
  narrower than the pane — a phone width, most obviously — is shown at 1:1 and
  centred rather than blown up past life size.

  The fit button (now "Fit page width") is the way back to that view from
  anywhere, and it works after scrolling as well as after zooming. Holding the
  fit as the pane is resized no longer scrolls the page back to the top, so
  dragging the split divider while reading half way down a page keeps your place.

- [#693](https://github.com/valbuild/val/pull/693) [`f413c5c`](https://github.com/valbuild/val/commit/f413c5cebca27ba82052825abc8c632b6177747e) Thanks [@freekh](https://github.com/freekh)! - Tighten the Studio's preview spacing: one gap under the phone's mode switch, one gap either side of the desktop divider

  On a phone the three modes each started somewhere different under the strip of
  switches, because the track cleared the strip and then every pane added a gap
  of its own on top: the address bar sat 38px below the switches, the module
  editor 26px. All three now start 12px below it — the same 12px the strip and
  the panes are inset from the sides of the screen — which gives the page 26 more
  rows of itself on the one screen size that has none to spare.

  On a desktop the canvas sat 6px from the divider's line and 12px from the
  right edge of the window, so the divider looked nudged towards the page. The
  divider's own hit area is 12px wide with the line down the middle, so the
  canvas now adds the 6px that makes both sides 12px.

  Also: a field scrolled to in the phone's module editor no longer lands 96px
  down the pane. That clearance exists for a column running up under the floating
  top bar, and the phone's pane already starts below everything covering it.

- [#693](https://github.com/valbuild/val/pull/693) [`1ddf245`](https://github.com/valbuild/val/commit/1ddf245ec73ad5af8099c3d18d4d33c6a1cc1254) Thanks [@freekh](https://github.com/freekh)! - The preview notice says one thing, and the setup instructions are always reachable

  The bar over the canvas used to say "Preview is not ready yet" _next to_ the
  button that makes it ready, which reads as two problems rather than one act —
  and the sentence said less than the button did. Where there is a fix, the
  button is now the whole of the message. The diagnosis ("Preview mode is off",
  "No answer from the page") comes back beside it once the twenty-second wait is
  up, because by then the button has been there without working and which way it
  is failing is the useful part. Turning preview mode on said so twice, with two
  spinners; it says so once.

  The developer's setup checklist was behind Details, and only offered where the
  page never answered — which withheld it from exactly the person who needs it:
  press the button, land back on "preview mode is off", and that was the one
  state with no route to the setup help. It is now offered in every state the
  canvas is not working in, still folded away.

  Details also stops keeping the pill's silence. The pill withholds a diagnosis
  for the first stretch because it appears without being asked for, over a page
  that is very often just compiling. The panel was opened on purpose, so it says
  what is known straight away.

  The On page view's empty card no longer explains preview mode a second time. It
  says what it is ("Nothing reported yet") and points at the one place that has
  both the reason and the button.

- [#693](https://github.com/valbuild/val/pull/693) [`a19997a`](https://github.com/valbuild/val/commit/a19997a542e65cc1375837b1bdb11c8af9e10160) Thanks [@freekh](https://github.com/freekh)! - The preview's two views are now called "Structure" and "On page"

  They were "Normal" and "Fields", and neither said what it held. "Normal" said
  only that the other one was not; "Fields" is what both of them are made of. The
  difference between them is scope — **Structure** is everything in the module
  you are editing, laid out as the content is built, and **On page** is the
  fields the running page reported having on it — and the labels were the one
  place a reader could have learned that and did not.

  On a phone the three modes now read Structure · On page · Preview. Nothing else
  changes: the `canvas-view=normal|fields` parameter is unchanged, so links
  already copied out of the Studio still open the view they were copied from.

- [#693](https://github.com/valbuild/val/pull/693) [`76c5d41`](https://github.com/valbuild/val/commit/76c5d41c3afa7cc8180d156c9e19fb082af7fba4) Thanks [@freekh](https://github.com/freekh)! - The editor's heading is compact when the canvas is open

  Beside the preview the editor is one of three panes that begin on the same
  line, and the other two start using their space immediately: the address bar is
  a control you type in, the On page header is a count and a filter. The module
  heading spent 124px before the first field to say one short name — a 24px title
  with 16px of padding over it and a 24px gap under it — which next to those does
  not read as a heading with presence. It reads as a pane that has not loaded yet.

  It is now 80px there: the same three lines (title, subtitle or route, scope),
  the same fixed height whatever a developer wrote, the same square thumbnail —
  scaled down, 24 + 16 instead of 32 + 20, with the padding above and the gap
  below following. With the canvas closed the editor is alone on the screen and
  nothing changes; the heading leads, as it should.

- [#678](https://github.com/valbuild/val/pull/678) [`cbfa2b8`](https://github.com/valbuild/val/commit/cbfa2b884898f1603bde8e5aa5cd9da78778101f) Thanks [@freekh](https://github.com/freekh)! - Putting a whole module back works for `.jsonValues()` records

  A `.jsonValues()` record's entries are not in the module's source: the `.val.ts`
  holds `c.json(() => import("./entry.val.json"))` per entry and the content lives
  in those files. Val already routed a patch that named an entry key into the
  right file, but a patch that replaced the **whole record** named no key — so it
  was applied as an ordinary source edit, writing over the imports that make the
  entries load at all. "Put everything back" in the history pane left such a module
  out for exactly that reason.

  A whole-record write is now expanded into per-entry ops before anything acts on
  it: an entry added, one removed, one changed, and nothing at all for an entry
  that already holds what the write says — so putting a module back does not
  rewrite every file in it. The same expansion produces the draft the Studio shows
  and the files a publish writes, so a draft cannot show one thing and publish
  another.

  Nothing that writes a patch has to know a record is `.jsonValues()`: write the
  module as if it were ordinary content, and it lands in the right files.

  "Put everything back" and "Restore this whole module" now cover `.jsonValues()`
  modules. They read each entry as it was at the commit and put the content back —
  never the recorded source, which is markers rather than content, and is now
  refused rather than written.

- [#688](https://github.com/valbuild/val/pull/688) [`003419a`](https://github.com/valbuild/val/commit/003419ab72f3069d92e67dfea931d5accc63e730) Thanks [@freekh](https://github.com/freekh)! - Typing without pausing now updates the preview, instead of everything sitting still until you stop

  Writing a sentence straight through left the rest of the Studio frozen. The page
  in the canvas, the list row naming what you were editing and the heading above
  it all kept showing the value from before you started, and then jumped to the
  new one once you stopped typing.

  It looked like the editor had lost its connection to the page, and the longer
  the sentence the worse it looked — a paragraph typed in one go updated nothing
  until the last word.

  The cause was that a field waits for a pause before writing, and fluent typing
  has no pauses in it. The gap between keystrokes at a normal writing speed is
  shorter than the wait, so every character pushed the write further away and it
  never happened at all.

  Writes are now capped: whatever you have typed goes out at least every two
  seconds, whether or not you have stopped. Typing that does have pauses in it is
  unchanged — still one write per pause, so nothing about the editing you were
  already doing gets noisier.

  This affects text, code and rich text fields.

## 0.130.0

### Patch Changes

- [#683](https://github.com/valbuild/val/pull/683) [`be1e8be`](https://github.com/valbuild/val/commit/be1e8bee673207596b3eb3d9a9886b8ade9b332f) Thanks [@freekh](https://github.com/freekh)! - The Studio's URL no longer carries a canvas position when the canvas is closed

  Every link copied out of the Studio came with `canvas-at=1.00%2C0%2C0` on it,
  whether or not the canvas had ever been opened. The workspace reports where it
  is from the moment it mounts — which it does regardless of whether it is on
  screen — and that position was written to the URL unconditionally.

  It is now written only alongside `canvas=1`, and closing the canvas takes it
  with it. Nothing about restoring a canvas changes: a link to one still carries
  its zoom and pan, and still opens on the view it was copied from.

- [#663](https://github.com/valbuild/val/pull/663) [`8425378`](https://github.com/valbuild/val/commit/8425378c315ea46b5d822f1130b633e0449ff1b0) Thanks [@freekh](https://github.com/freekh)! - A value that has not been written yet offers to create it, instead of looking broken

  Opening an array item or a record entry whose value is `null` rendered the item
  schema's fields over nothing, so every one of them reported **Not Found** — a
  column of broken fields where the truth is one fact about the value: nobody has
  written it. It now shows one **Create** button.

  A field inside an object always had this — the checkbox beside its label — but
  a value opened on its own has no such wrapper, and that is exactly what
  navigating to an entry does. Both places now agree.

  This is most visible with a record whose keys are declared by its schema
  (`s.record(s.locale(), …)` or `s.record(s.enum("a", "b"), …)`), where an entry
  nobody has written is `null` rather than absent. There the wording follows: an
  unwritten entry reads as **Not translated** in the list, and the button says
  **Write this translation** rather than Create.

  Also fixed: `Internal.resolvePath` reported a record entry that exists with a
  falsy value — `null`, but equally `""`, `0` and `false`, in any record — as a
  key the record does not have, so nothing could resolve a path to one.

- [#682](https://github.com/valbuild/val/pull/682) [`7d13dbc`](https://github.com/valbuild/val/commit/7d13dbced9ea49d8243b6b6cf9854cd1a259501f) Thanks [@freekh](https://github.com/freekh)! - Rename a page from the Pages panel

  The site map's per-row Duplicate button is now a **…** menu with two items:
  **Duplicate**, unchanged, and **Rename** — which changes the page's URL and
  rewrites every field that pointed at the old one, so nothing is left linking to
  a URL that no longer exists.

  Renaming asks the same question duplicating does — which URL — so it opens the
  same form, prefilled with the page's own URL and refusing both the URL it
  already has and one another page has taken.

  Both entry points to a rename (a row here, and the **Change URL** control on
  the page's own toolbar) now go through one implementation, so they cannot come
  to disagree about what renaming a page means.

- [#684](https://github.com/valbuild/val/pull/684) [`cab4098`](https://github.com/valbuild/val/commit/cab4098969585977b8d7574e86d66fcb01cb1d75) Thanks [@freekh](https://github.com/freekh)! - Stop telling people to run `val login` where a personal access token cannot be used

  A PAT is read from a file in the _server's_ working directory, and only local
  `fs` mode has one. `resolveRemoteFileAuth` knew that; two things upstream did not.

  `RemoteFilesErrorDialog` was unconditional. Whatever went wrong with remote files,
  it said "Personal access token file required" and told the reader to run a command
  in their project root — for a server with no working directory, a directory that
  does not exist, to produce a file it could not read. The reason was already on the
  error object and simply never looked at. The dialog now shows only for the two
  reasons a PAT can actually fix, and everything else gets its own message.

  `resolveRemoteFileAuth` also answered `project-not-configured` for a non-fs mode
  with no api key, which is wrong twice: the project may be configured perfectly
  well, and it is the credential that is absent. It answers `api-key-missing` now,
  already in the wire contract, and that message no longer says "production mode",
  because every server that is not local dev gives it.

- [#681](https://github.com/valbuild/val/pull/681) [`07db94c`](https://github.com/valbuild/val/commit/07db94c23b73c8c0b2b50a30a89926823c2da1d6) Thanks [@freekh](https://github.com/freekh)! - Editing one field of a gallery entry no longer groups the whole module as one change

  Typing alt text on an `s.imageset()` entry logged **Could not resolve path while
  creating patch set: Cannot perform op: 'add' on non-array or non-record schema.
  Type: object** on every keystroke, and collapsed the entire media module into a
  single patch set. Staging any one change in that module then dragged every other
  change in it along — the upload, and every keystroke of every other entry's alt
  text — because a patch group has to contain a prefix of each patch set it
  touches.

  The patches themselves were fine. `add` on an object key is create-or-set, and
  the Studio writes `add` rather than `replace` on purpose so the write survives
  the key having gone away in the meantime; it was the grouping that did not know
  that an object is keyed. Objects are now classified like records and settings
  sections: the change affects the key it names, and nothing else.

  A path that genuinely no longer fits its schema — a stale patch written before
  the schema changed — still falls back to grouping the whole module, which is the
  conservative answer when we cannot say what a change affects.

- [#679](https://github.com/valbuild/val/pull/679) [`473a185`](https://github.com/valbuild/val/commit/473a185f70351b44388f3bc1852649e2c1dbe001) Thanks [@freekh](https://github.com/freekh)! - `.preview()` now names a value wherever the Studio shows it, including a module's own root

  Wherever the Studio shows a piece of content to a human it has to answer three
  questions: what is this called, what is it, what does it look like. Every
  surface answered them itself, out of the path, and they disagreed — the same
  record entry read `blog1` in the heading, "Blog 1" in the scope trail and
  `/blogs/blog1` in the sitemap. They now give one answer, and it is the one you
  wrote:

  ```ts
  s.record(
    s.object({ title: s.string(), author: s.string(), cover: s.image() }),
  ).preview((blog) => ({
    title: blog.title,
    subtitle: blog.author,
    image: blog.cover,
  }));
  ```

  That title, subtitle and image are what the heading, list rows, search hits,
  cards and chosen references show. Nothing is required: a project with no
  `.preview()` reads exactly as it did — the route, the key, `[#3](https://github.com/valbuild/val/issues/3)`, or the
  prettified file name — so this is somewhere to improve from rather than
  something to adopt.

  **`.preview()` on a module's own schema now works.** It was accepted and never
  run: a preview was only ever reified by a CONTAINER for its rows, and a module
  root has no container. So `c.define("/content/authors.val.ts", s.record(…)
.preview(…), …)` can name the module itself — "Forfattere" rather than
  `authors.val.ts` — and the same is true of a field of an object.

  **A page's URL is carried separately from its title.** A route is not a worse
  name for a page, it is the page's identity: two drafts both titled "Launch" are
  told apart by `/blog/launch-2026` and by nothing else. Title a page with
  `.preview()` and its route moves to the line under the heading rather than
  disappearing.

  Two things a preview is deliberately NOT used for, because a preview is a
  closure over source and so changes as an editor types:

  - The breadcrumb, the Explorer and the Pages tree stay path segments. A trail
    of titles names three things and locates none of them. The one exception is a
    page, whose trail is its ROUTE instead of the file it is stored in — nobody
    reaches a page through the file.
  - Help text. `.describe()` is input help and is shown where a field or a key is
    being ENTERED; a record key's description no longer appears in the heading,
    where the key cannot be edited, and appears in every form that asks for one.

  Also fixed: a just-uploaded image stayed blank until save in list rows, headings
  and reference dropdowns, which built the URL of the published file rather than
  the pending patch's.

- [#677](https://github.com/valbuild/val/pull/677) [`64f0de3`](https://github.com/valbuild/val/commit/64f0de339b8621cb5a6c422dfe55cae5b2bbe2a0) Thanks [@freekh](https://github.com/freekh)! - A guided tour of the Studio, and a `studio.tour` setting to turn it off

  Editors kept asking what Pages, Media and Data are for. The three words are
  precise inside Val and vague everywhere else, and the Studio said each of them
  in three places — the rail tooltip, the panel header, the empty state — without
  ever defining any.

  **A guided tour**, offered by a glowing "Take a tour" button on the empty editor
  at `/val/~` and kept permanently in **Quick actions**: welcome, then Pages, Media
  and Data where the project has them, then the assistant where there is one, then
  Review, Preview and Publish. It never opens itself, and the glow stops for good
  once somebody has been through it on that browser.

  Turn it off for the whole project under **Settings → Studio** — a new
  `studio.tour` field on `s.settings()`, unset meaning the tour is offered. A team
  that finds it noisy switches it off once, for everyone, instead of each person
  dismissing it on each machine; the tour stays in Quick actions for anyone who
  wants it.

  Also, for the same first-run problem:

  - **Rail tooltips carry a definition** under the label: "The pages of your site,
    by URL", "Shared images and files, uploaded once", "Content that is not tied
    to one page".
  - **The empty editor is a short glossary** of the destinations this project
    actually has, rather than "No item selected".
  - **Empty states explain instead of reporting.** "No pages yet" now says who
    creates the routes pages go under; "No galleries yet" says what a gallery is
    for.
  - **A project with a single media gallery opens it**, so Media shows media
    instead of one collapsed row named after a module file.
  - **A site map of twenty pages or fewer arrives open.** With a home page at `/`
    the whole site nests under one root row, so Pages used to show a single row
    called Home. Larger sites keep the old behaviour.
  - **Settings points at Account** for the per-person settings — the theme, and
    how the Studio behaves on this machine.
  - Page rows with children now carry `aria-expanded`, as the media panel's rows
    always did.

## 0.129.0

### Minor Changes

- [#655](https://github.com/valbuild/val/pull/655) [`7d34ecc`](https://github.com/valbuild/val/commit/7d34ecce787a0709025ae7b4764cb6c3ad1f766b) Thanks [@freekh](https://github.com/freekh)! - A project can now make Val Studio look like its own.

  `s.settings()` has a new `theme` section, edited under **Settings → Appearance**
  in the Studio. It is content like everything else: edited as a draft, shown in
  the publish diff, and the same for everyone working on the project.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    theme: {
      accent: "#2563eb",
      radius: "tight",
      mode: "light",
    },
  });
  ```

  **`accent` is one hex, and it restyles the whole chrome** — Publish, the active
  rail item, focus rings, switches, the caret in a rich text field, and the
  outlines the canvas draws around editable elements on your own page. Any colour
  is allowed, not a list of approved ones, because what the accent replaces is a
  ten-step ramp that is _generated_ from it: each step keeps the lightness of the
  step it replaces and changes only the hue. WCAG contrast is almost entirely a
  function of lightness, so every foreground/background pair the chrome renders
  stays at AA — which is asserted across the hue circle, pure black and a
  saturated yellow included, rather than argued for. One value drives both light
  and dark mode, since the semantic tokens pick different steps of the ramp in
  each.

  **`radius`** is `square`, `tight`, `default` or `soft`, and moves every corner
  in the Studio.

  The accent also moves the outlines the canvas draws around editable elements on
  your own page. Those are drawn inside your document, which has none of Val's
  stylesheet, so the colour is sent to the page over the canvas protocol — which
  means a project on an older `@valbuild/next` or `@valbuild/tanstack` than its
  Studio keeps Val's green there until it upgrades, rather than breaking.

  **`mode`** is the mode the Studio opens in for an editor who has never picked
  one. It never overrides an editor who has — that choice stays theirs, per
  person and per browser, behind the account button.

  Every field is optional, and unset means Val's own look, so an existing
  settings module needs no change.

  Two smaller fixes that came with it:

  - **A settings change is its own entry in the publish diff.** Editing the
    assistant's tone used to collapse the entire settings module into one change
    card labelled "Settings", because the patch that writes a settings field is
    an `add`, and `PatchSets` had no case for a settings section — so it gave up
    and grouped the whole module. Two unrelated settings edits now show as two
    changes, each under the name the panel gives it.
  - **The Val mark keeps its green.** It named a step of the brand ramp, so it
    would have recoloured along with a project's accent. It has its own token now.

- [#657](https://github.com/valbuild/val/pull/657) [`0c351c4`](https://github.com/valbuild/val/commit/0c351c4f97ae7f09772eab0e856ae69821b803b7) Thanks [@freekh](https://github.com/freekh)! - A project can put its own logo in Val Studio.

  `s.settings()`'s `theme` section takes a `logo`, uploaded from **Settings →
  Appearance**. It replaces Val's mark at the top of the left rail, and beside the
  menu button below the desktop breakpoint — the two slots that say which
  workspace you are in.

  ```ts
  export default c.define("/settings.val.ts", s.settings(), {
    theme: {
      logo: {
        path: "/public/val/brand/mark_a1b2c.png",
        width: 512,
        height: 512,
        mimeType: "image/png",
      },
    },
  });
  ```

  It is an ordinary image field, so it comes with the upload, the alt text and
  everything else `s.image()` has, and the file lands in `/public/val/brand` so it
  does not sit in the middle of your content's media. A draft logo shows
  immediately and publishes with the rest of your changes.

  Two things are deliberate:

  - **A square-ish mark, not a wordmark.** The slot is 32px wide. A wide image is
    fitted into it rather than cropped, so all of it is there and none of it is
    large.
  - **Val's mark stays on the launcher that floats on your own site.** In the
    Studio the mark labels the workspace, so your logo belongs there. On your own
    page it labels the tool — it is the button that opens Val — and your logo
    floating over your own website says nothing.

- [#656](https://github.com/valbuild/val/pull/656) [`41a0d76`](https://github.com/valbuild/val/commit/41a0d76636a2dce3f1e506d93170d97e46041d98) Thanks [@freekh](https://github.com/freekh)! - Tone of voice comes first in the assistant's settings, and an empty one can
  write itself.

  **Generate from my content** appears on Tone of voice while it is empty. It asks
  the assistant to read a spread of what the project has already published and
  describe how it is written — sentence case or title case, British or American,
  how formal, whether it uses exclamation marks — and then write that into
  `assistant.tone`.

  It goes through the ordinary assistant rather than a new endpoint, and that is
  worth knowing because of what it means for you: the conversation shows which
  modules it read and what it concluded, the answer arrives as a draft you can
  edit or discard like any other change, and "shorter" or "we are not that formal"
  is just the next message.

  The button is only offered while the field is empty — with something in it, a
  button that regenerates is a button that loses what you wrote, and a settings
  panel has no undo. Clear the field to ask again.

  Also: Context now sits below Tone of voice, which is the order you fill them in.

  Two accessibility fixes in the same panel, both from these fields being wrapped
  in a `<label>`:

  - A button inside a label takes the LABEL's accessible name, so the new one
    would have been announced as "Tone of voice, button".
  - Everything inside a wrapping label names the control, so each box was
    announced with its whole help text as part of its name. The description is
    `aria-describedby` now, and a validation message goes there too.

### Patch Changes

- [#670](https://github.com/valbuild/val/pull/670) [`e20f6fb`](https://github.com/valbuild/val/commit/e20f6fbcc215c310eef49a44c1a592c1e2081613) Thanks [@freekh](https://github.com/freekh)! - Global search no longer offers route patterns as pages

  Searching (⌘K) listed a row for every node in the site map, including the rows
  that are only path segments. `/blogs` is in the site map because
  `/blogs/blog-1` is; it has no content of its own, and the only URL it has is
  the route PATTERN its children share. So the second row of the search in a
  project with an `/app/blogs/[blog]/page.val.ts` was `/blogs/[blog]` — a page
  that does not exist.

  Selecting it made that concrete. Such a row has no source path, so
  `findShellSelection` could not resolve it, and the fallback — which exists for
  content hits, whose id IS a source path — took the row's id (the pattern) and
  navigated to it, landing the Studio on `/val/~/blogs/[blog]`.

  These rows are now skipped when the search rows are collected, and their
  children are still walked, so the pages under a folder are found as before. The
  Pages panel is unchanged: there a folder row expands, which is what it is for.
  The fallback is now taken only for the two kinds of row whose id is a source
  path, so an unresolvable navigation row does nothing instead of navigating
  somewhere that is not there.

- [#672](https://github.com/valbuild/val/pull/672) [`9e0ebb0`](https://github.com/valbuild/val/commit/9e0ebb00430f05ef92dff031309f73b8075a7d99) Thanks [@freekh](https://github.com/freekh)! - Republish the Studio so it reads `dir`, the key `@valbuild/core` now serializes.

  0.128.0 renamed the media schema option `directory` to `dir`, and that rename
  reaches the serialized schema the Studio reads. `@valbuild/ui` was not
  republished with it — it declares `@valbuild/core` and `@valbuild/shared` as
  devDependencies, so changesets did not see it as a dependent — and
  `@valbuild/server`, `@valbuild/next`, `@valbuild/react` and `@valbuild/tanstack`
  all pin `@valbuild/ui` exactly. So 0.128.0 shipped a Studio built before the
  rename, reading a key that core no longer emits.

  Two things broke for anyone on 0.128.0, both silently:

  - **Uploads landed in the wrong directory.** `ImageField` and `FileField`
    resolve where a file goes from `options.dir` or, for a gallery-backed field,
    the gallery's `dir`. Reading the old key gave `undefined`, so every upload
    fell back to `/public/val` — outside the directory the schema names, which
    then fails validation. This is the same failure the example app records as
    previously fixed.
  - **The Media nav lost its labels.** Galleries are listed and sorted by their
    directory; with the old key that fell back to the module path, so every
    gallery was labelled by file rather than by the directory an editor thinks in.

  Nothing in the Studio's source changed here — 0.128.0 already had the correct
  code. This publishes it.

## 0.127.0

### Minor Changes

- [#608](https://github.com/valbuild/val/pull/608) [`7fa8699`](https://github.com/valbuild/val/commit/7fa869974bc895af992a7d5c18b76253636d7d65) Thanks [@freekh](https://github.com/freekh)! - A record whose schema declares its keys now holds every one of them.

  Two key schemas enumerate their keys: `s.locale()`, whose set is the project's
  `locales.available`, and a union of literals. For those, the keys are part of the
  schema, so a missing one is a hole in the content rather than content nobody has
  written yet — and validation now says so, naming what is missing.

  ```typescript
  s.record(s.locale(), s.object({ title: s.string() }));
  // Missing key: 'nb-NO'. This record's keys are declared by its schema, so
  // every one of them is an entry — an entry nobody has written yet is null,
  // not absent.
  ```

  **An entry nobody has written yet is `null`.** Not an absent key: a null entry is
  data you can count, filter and see in a diff, and it means half-translated
  content stays _valid_ rather than blocking a publish. The value type of such a
  record widens by `null` to match, so writing one in a `.val.ts` type-checks:

  ```typescript
  c.define(
    "/content/jacket.val.ts",
    s.record(s.locale(), s.object({ title: s.string() })),
    {
      "en-US": { title: "Winter jacket" },
      "nb-NO": null, // nobody has translated this yet
    },
  );
  ```

  **This changes `s.record(s.union(...), item)`**, and closes a gap that was
  already there: `s.record(s.union(s.literal("a"), s.literal("b")), item)` types as
  `Record<"a" | "b", T>`, so TypeScript demanded both keys while the validator only
  checked the ones present. It now checks them too, and — as above — accepts `null`
  for an entry that has not been filled in. If you have such a record with keys
  missing, validation will report them; adding the keys with `null` values is the
  fix, and creating one from the Studio does it for you.

  `emptyOf` creates these records with every key already in them rather than
  empty, since an empty one is already missing keys. In the Studio use the
  `useEmptyOf()` hook rather than importing `emptyOf` directly: a locale record's
  keys are in the settings module, and the hook is what has read it.

- [#608](https://github.com/valbuild/val/pull/608) [`600308d`](https://github.com/valbuild/val/commit/600308d0174990ad9f5c417147d160273489c65a) Thanks [@freekh](https://github.com/freekh)! - A locale filter in the Studio: work through one language at a time.

  Pick a language from the filter in the top bar — the bottom bar on a phone — and
  the Studio shows that language's content. **Content in no language at all is
  always shown**, which in most projects is most of it: the filter narrows a
  translated section rather than emptying the Studio.

  It changes what is **listed**, never what is reachable. A link to a Norwegian
  page opens that page while the filter says English, because the filter is for
  working through one language and not a permission on the content.

  The default is all locales, and it is deep-linked as `?locale=nb-NO`, so a link
  carries the view you are on. A project that has declared no languages has no
  filter at all: a picker offering only "All locales" is furniture that explains
  nothing.

  Filtering is a per-node question rather than a walk, and that falls out of the
  scope rule: only a node that OPENS a locale scope is ever filtered, and content
  inside a scope is reachable only through the node that opened it — so hiding
  that node takes its subtree with it. Two of the three ways a scope opens are
  answerable from what a list already has: an entry of a locale-keyed record (the
  key IS the language) and an object with a `locale` field.

  The filter reaches record entries, array items and blocks. A locale-keyed record
  filters its KEYS, so a row in another language is never rendered at all; every
  other row asks its own content, because a list has paths and the language is in
  the row.

  A locale field nobody has filled in stays listed. Hiding it would hide the field
  someone has to fill in to un-hide it — and a row that has not loaded yet stays
  listed too, so a list does not shed rows as it arrives.

  **While the filter is on one language, `s.locale()` fields are fixed to it.** A
  new item created under the filter arrives already set — filtered to Norwegian,
  you are writing Norwegian, and an item that defaulted to unset would fail
  validation and disappear from the list you are looking at, in that order. An
  existing field is shown but cannot be changed, with a tooltip saying why and
  naming the way out: clear the filter. Letting one field say another language
  while everything around it says this one would make the thing you are editing
  vanish as you saved it, which reads as the Studio losing your work rather than
  as a filter doing its job.

  Not yet filtered: the Pages and Data panels. A page is a tree rather than a list,
  so hiding one is a different question from hiding a row, and it is worth its own
  change.

- [#608](https://github.com/valbuild/val/pull/608) [`5b7fe05`](https://github.com/valbuild/val/commit/5b7fe05cec6365f9cd1de9ba31e65ed4a87edb63) Thanks [@freekh](https://github.com/freekh)! - `s.locale()`: one of the project's languages.

  The languages themselves are declared in the settings module (`locales.available`);
  this says that a value is one of them.

  ```typescript
  // a field: everything in this entry is in this language
  s.record(s.string(), s.object({ locale: s.locale(), title: s.string() }));

  // a key: one entry per language
  s.record(s.locale(), s.object({ title: s.string() }));
  ```

  Every locale in content is checked against the project's list, the way `keyOf`
  and `route` are checked against what they point at. An undeclared language names
  the ones the project has; a project that has declared none is told to declare
  them rather than told the value is wrong.

  A locale is stored as the tag itself — the value in content is `nb-NO`, and a
  record keyed by `s.locale()` has `nb-NO` as its key. Spelling one differently
  where it is stored (`/no/…` as a URL segment) is a real need and is deliberately
  not in this release: it changes what is accepted as well as what is shown, so it
  is being designed on its own rather than folded in here.

  A locale is **never stega encoded**: it ends up in `<html lang>`, in `hreflang`
  and in `Intl` constructors, none of which survive invisible characters.

  `assistant.translation` joins the settings module alongside `context` and `tone`
  — a note per language, keyed by language, so only the target language's rules are
  sent when translating into it.

- [#608](https://github.com/valbuild/val/pull/608) [`29811c3`](https://github.com/valbuild/val/commit/29811c3f8c7e001a950e6f4833af6888e6a4efea) Thanks [@freekh](https://github.com/freekh)! - Settings: declare the languages a project publishes.

  A new `locales` section in the settings module says which languages a project
  has:

  ```typescript
  export default c.define("/settings.val.ts", s.settings(), {
    locales: {
      available: ["en-US", "fr-FR", "nb-NO"],
    },
  });
  ```

  The order is the project's own and is kept rather than sorted: it is the order
  of the Studio's locale picker and of the rows in a locale-keyed record. There
  is no default language — every locale-specific field asks which language it is
  in, and a default is the answer that lets that question go unanswered.

  Like every other settings section it is optional, so a project that is not
  translated writes nothing and sees nothing: no locale controls appear anywhere
  until `available` has something in it.

  This is content rather than configuration, and deliberately: which languages a
  site has is a decision the people who write it make, and under a build-time
  constant it took a developer and a deploy. It is the same move `assistant`
  already makes with `enabled`.

  Tags are BCP 47 (`en-US`, `nb-NO`), checked through `Intl.getCanonicalLocales` —
  the same implementation `<html lang>` and every `Intl` constructor use — and
  they have to be in canonical form. `nb-no` parses, but nothing else in the stack
  agrees it is the same string as `nb-NO`, and a locale is compared as a string
  everywhere it is used. Validation names the spelling to use, and reports a
  language declared twice on the repeat rather than on the list — that is the row
  to delete, and a message on the list itself would not say which.

  Edited under Settings → Locales in the Studio, which names each language in its
  own language.

### Patch Changes

- [#669](https://github.com/valbuild/val/pull/669) [`9983116`](https://github.com/valbuild/val/commit/99831164c5151aad7ca69de79e1d0d59878be251) Thanks [@freekh](https://github.com/freekh)! - Fix the Studio crashing with `crypto.randomUUID is not a function` when it is
  opened over plain http on something that is not `localhost`

  Opening `/val` at an address like `http://172.23.135.172:3000` — a LAN IP, a
  VM, or a dev server inside WSL viewed from a browser on Windows — left a blank
  screen and this in the console:

  ```
  crypto.randomUUID is not a function
  ```

  `crypto.randomUUID` is secure-context only: it exists on `https://` and on
  `localhost`, and is simply absent anywhere else. The Studio called it while
  rendering, to name its websocket connection, so it died before it drew
  anything. Every id the Studio generates this way now goes through a fallback
  that works in any context. `navigator.clipboard`, which is secure-context only
  for the same reason, got the same treatment — copying a code block out of the
  assistant no longer throws there either.

  The fallback is `crypto.getRandomValues`, which exists in an insecure context
  and is still cryptographically secure — which matters, because a patch id is
  what `/api/val/files` accepts instead of authentication when it serves an
  unpublished file. Where a browser has neither that nor `crypto.randomUUID`, the
  Studio now says so rather than inventing a guessable id.

  This is not specific to any framework, but it shows up most with TanStack
  Start: `vite dev` binds `localhost` only, so a WSL user who wants to see the
  site from Windows runs it with `--host` and opens the VM's IP, while `next dev`
  binds `0.0.0.0` and `localhost` keeps working.

## 0.126.0

### Minor Changes

- [#652](https://github.com/valbuild/val/pull/652) [`f2fe70d`](https://github.com/valbuild/val/commit/f2fe70dab2b65000dfaf289f09c70b4a8291467a) Thanks [@freekh](https://github.com/freekh)! - `s.union` is now `s.discriminatedUnion` and `s.enum`.

  `s.union` did two unrelated jobs and worked out which one you meant from its
  first argument: a string key meant a tagged union of objects, literal schemas
  meant a set of allowed strings. Those are now two schemas with two names.

  ```ts
  // A fixed set of strings — presents as a dropdown
  s.enum("primary", "secondary", "ghost"); // Schema<"primary" | "secondary" | "ghost">

  // One of several object shapes, told apart by a tag field
  s.discriminatedUnion(
    "type",
    s.object({ type: s.literal("hero"), heading: s.string() }),
    s.object({ type: s.literal("quote"), text: s.string() }),
  );
  ```

  `s.enum` takes the strings directly, so the `s.literal(...)` wrapper is gone.

  **`s.union` still works** — it is deprecated, and it builds exactly the schema
  above, so nothing has to change today:

  ```ts
  s.union(s.literal("one"), s.literal("two")); // → s.enum("one", "two")
  s.union("type", pageA, pageB); // → s.discriminatedUnion("type", pageA, pageB)
  ```

  The two are different kinds of node, and that is the reason for the split. A
  discriminated union is a container: the selected variant's fields are the fields
  being edited, and everything that walks a schema descends through it. An enum is
  a leaf — a string with a closed domain — so nothing recurses into it. Told apart
  only by the shape of `key`, every consumer had to re-derive which one it was
  holding; each now has its own serialized type (`"discriminated-union"` and
  `"enum"`) and Val Studio has a field per kind rather than one field that
  branches.

  Two behaviour changes fall out of the split, both of them fixes:

  - A value that is not a string at all now fails an enum's validation with a
    type error. `s.union` of literals only ever checked the value against its
    literals when the value WAS a string, so a number or an object where an enum
    was declared validated clean.
  - An enum field now shows its validation errors in Val Studio where the field
    is opened on its own — the module editor and the canvas's fields column — and
    gets the compact error layout inside an inline list row. It is a leaf now, so
    it goes through the same error rendering as every other leaf field; the string
    union bypassed it and showed nothing in those places.

  Several latent crashes in the old `s.union` are fixed on the way past, all of
  them cases where it threw a `TypeError` instead of reporting:

  - A required discriminated union holding `null` now reports a type error rather
    than throwing, and resolving a path underneath a nullable one that is `null`
    gives the error the API promises instead of a crash.
  - `s.literal("")` is a legal discriminator tag, and `s.enum("")` a legal value.
    Both used to be treated as absent by a truthiness check — in path resolution,
    in stega encoding, and in the message that lists a union's valid tags. The
    editor's dropdowns handle them too: an empty value is reserved by the select
    component and had to be mapped around.
  - A variant that omits the discriminator entirely is now reported as the schema
    error it is, instead of throwing while the check looked for it.
  - An enum's value is now indexed for search, like every other string leaf. The
    old string union was never indexed at all, so searching for one of its values
    could not find the field.
  - A nullable discriminated union set to `null` no longer renders a spinner that
    never resolves.

  `s.discriminatedUnion` also requires at least one variant, as `s.enum` requires
  at least one value: a union with nothing to select is not a thing to write, and
  everything downstream reads the first variant where it needs any.

  If you read serialized schemas yourself, that is the breaking part: `type` is no
  longer `"union"`, an enum carries `values: string[]` instead of a `key` plus
  `items` of literal schemas, and `UnionSchema` is no longer a class.
  `SerializedUnionSchema`, `SerializedStringUnionSchema`,
  `SerializedObjectUnionSchema` and `UnionSchema` remain as deprecated type
  aliases.

### Patch Changes

- [#664](https://github.com/valbuild/val/pull/664) [`719ad6b`](https://github.com/valbuild/val/commit/719ad6b607bcf136d0dbde9e90bf4b8a843561a4) Thanks [@freekh](https://github.com/freekh)! - Recent activity now shows publishes, not just edits

  The Studio's Recent activity list only ever showed unpublished edits. Publishes
  lived in the status bar's deploy feed, which is a live-progress indicator — it
  closes itself once a build lands, and rows can be dismissed — so as soon as a
  publish had finished, nothing in the Studio said it had.

  Publishes are now rows in the same list, interleaved with the edits by time, so
  the panel reads as what happened here: you changed the hero, it went out, a
  colleague changed the pricing. A publish row carries the commit message (or the
  short sha when there is none), who published it, and how the build is doing —
  with the same labels and the same spinner/warning icons the deploy feed uses, so
  one publish never reads two ways in two places.

  Edits stay clickable and open the field they changed; a publish is a commit and
  opens nothing, so it renders as a line rather than a button. Publishes take at
  most three of the eight rows: an afternoon of publishing must not push out the
  edits the panel exists to get you back to, and the full feed is still in the
  status bar.

- [#664](https://github.com/valbuild/val/pull/664) [`9830277`](https://github.com/valbuild/val/commit/9830277e9aaca8da3030f629c2656ec58da47e45) Thanks [@freekh](https://github.com/freekh)! - "All changes saved", not "All changes saved locally"

  The status bar's resting state claimed changes were saved _locally_, at every
  breakpoint and in both modes. Against a project that is wrong: the patch is on
  the content service, which is where it has to be for a colleague to see it and
  for Publish to ship it. "Locally" reads as "still only on this machine" — the
  one thing an editor would want to know, said backwards.

  It is not worth saying in local dev either, where the bar already shows "Dev
  mode" and the branch a couple of items to the left.

- [#664](https://github.com/valbuild/val/pull/664) [`64bfd0a`](https://github.com/valbuild/val/commit/64bfd0a6c85832ea5169b53e47087f22e193df36) Thanks [@freekh](https://github.com/freekh)! - The canvas no longer covers the page to say preview mode is off

  Whenever the canvas could not do its job, a panel with a blurred backdrop
  covered the whole frame. That stopped the canvas being a canvas: the published
  page underneath is real and worth reading and scrolling, and none of it was
  reachable behind an explanation of why it could not be _edited_. And because
  the panel also appeared during ordinary slowness — a first `next dev` compile of
  a route, the enable redirect in flight — the normal path to a working canvas ran
  through a screen that looked like a failure.

  It is a small pill at the top of the canvas viewport now, with the page
  untouched behind it. For the first twenty seconds it shows a spinner and says
  only that the preview is not ready yet; after that it turns into a warning, with
  warning colours, and names what is actually wrong — "Preview mode is off" or "No
  answer from the page".

  "Turn on preview mode" is on the pill itself, as soon as there is something to
  turn on — it is the one thing most people here need, and it is one click. The
  explanation, "Reload" and the developer's setup checklist are behind a "Details"
  disclosure, so nobody has to read a wiring guide to look at their page.

- [#664](https://github.com/valbuild/val/pull/664) [`7782979`](https://github.com/valbuild/val/commit/7782979e9b52f2015a6e72dc981e630d4f8c78e2) Thanks [@freekh](https://github.com/freekh)! - The deploy feed is the last few publishes, with no rows to dismiss

  Every row in the deploy list carried a dismiss button, and the shell and the
  provider each kept a set of dismissed commits to subtract from the feed. That
  control existed because the list grew: the client accumulated every deployment
  and commit a session had ever seen, so a tab left open all day ended up with a
  list only clearing could shorten.

  The feed is bounded now — the content service returns the most recent publishes,
  and the client keeps the newest few of those — so there is nothing to tidy: what
  a row would be dismissed for is that it is old, and being old is what takes it
  off the end of the list on its own. The list still closes on its own once
  everything has landed, on Escape, and on a click outside.

  One behaviour follows from the feed carrying history: the list no longer opens
  itself for an old publish. It used to treat anything Val had not seen serving
  the site as news, which was true when the feed only held the publishes on the
  current chain — now that it holds the last few, "not live" is the resting state
  of every publish that has been superseded, and opening Val would have announced
  a build from last week. Freshness decides it instead.

- [#664](https://github.com/valbuild/val/pull/664) [`5bfd630`](https://github.com/valbuild/val/commit/5bfd630b63dee2189e238f20fe72ecc5537160f7) Thanks [@freekh](https://github.com/freekh)! - Show the git message on deployments Val did not publish

  The deploy feed could only name a publish when Val itself had made the commit:
  the message came off Val's own `ValCommit`, and every other deployment — a
  developer's push, a merged pull request, a revert — showed a seven-character
  sha. On most projects those are the majority, so "what went out at 14:02?" had
  no answer in the Studio.

  A deployment can now carry its own `commitMessage`, which the Studio uses
  wherever there is no Val commit to prefer. It is optional and nullable, so a
  content service that does not report messages is unaffected — those publishes
  keep showing the short sha, exactly as before.

  Deployment rows also show only the subject line of a message now. A git message
  is a subject, a blank line and a body, and the rows are one truncated line — so
  a real push arrived as "Subject The body went on like this…". The classic
  Draft changes view still has the whole message in its tooltip.

- [#659](https://github.com/valbuild/val/pull/659) [`ccbcda6`](https://github.com/valbuild/val/commit/ccbcda60b3e3c465071229ae1ba28ac735483e63) Thanks [@freekh](https://github.com/freekh)! - Discarding changes now clears the validation errors, previews and search results
  that were computed from them.

  A discard that removed a module's last pending change announced itself only as
  a "drop", and the stores that keep validation results, previews and the search
  index listened only for changes being applied. So after discarding, the Studio
  kept showing the errors and previews of the discarded edit until something else
  touched the module.

  Fields that reference another module's keys (`s.keyOf(...)` and `s.route()`)
  also follow that module now. Renaming a page and then discarding the rename left
  every `keyOf` field pointing at it reporting that the key does not exist — about
  a key that was back — because the module holding the reference had not changed
  and was never re-checked. The validation store now tracks which records a
  module's errors resolve against and re-checks it when their keys change, and only
  then: editing content inside a referenced page does not re-validate its
  referrers.

- [#667](https://github.com/valbuild/val/pull/667) [`755e1a3`](https://github.com/valbuild/val/commit/755e1a3953775cb8d2c2dce87d6810d3dc329640) Thanks [@freekh](https://github.com/freekh)! - An empty image description is no longer marked as an error

  The Description field of an image field showed a red **Missing** next to it
  whenever it was empty. Val has no rule that alt text is required, so nothing in
  validation reports that — the badge claimed an error the validator never
  raises, on every image field that had not been given a description. It is gone.
  If a schema ever does require alt text, that arrives through the ordinary
  validation error path, which the field already shows.

  The **Use the filename** shortcut next to it is gone with it. It only ever
  appeared alongside the badge, and a filename says what the file is called
  rather than what the picture shows, which is the one thing the field is asking
  for.

- [#660](https://github.com/valbuild/val/pull/660) [`c6b1ec8`](https://github.com/valbuild/val/commit/c6b1ec84f1883750a4cfe5f70470b177621e971f) Thanks [@freekh](https://github.com/freekh)! - Surfaces in the Studio paint the colour they name

  Four places named a colour from shadcn's compatibility block — `bg-card`,
  `bg-primary-foreground`, and a gradient's stops. None of those tokens is
  declared anywhere the Studio can see them: they live under `:root` and `.dark`,
  and the Studio renders inside a shadow root (where `:root` matches nothing)
  with `darkMode` set to `[data-mode="dark"]` (so `.dark` never matches either).

  The effect is quiet, which is why it lasted: an undefined colour is invalid at
  computed-value time, so the element simply paints nothing and shows whatever is
  behind it. The record list's rows had no background at all, and the fade over a
  truncated list row computed to a gradient from transparent to transparent —
  no fade.

  They now name the Studio's own tokens. Nothing changes colour: each surface was
  already showing the page background through the hole, which is the colour it
  now paints deliberately — except the truncation fade, which appears again.

  `surfaceTokens.test.ts` holds the line, alongside the focus-ring test that
  covers the same trap for `box-shadow`. It reads the dead tokens out of
  `index.css`, so reviving one lifts the ban on it automatically. The vendored
  `components/designSystem/` copies of shadcn are out of scope and still name the
  dead tokens.

- [#664](https://github.com/valbuild/val/pull/664) [`656f680`](https://github.com/valbuild/val/commit/656f680043c640f678625a64e690389ab23a0a69) Thanks [@freekh](https://github.com/freekh)! - Move the assistant button to the bottom bar on mobile

  On a phone the Sparkles button sat in the top right of the top bar, sharing
  that corner with the navigation menu, History, notifications and the account
  avatar — the furthest point on the screen from a thumb, and the row you reach
  for least.

  It is now in the sticky bottom bar, beside Quick actions, where Preview and
  Publish already are. The top bar drops its own button below the mobile
  breakpoint, so there is still exactly one way in rather than two places to look
  for the same panel. Nothing changes on tablet or desktop, and a project with no
  assistant configured shows no button in either place.

- [#664](https://github.com/valbuild/val/pull/664) [`610a041`](https://github.com/valbuild/val/commit/610a0414b120b521f38a2eb1182b3778bf778b2b) Thanks [@freekh](https://github.com/freekh)! - Review stays in the top bar with nothing pending, and says so

  Above the mobile breakpoint — a phone reaches Review through Quick actions, and
  still does — the Review button was hidden whenever nothing was pending: present
  in the layout so the bar would not reflow, but unreachable and invisible to
  screen readers. That made "is anything of mine still unpublished?" unanswerable from
  the top bar: a hidden button and a button whose data has not loaded yet look
  exactly the same, so the only way to find out was to publish and see what
  happened. The Quick actions row on a phone already answered it; the bar now
  does too.

  Opening it with nothing pending gives a real screen instead of the single grey
  "No pending changes." line: it says the editor and the published site agree, and
  what the view will show once they do not. The wording follows the mode, so a
  local dev project is told about its working tree rather than about publishing.

  The change count is still a badge that only appears when there is one, so an
  empty Review reads as "nothing pending" rather than as "0 changes".

## 0.125.0

### Minor Changes

- [#638](https://github.com/valbuild/val/pull/638) [`c390397`](https://github.com/valbuild/val/commit/c390397cb5e203eb1bedae3a6fab15726e850b90) Thanks [@freekh](https://github.com/freekh)! - Val now runs on TanStack Start.

  `@valbuild/tanstack` is a new package with everything `@valbuild/next` has: Val
  Studio at `/val`, the on-page overlay and canvas, draft mode, the client hooks,
  server-side content reads, images, and the MCP tools.

  ```sh
  npm install @valbuild/tanstack
  ```

  ```ts
  // val.config.ts
  import { initVal } from "@valbuild/tanstack";
  const { s, c, config, tanstackRouter } = initVal({ project: "org/project" });
  ```

  **Routes are first class.** A Val module for a route is named after the route
  file it sits beside — `src/routes/posts.$postId.tsx` is served content by
  `src/routes/posts.$postId.val.ts` — and its keys are the URLs that route serves:

  ```ts
  export default c.define(
    "/src/routes/posts.$postId.val.ts",
    s.router(tanstackRouter, s.object({ title: s.string() })),
    { "/posts/hello-world": { title: "Hello world" } },
  );
  ```

  `.` and `/` both separate segments, `$param` is a parameter, `$` is a splat, and
  `index`, `route`, `(groups)` and `_pathless` layouts add no URL segment — the
  same rules TanStack Router uses for the route file itself. Val validates every
  key against that pattern, and Val Studio shows these modules as a sitemap under
  **Pages**, where an editor can add a page.

  Point the route generator away from your content files, in `vite.config.ts` and
  `tsr.config.json`:

  ```ts
  tanstackStart({ router: { routeFileIgnorePattern: "\\.val\\.[tj]sx?$" } });
  ```

  See the [README](https://github.com/valbuild/val/blob/main/packages/tanstack/README.md)
  for the full wiring, and `examples/tanstack` for a working app.

  **Also fixed, for everyone:** `Internal.VERSION.core` was `null` in any ESM
  bundle — it was read with `require("../package.json")` inside a `try`, so the
  failure was silent. That version goes into every remote file ref and proxy mode
  refuses to start without it. Every package now reads its version through a
  static JSON import, which is inlined at build time.

  Two smaller fixes that came out of running the whole toolchain against a
  TanStack project:

  - `val versions` reports `@valbuild/tanstack`, and `val debug` writes a snapshot
    that names whichever framework package the captured project actually has.
  - `@valbuild/eslint-plugin` reads a `tsconfig.json` that has comments in it. A
    tsconfig is JSONC, and `JSON.parse` is not — so on any project whose tsconfig
    carries a comment (the TanStack starter's does) the
    `module-in-val-modules` rule threw `Expected double-quoted property name in
JSON` on the first file and took the whole lint run with it.

  Three fixes found by driving the Studio against a real TanStack app:

  - **A draft image now loads on the page.** The source the Studio pushes to the
    host page carries `patch_id` for any file whose bytes are still in a patch, so
    the page asks `/api/val/files/...?patch_id=` rather than a `/public` path that
    nothing has written yet. This was silent — the image just did not appear — and
    it affects any page that reads media through the hooks rather than on the
    server, `@valbuild/next` included.
  - **A splat route no longer logs an error on every render.** TanStack returns
    both `_splat` and `*` for the same parameter; Val reported the second as a
    parameter it could not place in the path.
  - The TanStack example and starter render a 404 page instead of throwing
    `notFound()` from a component, which escaped to the error boundary and logged
    `Error in renderToReadableStream` (and, with no not-found component
    configured, aborted the response) on every miss.

## 0.124.0

### Minor Changes

- [#635](https://github.com/valbuild/val/pull/635) [`5674237`](https://github.com/valbuild/val/commit/56742371a75b4fdcbff8b1afccff8fcc1ebf8078) Thanks [@freekh](https://github.com/freekh)! - Find your history from the Studio, instead of building a URL by hand

  The two-pane history view shipped with no way in. Everything behind it worked —
  the commit archives, the reconstruction, the compare, the restore — but the
  only way to reach it was to read a commit sha out of the database and assemble
  a query string yourself. A feature nobody can find is not shipped.

  There is now a **History** button in the top bar, next to Publish. It lists what
  has been published on this branch, newest first, with the message, who published
  it, when, and how many changes it carried. Click one and it opens beside the
  Studio; **Stop comparing** closes it again.

  - Commits made before Val recorded history — and ones pushed straight to the
    repo — are listed, but greyed out and not clickable, with a note saying why.
    Hiding them would make your history look shorter than it is.
  - **Load more** pages back through older commits.
  - The button does not appear in local development, where there is no published
    history to list.

- [#639](https://github.com/valbuild/val/pull/639) [`ad7fff4`](https://github.com/valbuild/val/commit/ad7fff4cc8cea98c506cf7ff9b4e8d6e5ffa4055) Thanks [@freekh](https://github.com/freekh)! - Show `.jsonValues()` entries in the history pane

  A `.jsonValues()` record keeps each entry's content in its own `*.val.json`
  file; the module's own content is just markers pointing at them. The history
  pane had no way to fetch those files for a past commit, so every entry rendered
  as an **empty field** — which reads as "the author left this blank", about
  content that was simply stored somewhere else.

  Entries now load in the history pane the same way they load in the Studio: one
  at a time, when you open one. A commit with a thousand support pages costs
  nothing until you look at one of them.

  An entry that cannot be read says so instead of rendering blank — including the
  case where the key did not exist yet at that commit, which is a real answer
  rather than an error.

## 0.123.3

### Patch Changes

- [#634](https://github.com/valbuild/val/pull/634) [`356eb11`](https://github.com/valbuild/val/commit/356eb11b5f6a0a02dfec80580c6fccac75d28402) Thanks [@freekh](https://github.com/freekh)! - Publish the AI summary that arrived while you were waiting for it

  Pressing Publish while the AI was still writing the commit message starts a
  short countdown, so the summary gets a chance to land before the commit goes
  out. It landed — the box on screen filled with it — and then the commit said
  "Update Home" anyway.

  The text was read back out of the summary state by the publish button, from
  that button's own render. The countdown fires a callback created when Publish
  was pressed, and applying the summary and ending the wait happen in the same
  flush, so the callback always ran with the text the box held _before_ the
  summary arrived. No amount of waiting could have fixed it.

  The popover now hands the text to publish along with the request, and works it
  out from the values as they are at that moment. The rule is unchanged and is
  still the one thing this flow guarantees: an AI summary takes over only a box
  nobody has typed in, so anyone who wrote their own summary publishes exactly
  what they wrote, whenever the AI happens to answer.

## 0.123.2

### Patch Changes

- [#630](https://github.com/valbuild/val/pull/630) [`3e93508`](https://github.com/valbuild/val/commit/3e93508b05d08b0c24947a97c6141a9ad8a3931e) Thanks [@freekh](https://github.com/freekh)! - Two fixes to the Studio's chrome

  **Data, Media and Settings are reachable again on a tablet.** The left rail is
  drawn from 1200px up, and the top bar's menu button opens the first destination
  a project has and nothing else — so between 768px and 1200px, which is an iPad
  in either orientation and any half screen, whichever panel happened to be open
  was the only panel you could reach. The destination switcher that stands in for
  the rail was shown below 768px only, and the tablet width fell through the gap
  between the two. It is now shown at every width where the rail is not.

  **Review moved to the left of Preview.** The three actions read left to right
  in the order they are done in — Review, Preview, Publish — instead of putting
  the first step between the other two.

## 0.123.0

### Minor Changes

- [#613](https://github.com/valbuild/val/pull/613) [`c5e7dfd`](https://github.com/valbuild/val/commit/c5e7dfd12aa1371195be642e1c2fb72b6f3e3ce2) Thanks [@freekh](https://github.com/freekh)! - Val's MCP endpoint moves to its own package, and can now upload images

  Everything that serves Val's content tools over MCP — the tool registry, the
  write path behind it, the request guards and the access-token verification —
  now lives in **`@valbuild/mcp`** instead of being split between
  `@valbuild/server` and `@valbuild/next`.

  **Nothing changes for an app that already mounts it.** `initValMcp` is still
  exported from `@valbuild/next/server` and behaves exactly as before; it is now a
  ten-line binding over `@valbuild/mcp`, supplying the Next version that
  `initHandlerOptions` asks for. A host that is not Next can call
  `initValMcp` from `@valbuild/mcp` directly.

  If you built your own host on `createValTools`, import it from `@valbuild/mcp`
  rather than `@valbuild/server`; the tool types moved with it.

  ## Image uploads

  An agent can now add an image, with a new `upload_image` tool. It takes a path
  to a file on the machine your app runs on, or the image inline as base64, and
  puts it in an `s.image()` field or an `s.images()` gallery.

  Uploads are converted **only where the Studio would convert them**: `encode` is
  off unless the schema asks for it (`s.image({ encode: { type: "webp" } })`), and
  when it does, which images are converted, how far they are scaled and when the
  original wins are the same decisions the browser makes — the same code, now
  shared. An upload to a schema without `encode` is stored exactly as it arrived,
  whatever its size.

  One thing the tool does that the Studio does not: it refuses an image the
  schema's `accept` does not cover, checked on the bytes that would actually be
  stored. The Studio does not need to — its file picker carries `accept` — and
  validation reports a mismatch as server-repairable, so nothing downstream would
  stop it. An agent has no picker. Note the ordering:
  `s.image({ accept: "image/webp", encode: { type: "webp" } })` still takes a PNG,
  because the conversion happens first and it is the result that is checked.

  It is the one tool you construct yourself, because it needs an image library
  and `sharp` ships a compiled binary per platform. Val does not put one in every
  project that installs it, so you decide:

  ```sh
  npm install sharp
  ```

  ```ts
  import sharp from "sharp";
  import { createValImageTools } from "@valbuild/mcp";
  import { sharpImageProcessor } from "@valbuild/mcp/sharp";

  const { valMcpAuthorize, valMcpTools } = initValMcp(valModules, config, {
    extraTools: createValImageTools(sharpImageProcessor(sharp)),
  });
  ```

  Leave `extraTools` out and everything else works as before — the agent can read,
  validate and edit content, it just cannot add an image. `sharp` is passed in
  rather than imported, so you can supply another encoder: `ValImageProcessor` is
  two functions, `read` and `encode`.

  Remotely stored images work too — `s.image().remote()` and
  `s.images({ remote: true })` — and they need nothing extra from the MCP client.
  Adding one does not upload anything to Val's content host: the bytes go into the
  patch store like any other unpublished change, and the push to
  `remote.val.build` happens when you publish, exactly as it does for an image
  added through the Studio. All the tool has to do first is ask the project which
  bucket to name in the ref, and the credential for that is the one your app
  already has — its API key when it has one, and in local development the
  `val login` token in your project, the same one `val validate --fix` uses. If
  you have not logged in, it says so and writes nothing.

  ## `npm create @valbuild` asks

  The starter template now ships the MCP endpoint, and `npm create @valbuild`
  asks whether you want it — and, if you do, whether agents should be able to
  upload images, saying that this adds `sharp`. Both default to yes, and both can
  be answered up front for a scripted setup:

  ```sh
  pnpm create @valbuild my-app --mcp --no-image-uploads
  ```

### Patch Changes

- [#620](https://github.com/valbuild/val/pull/620) [`53f670c`](https://github.com/valbuild/val/commit/53f670c0cf2d7a03a6d068c78b7874ce77652c2a) Thanks [@freekh](https://github.com/freekh)! - MCP: `search_content` — full-text search across the project's content, unpublished changes included.

  The same index the Studio's search box uses, moved into `@valbuild/shared` so both run it, and built fresh on every call. That was the part that looked expensive and is not: indexing `valbuild/web`, a real production site of 20 modules and 206 KB of source, takes 162 ms, and it scales linearly from there — the 10 s default deadline is not reached until roughly 13 MB of content. Loading the modules costs more than indexing them, and every tool call already pays that.

  That ratio between building the index and querying it — 162 ms against 0.2 ms — is why `queries` is a list. Everything expensive happens before the first query runs, so up to 20 of them are answered from a single pass, separately, so a caller can tell which of its guesses found the thing. A bare string still works as one query.

  It returns source paths, so `get_source` reads what it finds. The rest of the arguments narrow or bound the work:

  - `include` / `exclude` — module file path globs, e.g. `["/content/blogs/**"]`. `exclude` is applied after `include`.
  - `limit` — per query, defaulting to 100. A model filters a long list more cheaply than it asks again.
  - `timeoutMs` — stop indexing and answer with what has been indexed so far. The result then carries `timedOut`, the paths of the modules that were not reached, and a hint pointing at `include`.

  Every answer says what it actually searched (`searched: { modules, of }`), so each query's `total` can be read as a count over those modules rather than over the project. Modules you excluded are not reported as omissions — an omission always means the deadline, never your filter.

  `performSearch` now counts all the matches rather than the page it returns, which the Studio's result count gets too: FlexSearch stops as soon as it has the ids it was asked for, so a total taken from a page-sized search was only ever the page size again.

## 0.122.0

### Minor Changes

- [#563](https://github.com/valbuild/val/pull/563) [`be32261`](https://github.com/valbuild/val/commit/be32261af19db8018bc37b180d903416018c0b79) Thanks [@freekh](https://github.com/freekh)! - See how a module looked at any past commit, and restore from it by pointing at it

  Val could publish edits but never look back. Now every commit is a durable
  record you can open, and any part of it can be put back.

  **Open a commit and the Studio splits in two.** The left half is the Studio
  itself — same navigation, same fields, same everything, because it _is_ the
  editor rather than a copy of it. The right half shows the project as that commit
  left it. On a phone the two become one pane and a toggle.

  **Restoring is directed: you point at the old value, then at where it goes.**
  Val does not try to work out which of today's fields corresponds to which of the
  commit's. It cannot be sure — array items splice, schemas move — and a restore
  that guesses wrong writes into the wrong place and looks like it worked. Two
  picks leave nothing to guess. You can restore across paths, so last month's
  headline can become today's tagline.

  Before you click, every field on the "now" side says whether it can hold the
  value you picked, and a field that cannot explains why when you click it rather
  than doing nothing. A changed union is not itself a blocker: what matters is
  whether the value's own shape is still allowed, so a union that gained a case
  restores fine and one that lost the case you are restoring does not.

  Rich text can be restored but is marked "probably fits" rather than confirmed —
  comparing every mark and block against the options a schema allows is not done
  yet, and saying so is better than a confident answer we cannot back. It is
  checked properly the moment you commit to it: before anything is staged, the old
  value is checked against the field it is going into, and a value that cannot be
  that field is refused with the reason. A value that is the right shape but
  breaks a rule about its content — a name too short for its `minLength` — is
  staged and then held at publish, the same as if you had typed it, because a
  restore should not be stricter than typing.

  **A whole module can be put back on its own**, from a commit that changed
  several, without reverting the rest of the commit.

  **Restores are staged, not applied.** They land in pending changes, are reviewed
  beside every other edit, and go out with the next publish. There is also "put
  everything back", for when a whole publish was the mistake.

  To make this possible, publishing now records each changed module's data and the
  schema it was written against. Not the `.val.ts` — git already keeps that, but
  it is code, and turning code back into data means parsing it, which is
  best-effort and stops working as TypeScript, your runtime and Val move on. The
  schema is kept because a value on its own cannot be drawn: showing a module as it
  was at a commit whose schema has since changed needs _that commit's_ schema, and
  nothing in your current checkout has it.

  Things it will not pretend about: a module the commit did not touch says so
  rather than showing today's value; a module saved by a different version of Val
  says the version differs and that nothing is lost; a commit made before Val
  started recording history disables restore with the reason next to it. Images
  and files are restored by re-uploading them, since the bytes at an old commit
  may no longer be on your branch.

  History requires the Val content service. In filesystem mode it reports
  `not-supported-in-fs-mode` rather than faking it from git, which has the files
  but not which of a commit's changes were one editor's work.

### Patch Changes

- [#597](https://github.com/valbuild/val/pull/597) [`1c8b7fd`](https://github.com/valbuild/val/commit/1c8b7fda1e84cd8bd32a03a85d2789598b98c3fb) Thanks [@freekh](https://github.com/freekh)! - Studio: a calmer light mode.

  Light mode was built on full white. Panels, the rail, the bars and every field
  surface were `#ffffff`, and the canvas behind them sat 4% below that — so the
  Studio filled the viewport with one bright sheet, and the floating layout had
  almost no light to distinguish its layers with.

  Every neutral surface now sits one step down the ramp: floating chrome and
  fields at `#fcfcfc`, the canvas at `#f4f4f5`, raised and hover fills at a new
  `#eeeef0`. Nothing large is pure white any more. The luminance gap between a
  panel and the canvas roughly doubles, so panels read as floating rather than as
  part of the page while the chrome gives off noticeably less light.

  The panel hairline and muted text came down a nudge with the surfaces, because
  on a softer background the old values read washed out rather than quiet. Every
  foreground/background pair the chrome renders still meets WCAG AA, and with
  more headroom than before — `contrast.test.ts` holds that.

  Dark mode is unchanged.

## 0.121.0

### Minor Changes

- [#464](https://github.com/valbuild/val/pull/464) [`2bcc6fd`](https://github.com/valbuild/val/commit/2bcc6fdff8d668123e07e3c5e81ac6fa1436e47b) Thanks [@freekh](https://github.com/freekh)! - Add staging and unstaging of pending changes, so one person can publish a small fix without shipping somebody else's unfinished work.

  A **patch group** is the set of patches one user has chosen to publish. It is not a patch _set_: a patch set is computed from the schema and says which patches must move together, while a patch group is curated and says which ones you want live.

  A group holds its owner's own work plus whatever the closure entangled with it — not everything pending. **So Publish changes meaning on a shared branch: it ships your changes and what they depend on, instead of everything anybody has pending.** That is the feature. Unstaging goes further: hold one of your own changes back and it leaves both your preview and your publish, while still existing for everyone else.

  The rule relating the two is that for every group and every patch set, the group's members within that patch set must form a prefix in patch-chain order. Staging a change therefore pulls in whatever preceded it in the same patch set; unstaging drops whatever was built on top of it. The compare view names what a toggle moves, and whose it is, rather than quietly enlarging or shrinking a publish.

  Editing inside a region you are holding back is allowed, and the patches you were holding are loaded back in rather than the edit being refused. An earlier design made such a region read-only until it was staged again, because an author picks an array index while looking at their own view — so re-staging patches afterwards can shift the content under the path they just chose, and their edit lands on the wrong element cleanly, with every invariant intact and only the content wrong. That guard is not what ships. It is a rare shape in practice, since two people's edits mostly land in different routes, and refusing an edit for a reason the author cannot see is a worse everyday experience than the case it prevents. Instead the real result is shown immediately: the widened set is what the editor renders and what the compare view lists.

  Also fixes a pre-existing bug in patch set grouping: patch set paths were compared with a raw string prefix test, and nothing terminates a path segment, so `?foobar/title` matched `?foo`. Deleting record key `foo` and retitling record key `foobar` were treated as one inseparable change. Previously that over-grouped two unrelated edits in the review screen; with staging it would have meant publishing a deletion nobody asked for.

  The `/patches` routes gain optional patch group fields and `/patch-groups/~/patches` is new. This needs a content API that has patch groups. Filesystem mode keeps the group in the client, since it has a single author and already sends an explicit patch id list when publishing.

  When a save pulls other people's changes in, you are told: a toast names how many and whose. There is no undo, because your edit was written against the view those changes produce and now depends on them — the compare view shows the widened set.

  Two other things keep a session honest about a shared branch. `/stat` now says which pending changes have already been published, so another author's publish stops looking pending in your Studio the moment it lands rather than when the site redeploys. And Publish refuses, without writing anything, if somebody published while you were reviewing — the review screen you acted on described a branch that has since moved.

  Two things this does **not** do yet, both of which need the group annotation to refresh on its own rather than only inside a fetch for missing patch ids:

  - a stage or unstage in one tab does not reach another tab;
  - if persisting a stage fails, the local view keeps it until the page is reloaded.

  `docs/independent-publish/DESIGN.md` describes the model and lists what is still a judgement call.

- [#605](https://github.com/valbuild/val/pull/605) [`6794d29`](https://github.com/valbuild/val/commit/6794d2980bc81284ab7f2cc667f01cc21c9e3a79) Thanks [@freekh](https://github.com/freekh)! - `s.settings()`: the project's settings, as content.

  A settings module is one per project, at the root of the content tree:

  ```typescript
  // settings.val.ts
  export default c.define("/settings.val.ts", s.settings(), {});
  ```

  Register it in `val.modules.ts` like any other module, and it shows up in the
  Studio under the cog at the foot of the left rail. Everything in it is content:
  it is edited as a draft, it appears in the publish diff, and it is the same for
  everyone working on the project.

  Every key is optional, at every level, so `{}` is a complete settings module —
  and stays one as sections are added. What it holds today is the assistant:

  ```typescript
  export default c.define("/settings.val.ts", s.settings(), {
    assistant: {
      enabled: true,
      context: "A CMS for developers, run by a team of four in Oslo.",
      tone: "Plain and direct. British English, sentence case in headings.",
    },
  });
  ```

  `context` is background the assistant would otherwise guess at; `tone` is how it
  should write when it writes content. Both are sent with every message it makes.

  `enabled` decides whether editors have an assistant, and it has **three** states
  rather than two:

  - `true` — they do.
  - `false` — they do not, and every trace of it goes: no button in the top bar,
    no row in the quick actions, no panel, nothing sent.
  - unset — nobody has decided. The assistant is still **shown**, and asks to be
    turned on before it is used. Hiding an assistant nobody has decided about
    means nobody discovers it; quietly enabling one means a project starts sending
    its content to a model because it did not know to say no.

  A project with no settings module at all has an assistant, as before: there is
  nowhere to record a decision, and nowhere for the prompt to write the answer.

  **Breaking: `ai.chat` is gone from `val.config.ts`.** Whether the assistant is
  available is a decision about the project's content, made by the people who edit
  it, so it moved to settings — turning the chat on used to take a developer, a
  deploy and a code review of a boolean. Remove the whole block:

  ```diff
   const { s, c, val, config } = initVal({
  -  ai: {
  -    chat: {
  -      experimental: { enable: true },
  -      suggestions: ["Summarize", "Fix typos at this page"],
  -      title: "Ask me anything",
  -      description: "Val can answer questions about the content.",
  -    },
  -  },
   });
  ```

  `experimental.enable` becomes `assistant.enabled` in the settings module.
  `suggestions`, `title` and `description` are removed with nothing replacing
  them: the assistant now opens with its own copy. A project that had the chat
  enabled and wants it to stay on for everyone should write
  `assistant: { enabled: true }` — otherwise editors are offered it and asked.

  `ai.commitMessages` stays in `val.config.ts`, and is unaffected.

  Two settings modules, or one in a subdirectory, is a module error: the dev
  server refuses to serve sources, `npx val validate` reports it against the file,
  and the Studio says so rather than picking one.

### Patch Changes

- [#609](https://github.com/valbuild/val/pull/609) [`105479b`](https://github.com/valbuild/val/commit/105479b84a08846f1fe5971916f6a54275198d12) Thanks [@freekh](https://github.com/freekh)! - Studio: the focus ring on a dropdown's search field now runs the full width of the box.

  A ring is a `box-shadow`, so it is drawn around whatever element carries it — and the search input is not the search field you see. It starts after the magnifier icon and stops short of the row's padding, so the ring was a rectangle floating inside the popover with a gap down each side. It is on the row now, edge to edge, with its top corners following the box's own radius.

- [#595](https://github.com/valbuild/val/pull/595) [`55ec736`](https://github.com/valbuild/val/commit/55ec73651394908b6f440e360d181b95a91c0a93) Thanks [@freekh](https://github.com/freekh)! - Show your own name on the changes you have just made.

  In a hosted project, a change made in the Studio showed up under "Unknown
  author" as soon as it was made, next to earlier changes that were correctly
  attributed. Reloading the page fixed it, which is what made it look arbitrary:
  whether a change had an author depended on whether it had been fetched from the
  server or made in the tab you were looking at.

  A patch created in the browser carried no author at all. The server stamps one
  from your session when the patch is saved, but the Studio never re-fetches a
  patch it made itself, so nothing in the tab ever learned who wrote it — the
  change history, the author avatars on a field and the review screen all grouped
  it under an author they could not name.

  Such a patch is now stamped with the current profile as it is created, which is
  the same author the server records for it.

- [#604](https://github.com/valbuild/val/pull/604) [`2db27d5`](https://github.com/valbuild/val/commit/2db27d555441bee2dd31817acc8c92b7b718ee55) Thanks [@freekh](https://github.com/freekh)! - Studio: duplicate a page, publish feedback on a phone, and a batch of visual fixes.

  **Duplicate a page.** A page can be copied to a new URL from two places: the
  Copy button beside its title, and a Copy button on its row in the Pages panel.
  Both open the same route form the New page and Change URL controls use,
  prefilled with the page's own URL, so the usual answer is one segment away — and
  both go through one `copy` patch op, so the copy is the page rather than
  somebody's second idea of what a page contains. Media comes along by reference:
  duplicating a page with a gallery on it does not re-upload the gallery.

  **Publishing from a phone says something.** The mobile bottom bar takes the row
  the status bar would have had, so the deploy feed lived only inside the settings
  sheet: the Publish button went back to "Publish" and that was the whole of the
  feedback, with no way to tell a push that had landed from one that never went
  out. The list now appears above the bottom bar when a publish goes out, and
  closes itself once everything is live.

  **Review is always in the quick actions.** It appeared only when something was
  pending, which left "is anything of mine still unpublished?" unanswerable on a
  phone — an empty row of quick actions looks the same as one that has not loaded.

  **The compare view fits on a phone.** One long line used to scroll the whole
  review sideways, and a long value pushed everything after it off the bottom.
  Each compare box now scrolls its own content, and a read-only value in a dense
  row is text rather than a disabled input — so a line longer than the box wraps
  instead of being clipped at the right edge with no way to reach the rest.

  **Author pictures show up everywhere they should.** The Studio had five ways to
  draw a person, and the one in the top bar, the rail and the account panel drew
  initials only — so the same author looked like two different people depending on
  which surface you were on. There is one now, and it shows the profile picture
  wherever there is one, falling back to initials.

  Also:

  - The AI chat keeps the caret in the composer when an answer completes. The
    composer is made non-editable while the assistant is answering, which drops
    the focus, and nothing put it back — so every follow-up question started with
    a click.
  - A long tool name in the AI chat's tools row no longer pushes the row off to
    the right. Radix's scroll areas size their content as a table, which makes
    `truncate` grow the row to the full untruncated width instead of clipping it.
  - A focused combobox no longer draws its highlight outside itself. The focus
    ring is painted outside the border box, so on a full-width trigger — and on
    the search input inside the dropdown — it landed on the enclosing field and
    was clipped or drawn over the box's own border.
  - The deployments list no longer pops open for a publish that has been serving
    the site for more than ten minutes. It opens for a commit it has not seen
    before, which could not tell a publish that just happened from one that
    finished before the tab existed.

## 0.120.4

### Patch Changes

- [#599](https://github.com/valbuild/val/pull/599) [`6df3cae`](https://github.com/valbuild/val/commit/6df3caec1cc043a07b532d3174583b8218d4871d) Thanks [@freekh](https://github.com/freekh)! - Add a referenced entry from a `s.keyOf()` field

  A `keyOf` field can now create the entry it is about to point at. Where the
  author you want is not in the authors record yet, name them here: the entry is
  added to the referenced record, the field points at it, and you are taken to the
  new entry to fill it in — instead of leaving the page you were editing to create
  it and coming back to link it.

  - Two ways in, as reference fields normally have: **New entry** at the foot of
    the dropdown, and a **+** beside it for when you have not opened the dropdown.
  - The key you searched for is what the new entry is named, and the option stays
    offered when the search matches nothing — which is how you got there.
  - The key box says what a key is here, from the record's `key` description (or
    the field's own).
  - A key that already exists is refused rather than overwriting that entry.
  - Where the field renders the entry inline, it stays put: the new entry's fields
    are already on screen.
  - Only for a record — an object's keys are its schema. A router record asks for
    the new key per route segment, the same form the sitemap's "Add page" uses.

## 0.120.3

### Patch Changes

- [#596](https://github.com/valbuild/val/pull/596) [`9b96184`](https://github.com/valbuild/val/commit/9b96184cf6ad6d52a714867fb1527eeec6c776f4) Thanks [@freekh](https://github.com/freekh)! - The AI model picker opens again, and shows even with one model on offer.

  Its menu was portalled to `document.body` — outside the shadow root the Studio
  renders in, where none of Val's styles reach it and nothing lifts it above the
  overlay. The menu did open; it was invisible behind the Studio, which reads as a
  trigger that does nothing. It now portals into the Studio's own container, like
  every other popup there.

  The picker also used to hide itself unless there were at least two models, so an
  account with one reachable model had nothing telling it which model was
  answering. It now renders whenever there is a model at all, and only disappears
  when there are none — which means AI is off, not that there is no choice.

  `DropdownMenuContent` now renders inline instead of portalling when it is given
  no container — the posture `TooltipContent` already took — so this cannot
  silently happen again: a clipped menu can be recovered from, an invisible one
  cannot.

- [#600](https://github.com/valbuild/val/pull/600) [`1a2484a`](https://github.com/valbuild/val/commit/1a2484a309679bd5e963d626466c2828f74d49f8) Thanks [@freekh](https://github.com/freekh)! - Fix dragging a list row on a phone, which picked the row up well below the
  finger and dropped it about three rows too far down.

  The card that follows your finger is positioned against the viewport, and on a
  phone the editor and the page ride on a track that was transformed even while it
  was standing still. A transformed box becomes the reference point for everything
  positioned that way inside it, so with the preview open the card was placed
  against a box already pushed down by the strip of switches — 132px of it. The
  same offset decided where the row landed, which is why the drop missed by
  roughly three positions.

  The track is now only transformed while it is actually moving between the
  editor and the page.

  Drag handles also declare `touch-action: none`, as dnd-kit asks them to. Without
  it a phone can decide mid-drag that your finger meant to scroll, and from that
  moment the drag and the list move at the same time. The rule had been written as
  an HTML attribute rather than as CSS, so it had never taken effect.

- [#601](https://github.com/valbuild/val/pull/601) [`71becc7`](https://github.com/valbuild/val/commit/71becc7e543432e4a57e36d54aaf803e9a447ffd) Thanks [@freekh](https://github.com/freekh)! - Fix the page going unclickable behind a stale selection box in the overlay's select mode.

  In select mode the overlay draws a box over whatever Val content the pointer is on, and that box is what turns a click into "edit this" — it sits above the page and stops the event. The box was only ever written when the pointer found tagged content, never cleared when it left, so it stayed parked over the last thing the pointer crossed. Everything under that rectangle stopped responding for as long as select mode was on: most visibly, a link there could not be followed.

## 0.120.0

### Minor Changes

- [#589](https://github.com/valbuild/val/pull/589) [`c2d3c0e`](https://github.com/valbuild/val/commit/c2d3c0e6c2010c0a94c725d9dbaa618998773e8a) Thanks [@freekh](https://github.com/freekh)! - **Breaking:** `s.richtext()` options are flat.

  The `style`, `block` and `inline` groups are gone — every option is a key of its
  own. The names are unchanged, so updating a schema is only a matter of removing
  the wrappers:

  ```ts
  // before
  s.richtext({
    style: { bold: true, italic: true },
    block: { h1: true, ul: true },
    inline: { a: true, img: s.image() },
  });

  // after
  s.richtext({
    bold: true,
    italic: true,
    h1: true,
    ul: true,
    a: true,
    img: s.image(),
  });
  ```

  The groups never carried any meaning the option names did not already have, and
  they cost something real: an option name and its `ValRichText` theme key were
  spelled differently (`block.h1` vs `theme.h1`), so the type that keeps a theme
  exhaustive had to restate all thirteen options by hand. It is now a mapped type
  over the options themselves — which also fixes an inconsistency in it: enabling
  links with a schema (`a: s.route()`) rather than `a: true` now requires an `a`
  key in the theme, the way `img` always has.

  `ValRichText` themes were already flat and are unchanged. The serialized schema
  that the server sends the Studio is flat too, so a project must not mix
  `@valbuild/*` versions across this release.

## 0.119.0

### Minor Changes

- [#587](https://github.com/valbuild/val/pull/587) [`84165f7`](https://github.com/valbuild/val/commit/84165f743eb5802da1e8079bbe98eafcb2cdcec8) Thanks [@freekh](https://github.com/freekh)! - The AI assistant's tool calls are now a row of their own above the answer,
  collapsed to a summary you can expand.

  They used to be listed inside the assistant's own bubble, one line per call, so
  a turn that read a schema, searched, read a source and wrote a patch pushed its
  answer off the bottom of the panel — the part you were waiting for was the part
  you had to scroll for. The row now says what is happening ("Reading content…"
  while it runs, "Used 5 tools" when it is done) and the list is behind a
  disclosure.

  While a call is in flight its label shimmers, so the row shows the turn is
  still working without a spinner to stare at. It marks a call as pending, not as
  healthy: a stalled call stays pending, and goes on shimmering until the turn
  times out.

  `ask_user_question` cards stay outside the collapsible and always visible: the
  turn is blocked until one is answered, and hiding it leaves a session that has
  visibly stopped with nothing on screen saying why.

## 0.118.0

### Minor Changes

- [#574](https://github.com/valbuild/val/pull/574) [`198ba8b`](https://github.com/valbuild/val/commit/198ba8bd8e6c921660e97f5cd26fb17f2d5f3f95) Thanks [@freekh](https://github.com/freekh)! - The assistant lets you pick which model answers, from the models your key can
  actually reach.

  The content server now asks each provider what a key may use and reports the
  answer; the Studio offers exactly that, beside the composer. Which model to use
  is a per-message decision — something cheap for a typo, something strong for a
  hard question — so the control sits where the message is written rather than in
  a settings panel.

  The choice is remembered per browser and re-checked against what is on offer
  each time the assistant starts, so a model an account has lost access to is
  quietly replaced instead of being sent and refused.

  A content server that does not report models, or could not reach a provider,
  leaves the built-in catalog as the fallback, filtered to reachable providers.

### Patch Changes

- [#574](https://github.com/valbuild/val/pull/574) [`198ba8b`](https://github.com/valbuild/val/commit/198ba8bd8e6c921660e97f5cd26fb17f2d5f3f95) Thanks [@freekh](https://github.com/freekh)! - AI errors can now show what the provider actually said.

  The content server sends an optional `details` with a failed turn — provider,
  status, error type, request id and the provider's verbatim message — and the
  assistant puts it behind a "Details" disclosure. Closed by default, because it
  is for whoever is going to act on it; findable without a server log, which is
  the point.

- [#584](https://github.com/valbuild/val/pull/584) [`fe6a398`](https://github.com/valbuild/val/commit/fe6a3981691394e6f34d4d80ec17febd356a98cc) Thanks [@freekh](https://github.com/freekh)! - Fix `useCurrentAuthorId` throwing outside a `ValProvider`, which broke every render of the review screen in isolation.

## 0.117.1

### Patch Changes

- [#583](https://github.com/valbuild/val/pull/583) [`0ae7bac`](https://github.com/valbuild/val/commit/0ae7bac8a186460bc2b31f2ded89b00027bafb55) Thanks [@freekh](https://github.com/freekh)! - The Studio now links out to the project in Val Build.

  Val edits content; everything else about a project — who can edit it, its API
  keys, its versions, its subscription — lives at
  [admin.val.build](https://admin.val.build), and there was no way to get from
  one to the other. You had to know the URL, or find the project again from the
  front page.

  Two ways there now:

  - **The project name in the top bar is a link.** It opens the project's own
    page in Val Build, in a new tab, since leaving the Studio would mean leaving
    whatever is being edited in it.
  - **Settings has a Project section**, with **Administer project** — the same
    page — and **Manage members**, which opens the organisation's member list.

  Both hang off `project` in `val.config`, which is `"<org>/<project>"`. A
  project that has not been connected to Val Build — no `project`, or one that is
  not in that form — has no page to open, so the name stays a plain label and the
  Settings section is not shown at all, rather than offering a link that lands on
  a sign-in for an organisation you may not be in.

## 0.117.0

### Patch Changes

- [#579](https://github.com/valbuild/val/pull/579) [`b2812ae`](https://github.com/valbuild/val/commit/b2812ae4ee03e005ecead3365f49c625e536f94d) Thanks [@freekh](https://github.com/freekh)! - Every release now ships a changelog. Each package's `CHANGELOG.md` records what
  changed under the version that shipped it — with a link to the pull request, the
  commit and the author — and the same entry becomes the body of the GitHub
  Release for the tag. The file is included in the npm tarball, so it is also
  readable from an installed copy.

  Up to now those changelogs were generated empty, and the GitHub Releases with
  them, so there was no record of what any given version contained. Releases from
  this one on have one; earlier versions stay blank.
