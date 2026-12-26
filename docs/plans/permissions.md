# Roles and permissions

> **Status: in progress.** Built: the `access` settings section with its
> validation and `resolveAccess` (slice 1); `.hidden({ unless })` /
> `.readonly({ unless })` on every schema and `collectPermissions` (slice 2);
> and the Studio (slice 3, below). Requesting access is built too, with
> valbuild/home, which keeps the requests so the Studio can show and answer
> them. Not built yet: the validation warnings, which wait for
> `docs/plans/validation-warnings.md`.

## What slice 3 built, and where it differs from this plan

Read this before the rest: the plan below is what was decided, and these are
the places where building it decided something more.

- **Fields read the schema as the person sees it.** The schema hooks hand out
  `schemaAsSeenBy(schema, access, where)` (`packages/core/src/access/`), with
  `hidden` and `readonly` already decided, so every existing reader of the two
  flags is right without knowing access exists. A restriction from a
  permission is copied down to everything inside it, which is "the restricted
  ancestor wins" implemented once.
- **Hidden from you is read-only for you**, and so is everything inside it.
  The plan says a hidden container is "drawn only as far as it takes to reach
  the patched field"; it is drawn whole instead, read-only, because the field
  list cannot draw part of a container. The same rule makes a deep link to a
  hidden field open read-only rather than blank.
- **Writing where you are is a restriction from the root.** Without
  `val:main:write` on the site, or `val:proposal:write` in a proposal, every
  module is read-only as if its root said `.readonly({ unless })`; the settings
  module takes `val:settings:write` in either place, and leaves the nav without
  `val:settings:read`. So the canvas and the assistant follow it too.
- **"A contributor on main can type" became a note above the page**, with
  **Start a proposal** (`PageAccessNote`). Letting the first keystroke open a
  proposal would have meant fields that accept input they then refuse.
- **Locale scope is applied to the page that is open**, through the same
  `localeScopeAt` the shell uses: a page in a language you read is read-only, a
  page in one you cannot read says so. Text edited on the canvas and the
  assistant's writes are asked path by path instead (`localeWriteCheck`), so
  neither writes into another language. Rows of other languages inside one
  page are not yet scoped one by one, so a page that holds every language at
  once (a record keyed by language) is read-only at its root: its entries are
  opened, and written, one language at a time.
- **Access is not decided until it is known.** Until `/stat` names the person,
  `/profiles` answers and the published settings are read, the Studio is
  unrestricted and says it is not `settled`; nothing that acts on access
  (marking a request granted) believes it before then.
- **A field's own restriction adds to where-you-are's**, rather than replacing
  it: a price locked to `finance` on a page you cannot write on the site
  needs both, the lock names the first and the page's note the second.
- **Staged content is revealed** in object and settings fields, in a block
  list's inline rows, and in inline array and record items hidden whole.
- **"Why you can't change this" is a lock beside the label** of a field
  read-only because of a permission, naming the permission and who can give it.
  A plain `.readonly()` keeps its look.
- **Set up access** writes a starting point rather than an empty section,
  which the lockout guard would refuse: the person setting it up is the admin,
  and Everyone keeps everything but changing settings. In local development,
  where nobody is signed in, Everyone is the admin. A section that says
  nothing (`{}`) is offered the same button, not an empty editor.
- **The code-mode card's third variant offers Request code mode**, which
  sends the access request below.

Who may do what in the Studio, declared as data in the settings module.

## What this is for, and what it is not

**This is a conscience mechanism, not a security boundary.** It exists so that
an editor finds it harder to do something they were not meant to do — change the
wrong page, type into the wrong locale, publish a section that is not theirs.
It is not a defence against someone who wants to get past it.

Everything below is enforced in the Studio only. No source is redacted on the
way to the browser, and no patch is rejected on the way back. Anyone who can
reach the Studio can already reach `PUT /patches`, and `examples/next/val.modules.ts`
has said as much about `hidden()` and `readonly()` since before any of this.

Three consequences follow, and they are the reason the framing is stated first:

1. **Nothing may be named as though it were security.** `hidden` and `readonly`
   describe presentation and both stay honest. Nothing gets called `secret`,
   `private`, `confidential` or `denied` — and the settings section is `access`,
   not `permissions`, for the same reason: it is the most visible name in the
   design, it is what the Studio panel is called, and "permissions" reads as a
   promise this does not make. The word survives for the unit inside it — a
   permission to take an action — where it is accurate.
2. **The staged-content rule below would be a bug in a security model.** It is
   correct here. If this ever becomes a real boundary, that rule is the first
   thing to revisit.
3. **The messages are explanatory, not refusals.** "This page is in French, and
   you work on Norwegian" — not "Forbidden".

## Vocabulary

Three words that get used interchangeably and should not be.

|                | Answers                 | Attached to           |
| -------------- | ----------------------- | --------------------- |
| **Permission** | May this action happen? | a role                |
| **Role**       | Who is this person?     | a member              |
| **Scope**      | Over which content?     | a member's assignment |

A permission is the unit that gets **checked**. A role is the unit that gets
**assigned** — a named bundle, so an admin assigns two things instead of forty
and a policy change is one edit. Scope is the extent: which locales, and later
which modules.

The OAuth sense of "scope" — the subset of a person's authority delegated to a
token — is deliberately not used. It is the right word for MCP access tokens if
they ever carry a subset, and this codebase has already spent it on extent
(`PreviewScope`), which is the sense used here.

**Schemas name permissions. Never roles, never emails.** A schema annotation is
code, reviewed and deployed; a role membership is data edited in the Studio on a
Friday afternoon. Putting a role name in a `.val.ts` means renaming a role in a
UI silently changes what a content file means.

## The settings section

```ts
export default c.define("/settings.val.ts", s.settings(), {
  access: {
    roles: {
      editor: ["val:main:write", "val:assistant:use"],
      publisher: ["val:main:write", "val:publish"],
      translator: ["val:main:write", "val:assistant:use"],
      admin: ["val:settings:read", "val:settings:write"],
    },
    members: {
      usr_7f3a91: { roles: ["publisher", "admin"] },
      "ola@company.com": {
        roles: ["translator"],
        locales: { "en-US": "read", "nb-NO": "write", "fr-FR": null },
      },
    },
    default: ["editor"],
  },
});
```

- `roles` — a record of role name to permission strings. A bare array: a role
  needs no other fields, and the Studio derives its label from the key with
  `fixCapitalization`, the way it already does elsewhere.
- `members` — keyed by profile id or email. Always an object: `roles`, and
  `locales` when the member is scoped. Both are optional.
- `default` — roles every user gets, **union**ed with whatever their own entry
  grants. Not a fallback for unlisted users: listing someone must never take
  something away, or `members: { boss: { roles: ["publisher"] } }` over
  `default: ["editor"]` silently means the boss cannot edit.

A record rather than a list of `{ email, roles }` objects for three reasons:
each member is a stable patch path, so two admins editing different people do
not collide and the review view names the person rather than `members[2]`;
duplicates cannot be expressed; and it is the same shape as `roles`.

**A member is always an object**, `{ roles: ["publisher"] }` even when it is not
scoped. A bare array for the common case and an object for the scoped one would
read better by hand, but Val's schemas cannot say "an array or an object": their
unions are tagged unions of objects (`s.discriminatedUnion`) and enums of
strings. Adding untagged unions to the schema system is far more than this
feature should carry, and the Access panel writes the object either way, so the
cost falls only on whoever edits the file by hand.

### Roles are flat sets

A role grants exactly the permissions it lists. Roles do not nest, rank or
inherit: `publisher` is not "editor plus more", and an `admin` without
`val:main:write` cannot edit content. Holding several roles is the union of them,
with no tiebreak, because there is nothing to break a tie between.

A hierarchy has to place every permission on one ladder, and permissions a
project invents are rarely on one — `finance` is neither above nor below
`publisher`, it is a different job. It would also hand out permissions by rank
rather than by intent: the publisher of the pricing page would get
`pricing:edit` for being senior, which is exactly the accident this exists to
prevent.

The cost is repetition, and `default` is what pays it: **put the baseline in
`default`, and write each role as the short list of what it adds.**

```ts
roles: {
  editor: ["val:main:write", "val:assistant:use"],
  publisher: ["val:publish"],
  finance: ["pricing:edit"],
},
default: ["editor"],
```

There is deliberately no `"*"`. A wildcard would silently include permissions
invented later, which defeats naming them.

### Prefer profile ids over emails

**A member key may be a profile id or an email, and the Studio writes ids.**

The settings module is content, and content reaches the browser: `val.modules.ts`
registers each module as `{ def: () => import("./x.val") }`, and
`ValModulesClient` — a `"use client"` component in the root layout — puts that
registry on `window.__VAL_MODULES__`. The closures are in the initial bundle;
the module bodies are separate chunks fetched when the Studio opens. So a member
list is not page weight, but it IS an unauthenticated static asset, and it is in
git besides. A list of employee email addresses does not belong there.

There is no way around shipping it: the Access panel has to render the member
list in the browser, and under UI-only enforcement there is nothing to gate that
on. Ids make what ships harmless — opaque strings and role names.

The identifier already exists and is already resolved for display:

- `profileId`, typed `AuthorId` (`ValOps.ts:219`) — the same brand patches carry
  as `author`.
- `useCurrentAuthorId()` returns it for the current user (`ValProvider.tsx:2384`).
- `useProfilesByAuthorId()` maps it to a name and avatar from `/profiles`, which
  is how the review UI already names patch authors. `/profiles` is authenticated,
  so names never enter a chunk.

Emails stay legal because an id is unknowable until the person has logged in:
bootstrapping "give erik@ admin" in a hand-written `.val.ts` needs one. Two rules
follow — if a person matches both an id entry and an email entry the grants
**union**, and the Studio warns, since `/profiles` gives it the email for the id;
and an id that resolves to no profile is a warning, never an error, because
resolving it needs a network call the CLI may not be able to make.

**The Studio offers to convert an email entry, it never does it by itself.** When
the person behind `"erik@company.com"` has a profile, the Access panel shows the
row with their name and avatar, a note that it is stored by email, and a one-click
"store as profile id". Rewriting it automatically on first login would be a write
to the settings module that nobody asked for and that has no author — and it
could only be made as someone holding `val:settings:write` anyway. The cost is that
emails stay in the file until someone clicks.

**The people picker lists project members only.** Its list comes from
`/profiles`, which knows the people who have joined the project on val.build.
Everyone else is added by email. So email entries are not only a bootstrapping
step: they are how anyone who has not yet joined gets access, and a real project
will always have a few.

### Built-in permissions

```ts
export type ValPermission =
  | "val:proposal:write" // create proposals, and edit in them
  | "val:main:write" // edit main directly — PUT /patches on the site
  | "val:proposal:merge" // merge a proposal into main
  | "val:publish" // ship main's pending changes — POST /save
  | "val:assistant:use" // the assistant — costs money, sends content to a model
  | "val:assistant:code-mode" // the assistant changes the project's code
  | "val:settings:read" // the Settings section appears at all
  | "val:settings:write"; // its fields are editable

/** A permission: one of Val's, or one a project invented for its schemas. */
export type Permission = ValPermission | (string & {});
```

Deliberately coarse. These say whether an action may happen at all; which
_fields_ are involved is the schema's business.

### Proposals and main

A **proposal** is its own branch, with its own pending changes, merged into main
the way a pull request is. Editing **on main** is editing the site's own pending
changes, which `val:publish` ships. So there are two kinds of writing, and they
are two levels of one thing rather than alternatives:

- **`val:proposal:write`** — create proposals and edit inside them. That is all
  it means: on main it gives no editing at all, and typing into a field there
  offers "Start a proposal" instead.
- **`val:main:write`** — edit main directly. It implies `val:proposal:write`:
  someone trusted with the live site may still want a proposal for a risky
  change.

They cannot be made mutually exclusive anyway. Roles are flat sets combined by
union, so a person holding one role from `default` and another from their own
entry has both, and nothing in the model could say "not both".

Shipping is two permissions, because it happens two ways: `val:publish` ships
main's pending changes, and `val:proposal:merge` merges a proposal. A team where
everything goes through review grants `val:proposal:write` to everyone,
`val:proposal:merge` to its leads, and `val:main:write` to nobody — main then
changes only by merging.

**Projects without proposals.** Managed projects and connected projects hosted
by Val have proposals, and code mode with them; only a connected project on its
**own hosting** (Vercel, Netlify) has none, deliberately, because a proposal is
served at an address only the platform serves (valbuild/home:
`server-side/src/db/dal/projects.ts`, `proposals AND (source_mode = 'managed' OR
hosting = 'val')`; `docs/features/proposals.md`, "Who gets them"). On own
hosting, `val:proposal:write` gives nothing to edit with, and someone who
holds only it has a read-only Studio. It does not fall back to `val:main:write`: a
permission that means something different depending on the project is one an
admin cannot reason about.

**Code mode always runs in a proposal**, even from the site: `</>` on the site
saves what is pending, then gets or makes the project's site-code proposal with
every change pending on the site in it, and opens it in code mode. So
`val:assistant:code-mode` implies `val:assistant:use` and `val:proposal:write`
— a role granted code mode alone would otherwise have no assistant to run it and
nowhere to run it.

Holding it is enough to open code mode anywhere, the site included, with no
further check. Opening it from the site moves every change pending on main into
the site-code proposal, other people's too — but it moves them into a proposal
rather than editing main, and a rule that made `</>` depend on where it was
pressed is one nobody would predict. Kept simple on purpose.

**"Publish selected"** ships part of main's pending changes, by making a
proposal of them and merging it. It needs `val:publish` and nothing more:
everything it ships was already on main.

### Built-ins carry a `val:` prefix

**Every permission Val defines starts with `val:`, and no project permission may.**
You can tell which kind a permission is wherever you read it — in a role, in a
schema, in a diff — without knowing the list:

```ts
roles: {
  editor: ["val:main:write", "val:assistant:use"],
  publisher: ["val:publish"],
  seo: ["seo:edit"], // the project's own
},
```

The stronger reason is forward compatibility. Without a reserved prefix, every
built-in Val adds later may already be a name some project uses: if a project's
schemas say `history:read` to mean something of their own, and Val then ships a
`history:read` of its own, upgrading Val silently changes what that project's
permission does. With the prefix, Val can add `val:history:read` and nothing a
project has written can ever be the same string. The cost is a longer string in
every role, once.

After the prefix, `val:publish` has no resource segment because it does not act
on a resource: one commit ships content and settings together, so a
`val:settings:publish` could not exist.

### Implications

**Val defines implications among its own built-ins, and never among project
permissions.**

- `val:settings:write` implies `val:settings:read`. A role with only
  `val:settings:write` would have editable fields in a panel that is not in its
  nav.
- `val:main:write` implies `val:proposal:write` (see Proposals and main).
- `val:assistant:code-mode` implies `val:assistant:use` and `val:proposal:write`.
- The discard controls follow writing and shipping (below).

There is no `content:read`. Reading content is not gated by any permission —
only narrowed, by `hidden` and by locale scope — so it would gate nothing the
session does not, and `val:publish` would have to imply it as well, which leaves it
distinguishing a viewer from `[]` and nothing else.

`seo:edit` implying `seo:read` is the developer's to say, in the schema (see the
schema API). Val knows what its own permissions mean; it does not know what a
project's mean.

### Discarding is not a permission

`DELETE /patches` has no permission of its own. **The discard controls follow
whoever may change or ship those pending changes**:

- **Inside a proposal**, `val:proposal:write` or `val:proposal:merge`.
- **On main**, `val:main:write` or `val:publish`.

Write, because adding to the pending changes and taking your own contribution
back out are one capability. Ship, because reviewing means being able to reject
as well as ship.

It was a sixth permission for a while, on the grounds that discard reaches other
people's unpublished work. Splitting it out creates a worse state than the one it
guards against. A role of `["val:main:write"]` alone is an editor who can make
pending changes and cannot undo them: the queue is theirs to fill and nobody's to
empty, and "edit the value back" leaves the junk patch in it. Worse, an invalid
patch blocks publish for the whole project and the remedy Val offers is to
discard it — `PatchErrorsDialog` has no other button (`PatchErrorsDialog.tsx:142`).
So the editor who most needs discard is the one who just made a mistake, and that
is precisely who the split disarmed.

If a project ever genuinely wants "may draft, may not withdraw", that is a review
workflow — drafts that need approval to retract — and not something a permission
flag can express honestly.

Not included, and each easy to add when someone asks: `content:read` (under
UI-only enforcement it would only mean "may open the Studio", which the session
already decides — and leaving it out makes a viewer role simply `[]`),
`history:read`, and draft-mode toggling.

## The schema API

```ts
s.object({
  title: s.string(),
  price: s.number().readonly({ unless: "pricing:edit" }),
  notes: s.string().hidden({ unless: ["hr:read", "finance:read"] }),
});
```

`unless` takes one permission or several; several means **any one is enough**.

**Val makes no inference between permission strings.** It does not know that
`seo:edit` implies `seo:read` — the names are the project's, and the `:` in them
is a convention, not a syntax Val reads. Where seeing and changing need different
audiences, the schema says so in both places:

```ts
s.object({ canonical: s.string(), noindex: s.boolean() })
  .hidden({ unless: ["seo:read", "seo:edit"] })
  .readonly({ unless: "seo:edit" });
```

Listing `seo:edit` in `hidden` as well is what makes "write includes read" true
for a permission the project invented. One permission for both is the common
case; split it only when there is a "can see, cannot change" audience.

The polarity is in the key rather than positional, because `hidden("editor")`
reads equally well as "hidden from editors" and "hidden from everyone except
editors", and picking wrong is silent.

There is deliberately no `when` / `hiddenFor` inverse. Deny-lists fail open — a
role invented later sees everything nobody thought to exclude it from — and
having both means every field's visibility is a set operation computed in the
reader's head.

Today's forms are untouched: `hidden()`, `hidden(false)`, `readonly()` all keep
their meaning.

**A restriction on an ancestor covers everything below it.** Walking from the
module root to a field, the field is hidden for you if it or any ancestor is
hidden for you, and read-only if it or any ancestor is read-only for you. A child
can add a restriction; it can never remove one. There is no way to surface
something from below.

```ts
s.object({
  canonical: s.string(),
  metaDescription: s.string().hidden(false), // still hidden: `seo` is
}).hidden({ unless: "seo:edit" });
```

A developer who wants part of a section visible restricts the fields, not the
section:

```ts
const seoOnly = { unless: "seo:edit" };

s.object({
  title: s.string(),
  body: s.richtext({}),
  seo: s.object({
    metaDescription: s.string().maxLength(160),
    canonical: s.string().nullable().hidden(seoOnly),
    noindex: s.boolean().hidden(seoOnly),
    structuredData: s.string().hidden(seoOnly),
  }),
});
```

**Access must not change the shape of the content.** Splitting `seo` into `seo`
and `seoAdvanced` would also work, but it moves `noindex` to a different path: every
page reading `page.seo.noindex` changes with it, and so does every existing
source, so adding a permission to an existing project would mean migrating
content. Annotating the fields leaves the data model exactly as it was. Split a
section only where the split is the natural shape anyway.

The cost is the inverse of the container form: a field added to `seo` later is
visible until someone annotates it, where a field added to a restricted container
is hidden from the start. A shared value like `seoOnly` keeps the annotations
from drifting apart, but it does not annotate the next field for you.

An object whose fields are all hidden for you is not drawn — an empty section is
noise, not information. That is presentation, not a rule about access: nothing
is shown that the schema hides.

Same for `readonly`: a locked section with one editable field is the locked
fields annotated, and the editable one left alone.

This is the simpler rule to hold in your head. Whether a field shows is decided by
reading up its path until something says no, and a restricted container means
what it looks like it means — nothing inside it can quietly opt out, so a reviewer
does not have to read every child to know what a `.hidden({ unless })` hides.

Chaining on one field is a different axis and keeps its meaning: each call
replaces the flag on the schema it returns, so `s.string().hidden().hidden(false)`
is visible. Last call wins on one field; any restricted ancestor wins down the
tree.

A `.hidden(false)` or `.readonly(false)` on a field whose ancestor is restricted
can never take effect. That is reported as a **warning** — it is dead, not
dangerous, and it almost always means the author expected the override this
rule does not have.

### Lists: who may add, and who may delete

`.readonly()` on a record or an array turns off adding, changing and deleting
together. `.allow()` says the first and the last apart:

```ts
s.record(video)
  .external("videos", "public")
  .allow({ add: "videos:add", delete: false });
s.array(step).allow({ add: false, delete: false }); // these, edited in place
```

Each of `add` and `delete` is `true` (everyone, and what leaving it out means),
`false` (nobody) or one permission (its holders). It is for content whose
entries are not Val's to control: a video in Mux, a plan the billing service
has customers on. `.readonly()` stays the way to turn all of it off.

What each of the Studio's actions is:

| Action                                 | Is                                     |
| -------------------------------------- | -------------------------------------- |
| New entry, new page, duplicate, upload | add                                    |
| Delete                                 | delete                                 |
| Rename a record's key (a page's URL)   | both: one entry goes and another comes |
| Reorder an array                       | a change, so `.readonly()`'s           |
| Clear a list that has entries (`null`) | delete                                 |
| Move an item to another list           | delete here, add there                 |
| Delete an entry that has a list in it  | the outer list's to say                |
| Switch a union to a variant without it | a change                               |

- **It is the list's own, and stops there.** Unlike `hidden` and `readonly` it
  is not inherited: a list inside an entry says its own. `.readonly()` on the
  list or above it still wins, since a read-only list takes nothing.
- **Chaining is per action, last call wins.** `.allow({ add: false })` then
  `.allow({ delete: false })` turns off both, and `true` puts one back.
- **It is resolved with the rest.** `schemaAsSeenBy` turns a permission the
  person does not hold into `false`, so a reader asks `mayAddEntries(schema)`,
  `mayDeleteEntries(schema)` or `mayRenameEntries(schema)` and never looks at a
  permission. What is not allowed is not offered, as in "Hide what a person
  cannot use" below.
- **A gallery is a record**, so an upload adds an entry, wherever it is made: a
  field that picks from a gallery one may not add to can still pick.
- **On the page, and by the assistant.** The canvas tells the page which lists
  of components take no more, lose none or, being read-only, are not reordered
  (`listLimits`), and the page leaves those controls out. The assistant writes patches of its own, so its writes
  are judged by what they do to each list (`refusedEntryChanges.ts`), and
  refused with the reason. The MCP server checks none of this, as it checks
  neither `hidden` nor `readonly`.
- **The adapter of an external record** has no `delete` with `delete: false`:
  the type refuses one, and so does binding it at startup. A removal that
  is already pending when the schema says so is not published, and says why. A permission still requires it, because someone holds
  it. `put` is required with `add: false` too: it saves changes as well as new
  entries, so there is no separate method to leave out.

**An item schema that is `.readonly()` does not make an entry "fill in once".**
A new entry of `s.array(item.readonly())` is read-only like the ones before it,
so it holds the empty value and nobody can fill it in from the Studio
(duplicating one copies what it holds). Making an exception for new entries
would need the Studio to remember which entries are new, and to say when they
stop being. To lock some fields of each entry, put `.readonly()` on those
fields; to keep exactly the entries there are, and edit them, use
`.allow({ add: false, delete: false })`.

## Resolution

A user's effective permissions are the union of the permissions of every role
they hold. Their roles are `default` plus whatever their own `members` entry
grants — matched on profile id or email, and unioned when both match.

Two rules that override everything above:

- **No `access` section, or an empty one: every user has every
  permission.** Existing projects are unchanged, and an empty section is not a
  statement that nobody may do anything.
- **Local (`fs`) mode: every permission.** There is no identity to resolve, and
  the developer owns the filesystem.

### Staged content is always visible

**If a path has an unpublished patch, it is shown — whatever `hidden` or the
locale scope says.** The same applies up the ancestor chain: a hidden object
containing a patched field must be reachable, so a path is visible if it or any
descendant is patched.

This is the rule that would be indefensible in a security model and is right
here. Publishing is not locale-gated and discarding throws away other
people's work, so an editor can ship and can destroy changes they cannot
otherwise see. Being unable to look at what you are about to publish is exactly
the mistake this feature exists to prevent.

**What staging surfaces is read-only.** Showing a field so you can see what you
are about to ship does not make it yours: `hidden({ unless })` meant "not your
field", and it still does. You can look at it and you can discard it — which
anyone who may write or publish can do — but not type into it. A hidden
container is drawn only as far as it takes to reach the patched field inside it,
and read-only too.

It is marked, discreetly: a quiet note on the field saying it is showing because
of an unpublished change, not a banner. A field can appear, be published, and
disappear again, and without the note that reads like a bug.

This is the only place a hidden container is ever drawn. The schema has no way
to surface something from inside one (see the schema API); the staged-content
rule is not the schema's decision but the pending queue's.

### Permissions are read from the published source

Settings are content, so a user can patch the access section. Resolving
against the patched source would let someone unlock their own Studio from an
unpublished draft. `/sources` already takes `exclude_patches`.

One consequence to keep in mind for the guards below: an edit to the access
section does not take effect until it is published. An admin who removes their
own access keeps working until someone publishes, and finds out afterwards.

That is the intended behaviour, not a side effect: **access changes take effect
on publish**, like any other content. Someone granted a role sees no difference
until it ships, and every message about an access edit says "when published".

It follows that access changes go live when _someone_ publishes, not when the
admin who made them does. Publishing is not gated by `val:settings:write`, and
settings ship in the same commit as content, so a publisher without access to the
panel ships an admin's changes — seeing them read-only in the review, under the
staged-content rule. That is how it has to be while publish is one commit for
everything.

### Editing the access section: one refusal and one warning

Editing access is the one edit that can take away the ability to make the next
one. Two guards, and the line between them is the same one that decides
error from warning:

> **Refuse when nothing in the Studio can undo it. Warn when someone else can.**

**Refuse: an edit that leaves nobody with `val:settings:write`.** The Studio will not
write the patch — not a dialog to confirm through, a refusal that says which edit
would do it. The state is recoverable (edit the `.val.ts` by hand, or open the
project locally, where every permission is granted), so this is not about an
unrecoverable project. It is about not turning an admin's afternoon into an
errand for a developer.

Computing "nobody" has three parts that are easy to get wrong:

- Resolve against the source **as the patch would leave it**, not as it is.
- `default` counts. If `default` grants `val:settings:write` then everyone has it and
  no member edit can be the last one — and conversely, **editing `default` is the
  dangerous edit**, because one field can remove it from everybody at once. A
  guard that only watches `members` misses the case that matters most.
- Union id and email entries first, so one person listed both ways counts once
  and removing one of their two entries is not read as removing the last admin.

The Studio is not the only way in, so the same condition is also a validation
**error** — that is the backstop for a hand-edited `.val.ts`, and it belongs on
the error side of the severity rule: it is contained in the settings module, and
whoever is looking at it can fix it.

**Warn: an edit that lowers your own permissions.** Diff your own effective set
before and after; if the edit would take anything away, say what. Losing your own
`val:settings:write` is the case worth naming in the message, but it is a warning
rather than a refusal for exactly one reason — another admin can put it back.

Deliberately not a refusal: stepping down from admin is a legitimate thing to do,
and the mistake it guards against is doing it by accident while editing a role
that happens to be yours.

## Locale scope

Depends on #608, which introduces the concept this reuses:

> A locale scope is a subtree governed by one locale. … `localeAt(path, snapshot)`
> is the one function that answers which locale governs a path, so the Studio,
> the server and the validation worker cannot disagree.

A locale-scoped check is therefore `localeAt(path)` compared against the
member's granted locales. No new resolver, and the three implementations cannot
drift.

```ts
usr_ola: {
  locales: { "en-US": "read", "nb-NO": "write", "fr-FR": null },
}
```

`locales` is a record keyed by locale, one **level** per language: `"write"`,
`"read"`, or `null` for neither. It is the same shape as `assistant.translation`
in the same settings module, and it reads the way the Access panel will show it —
each language, and what this person does in it.

A translator who cannot see the source language cannot translate, so Ola reads
English in order to write Norwegian. **Write includes read** by construction: a
language has one level, and `"write"` is the higher one, so there is nothing for a
write to contradict.

The level is a limit, not a grant. `"write"` means "where your `val:main:write`
applies" — it gives nothing to someone who holds no `val:main:write` from their
roles or `default`. That is why the values are levels rather than permission
lists: `"nb-NO": ["val:main:write"]` would read as a grant, would bring back a
`content:read` that exists nowhere else, and would make `"nb-NO": ["val:publish"]`
valid syntax for scoping something that is never scoped.

**The record is complete**, under #608's rule for any record with a declared key
set: every language in `locales.available` is present, and `null` means no
access. Adding a language to the project is therefore safe by default — #608's
`record:fill-keys` fix writes `"de-DE": null` into every scoped member, so nobody
quietly gains or loses anything, and the new language appears on each row as a
decision to make. The cost is that every scoped member lists every language; the
fix writes them, so nobody types them.

`roles` is optional in the object form. A member who is a translator by virtue of
`default` alone is just their `locales`.

**Locale scope narrows exactly one thing: where you can type.** Writing —
`val:main:write` and `val:proposal:write` alike — is checked against it; shipping
(`val:publish`, `val:proposal:merge`), the assistant and settings are not, and
none of them ever will be by this mechanism. That is worth stating as a rule
rather than leaving as an accident of which cases came up, because it is what
keeps the model small: a member has a permission set and, separately, a level
per language, and only writing consults them.

It also closes a question that looked open. Scope hangs off the member's entry
and so covers every role in it at once, which cannot say "Norwegian editor, and
also a global reviewer" — but since writing is the only thing scoped, the only
configuration that needs per-role scope is one person holding a write permission
at two different extents, and there the wider grant simply subsumes the
narrower. Member-level scope is enough.

### Discard is never locale-scoped

Every user sees every pending change, and anyone who may write or publish can
discard any of them, whatever their locales. This is deliberate, and it is not a
compromise:

- **A user legitimately holds patches outside their own locales.** Patches
  arrive in the same patch set as ones they did make; a settings change can
  narrow someone's locales after the fact. Their own queue would then contain
  work they could not clear.
- **Scoping it can orphan a patch.** A patch is deleted whole — `deletePatches`
  has no partial mode — so a patch spanning two locales needs someone who covers
  both, and a patch in a locale nobody currently holds could be discardable by
  nobody at all. A pending queue that cannot be emptied is a worse failure than
  an accidental discard.
- **Aggregate discards would have to lie.** "Discard all" and the per-module
  button cover patches in several locales at once. Scoped, they would silently
  mean "discard some", and the count on the button reached in a hurry is the
  last place to be approximate.

The accident this leaves open — discarding a colleague's work in a language you
do not work on — is handled where it belongs, at the moment of the action rather
than in settings: the confirm already names whose work would go
(`discardAuthorNames`, `ValShell.tsx:222`). That is the conscience mechanism
working at the right layer.

**Nothing anywhere grants a write without the matching read.** For locales that
holds by construction, since `"write"` is a level above `"read"`; for project
permissions the schema says it, by listing the write permission in `hidden`.

Defaults:

- `locales` absent — every locale, read and write. The member is unscoped.
- A language at `null` — not listed for this member at all.
- Content outside any locale scope — shared images, non-localized fields — is
  **readable and not writable** by a locale-scoped member. This is the
  translator semantic and the safe default; it may prove too strict for someone
  who works in two of three languages.

**Publish is not locale-gated.** One commit ships the whole pending set, and
splitting that is a bigger change than this is worth. The consequence is that a
Norwegian translator can publish English changes they cannot write — so the
publish confirm should say which locales are in the set, the way the discard
confirm already names whose work it would throw away.

Viewing within the readable set stays a user preference: #608's locale filter is
a filter, not a permission, and a deep link to a readable locale still opens it.
A link to a locale the member cannot read explains itself rather than 404ing.

## Validation

The universe of valid permissions is **every permission referenced by a schema,
plus the built-ins** — and the `val:` prefix belongs to the built-ins alone. There is no separate registry: a permission exists because
something checks it.

The check cannot live in `executeValidate` — the Studio validates one module at a
time against a deserialized schema on a worker thread, so the settings schema
never sees the other modules. It goes where `resolveSettingsModule` already
lives: a pure function in `@valbuild/core` over the whole schema map, called by
the Studio with `schemas.data` (as `useNavMenuData.ts` does) and by the server
from `validateSources(schemas, sources)`. One implementation, so the CLI and the
Studio cannot disagree.

### Which severity, and why it splits that way

Validation errors block publish, so severity is a question about **who can
clear the block**, not about how wrong the configuration is.

> An inconsistency **inside** the settings module is an error: whoever is
> looking at it can fix it, there and then. An inconsistency **between settings
> and code** is a warning: the person who broke it is not the person who can fix
> it, and blocking publish punishes the whole project for it.

Errors — self-contained, fixable in the file being edited:

- A member references a role that `roles` does not define.
- A role grants a `val:` permission Val does not define. It can never be valid:
  nothing outside Val may give a `val:` permission a meaning.
- A schema's `unless` names a `val:` permission Val does not define. Reported
  against the schema, for the same reason; it is code, and its author is the one
  who can fix it.
- A member's `locales` names a language not in `locales.available`, or a level
  other than `"read"`, `"write"` or `null`. (A language missing from it is the
  completeness error #608 already reports, with `record:fill-keys` as the fix.)

Warnings — one half of the statement lives in code:

- A role grants a permission nothing declares → _"`hr:raed` is not a permission.
  No schema requires it and it is not one of Val's own. Did you mean
  `hr:read`?"_
- A schema requires a permission no role grants → the field is restricted for
  everyone. A legitimate intermediate state between the annotation shipping and
  an admin granting the role.
- A member id resolves to no profile — that needs a network call the CLI may not
  be able to make.

The second warning is the one that decides it. Consider a developer deleting the
one field carrying `.hidden({ unless: "hr:read" })`: the permission stops
existing, every role granting it becomes invalid, and as an error that would
**block publishing project-wide** until an admin edits the roles — because
someone removed a field. Meanwhile the dangling grant is harmless: it is
permission to do a thing nothing checks.

**Sequencing.** Warnings do not exist yet — `docs/plans/validation-warnings.md`
is a plan. So either that lands first, or these ship Studio-only as non-blocking
hints on the offending row. What must not happen is shipping them as errors in
the meantime.

## The Access panel: Val's permissions and the project's

Editing a role, the panel lists permissions in three groups:

- **Val** — the built-ins, each with a label and a line of description. These
  are data in core, typed so that a new built-in does not compile without them:

  ```ts
  export const VAL_PERMISSIONS: Record<
    ValPermission,
    { label: string; description: string }
  > = {
    "val:main:write": {
      label: "Edit content",
      description: "Make changes, and discard pending ones.",
    },
    // …
  };
  ```

- **This project** — every permission a schema references, each with **where it
  is used**: the module and the field path, a record entry or array item shown
  as "each entry" and a locale-keyed one as "each language", each linking to the
  field. "Used in" is how an admin learns what granting `seo:edit` unlocks,
  without reading code.
- **Not used by any schema** — permissions the role grants that nothing
  references any more: the warning case from Validation, shown where it can be
  acted on. The panel offers to remove them and never does it on its own;
  removing them is an edit to the settings module, and someone has to make it.

The project group comes from the same pure function the validation warnings use,
over the whole schema map, in core:

```ts
export type PermissionUse = {
  moduleFilePath: string;
  /** Field names from the module root; "*" for a record entry or array item. */
  schemaPath: string[];
  annotation: "hidden" | "readonly";
};

export function collectProjectPermissions(
  schemas: Record<string, SerializedSchema>,
): Map<string, PermissionUse[]>;
```

It walks schemas only, not source — an annotation on an empty record still
declares its permission — and skips `val:` permissions. Since the panel and the
warnings read the same map, they cannot disagree about which permissions exist.
In the Studio it is memoised on the `schemaSha` from `/schema`, because it
changes only when the schemas do and reference stability is load-bearing there
(`architecture/stores.md`).

To carry the permissions, the serialized schema keeps its two booleans and
gains two fields beside them (`accessFlag.ts`):

```ts
hidden: boolean;          // hidden from EVERYONE — `false` when `unless` is set
readonly: boolean;
hiddenUnless?: string[];  // `unless: "x"` is stored as ["x"]
readonlyUnless?: string[];
```

Not `hidden?: boolean | { unless: string[] }`, which was the first draft. A
widened `hidden` is truthy for a `{ unless }` field, so every reader that tests
`schema.hidden` — and there are many, in the Studio and outside it — would hide
that field from everyone until it learnt the new shape, and a Studio older than
the schema would do so for good. Two fields keep each of those readers right
about what is hidden from everyone, show a `{ unless }` field until the reader
resolves access, and leave a schema without `unless` serialized byte for byte
as before. `accessFlagOf` reads the pair back as one value, and
`accessFlagApplies(flag, access)` is the one place that decides it.

Declaring project permissions in `val.config.ts` — which would type `unless` and
turn a misspelt permission in a schema into a compile error rather than a
warning, and give the panel real labels — is deliberately left out. It would
reverse "a permission exists because something checks it" into "because it is
declared", one more place to keep in step. Add it if misspellings in schemas turn
out to be a real cost; the warning catches them meanwhile, only later.

## In the Studio

Mocked up on the design canvas "Val Studio Access"; these are the decisions
taken from it.

- **Access is a tab in Settings**, beside Assistant, Studio, Locales and
  Variables, not a place of its own in the navigation.
- **The member list** shows each member's own roles solid and the ones from
  `default` ("Everyone") dashed, with a one-line summary of their languages.
  People added by email who have not joined show the email; those who have
  show a "Store as profile id" action.
- **The member editor ends with "What <name> can do"** — the effective result
  of their roles, `default` and languages. It costs space and stays: it is the
  one place an admin can check how the three combine.
- **"Why you can't change this"** on a read-only field names every reason that
  applies (schema, staged, locale, permission, in that order) and who can
  change the field. Naming them shows who holds what, which is fine for a
  conscience mechanism.
- **A contributor on main can type**; the first keystroke offers "Start a
  proposal", which opens with the page. Someone without `val:proposal:write`
  gets plain read-only fields instead.

### Hide what a person cannot use

The same rule that takes Publish away from someone who cannot publish:

- No `val:proposal:write` — no "Start a proposal" or "New proposal".
- No `val:proposal:merge` — no Merge in a proposal.
- No `val:assistant:code-mode` — no `</>` in the top bar. The assistant keeps
  `request_code_mode`, because a request that needs code should say so rather
  than fail quietly, but its card (`CodeModeRequestCard`) gets a third variant
  instead of the switch:

  > **This needs a code change** · _the assistant's reason_ · You don't have
  > access to code mode. Erik Nordahl and Cathy Lund can give it to you.
  > **Not now** · **Request code mode**

  folding to "Code mode requested" or "Code mode not turned on". The title is
  the card's existing one for the site; the people named are those holding
  `val:settings:write`. **Request code mode** sends the access request below;
  until that exists the card has only **Not now**.

- No `val:assistant:use` — no assistant, and so no code mode.
- Neither `val:proposal:write` nor `val:proposal:merge` — no proposals list.
  A link to a proposal still opens, read-only: reading is never gated, and a
  shared link that silently goes nowhere looks like a bug.

### Requesting access

**Built.** Every place that says someone may not do something offers
**Request access**: the lock beside a field, the note above a page, the
language note, the Settings panel, and the assistant's code-mode card
(as **Request code mode**). It opens a short form:

- **Ask**: a combobox of the project's people, several at once. The holders
  of `val:settings:write` (the people who can give access) are chosen
  already; anyone else in the project can be added.
- **Note**, optional.

The Studio writes the request -- who would like what, where they were, and
which roles give it -- and sends it through its own server's admin proxy to
Val Build's `POST /v1/studio/orgs/:org/projects/:project/requests`
(valbuild/home `content/src/studio/requests.ts`). That endpoint is not about
access: it takes a title, the Studio's message and one button, and emails
each person asked, "Linus via Val Build", with a reply going to the person
who asked. Anything else the Studio needs to ask of other people goes the same
way.

The button names a PATH, never a URL, and Val Build puts it on the project's
production address (or, without one, links the project in admin.val.build),
so an email sent from Val Build's own address cannot carry a link to anywhere
a member typed. For access the path is `/val?panel=settings&val_access=<who>`:
Settings, on the Access tab, with the person who asked open -- or filled in to
add, when they are not listed. Granting is an ordinary access edit, so it
takes effect when published.

Val Build keeps every request (`val_studio_requests`, with who was asked in
`val_studio_request_recipients`), stored before any email goes out, so a
request whose email failed still reaches the person in their Studio. A request
is `open` until it is `granted`, `declined` or `withdrawn`, and the Studio
reads and answers them through the same proxy:

- `GET .../requests`: the newest 50 that this person made or was asked, each
  marked `mine` and `askedMe`.
- `POST .../requests/:id/answer` with `{ status }`. Someone asked may decline
  it or mark it granted; the person who asked may withdraw it or mark it
  granted. Answering one that is no longer open is a 409. A decline emails
  the person who asked, with a reply going to whoever declined.

The request also carries `kind` (`"access"` here) and `want`, what was asked
for in a form the Studio can check later: `{ permissions }` or
`{ locale, level }`. Val Build keeps `want` and never reads it.

In the Studio (`components/access/RequestNotices.tsx`) they are floating
notices, from one store per Studio (`requestsStore.ts`) that asks while
something shows them, every minute and when the tab comes back:

- **Asked of you, still open**: the title, who asked and their note, with
  **Decline** and the request's own button. For access that is **Open
  Access**, which goes straight to Settings → Access on the person who asked.
- **Asked by you, answered in the last three days**: granted, or declined.

Nobody presses "granted". Access counts when it is published, and only the
asker's Studio sees it arrive: when published access gives an open access
request its `want`, that Studio marks it granted, and it reads as granted
everywhere from then on.

One member can send 20 requests from one project a day, counted from the
stored requests. Local (fs) mode and the demo offer no request: there everyone
has everything, and there is no Val Build to send it.

Not built yet: a list of requests in the Access tab (the notices are the only
place they show), and an email when one is granted.

### Errors in fields you cannot change

**Built.** A validation error in a field the person publishing cannot change
does not stop their publish. Refusing it would block them on something they
cannot fix, from a field they may not even see. `partitionLockedErrors` in
`ui/spa/utils/lockedErrors.ts` is the rule, and three things use it: the gate
in `createSystem.publish` (fed the person's schemas through
`system.setSchemasAsSeen`), and the Publish button and the proposals bar
(through `useValidationErrorsByLock`). So the button, the bar and the gate
always agree.

"Cannot change" means that something on the way to the field, apart from the
module root itself, is hidden or read-only, either in the schema
(`.hidden()`, `.readonly()`) or through a permission this person does not
hold. Where-you-are permissions (`val:main:write`, `val:proposal:write`,
`val:settings:write`) do not count: they lock everything in one place, and
someone else could fix the error there. Neither does a path that cannot be
resolved: if in doubt, the error blocks.

The error is still shown, and it says what can be done about it
(`LockedErrorNote`). The Validate page lists it like any other, with this note
in place of the field. A hidden field has no other place to show its error, so
the page it is on shows them in a note above it (`HiddenFieldErrors`).

- **Locked in the schema**: it cannot be changed in the Studio, and a
  developer fixes it in the code. No button: there is nobody to ask.
- **Locked by permissions**: the note names the people who hold all of them,
  and offers **Ask someone to fix it** (an Ask picker of those people, kind
  `fix-error`, linking to the Validate page with the error listed, and about
  that path, so asking again adds people to the same request). It also offers
  **Ask for access** (the ordinary access request). When nobody holds the
  permissions, it says who can give them.

## Worked examples

All proposed API. Locale examples assume #608.

### Settings

Two tiers — everyone edits, one person ships:

```ts
access: {
  roles: {
    editor: ["val:main:write", "val:assistant:use"],
    publisher: ["val:main:write", "val:publish", "val:assistant:use"],
  },
  members: { usr_7f3a91: { roles: ["publisher"] } },
  default: ["editor"],
}
```

A locked settings panel — only Erik sees Access at all:

```ts
access: {
  roles: {
    editor: ["val:main:write", "val:assistant:use"],
    publisher: ["val:publish"],
    admin: ["val:settings:read", "val:settings:write"],
  },
  members: { usr_a1: { roles: ["publisher"] }, usr_e2: { roles: ["publisher", "admin"] } },
  default: ["editor"],
}
```

Agency and client — the client writes, the agency ships:

```ts
access: {
  roles: {
    "client-editor": ["val:main:write"],
    agency: ["val:main:write", "val:publish",
             "val:settings:read", "val:settings:write", "val:assistant:use"],
  },
  members: { usr_dev: { roles: ["agency"] }, usr_pm: { roles: ["agency"] } },
  default: ["client-editor"],
}
```

Locale teams — the shape locale scope exists for:

```ts
access: {
  roles: {
    translator: ["val:main:write", "val:assistant:use"],
    lead: ["val:main:write", "val:publish"],
  },
  members: {
    usr_ola: {
      roles: ["translator"],
      locales: { "en-US": "read", "nb-NO": "write", "fr-FR": null },
    },
    usr_marie: {
      roles: ["translator"],
      locales: { "en-US": "read", "nb-NO": null, "fr-FR": "write" },
    },
    usr_sam: { roles: ["lead"] },
  },
  default: [],
}
```

Restricted content, with permissions the project invented:

```ts
access: {
  roles: {
    editor: ["val:main:write"],
    hr: ["hr:read", "hr:write"],
    finance: ["salary:read"],
  },
  members: { usr_hrlead: { roles: ["hr"] }, usr_cfo: { roles: ["finance", "hr"] } },
  default: ["editor"],
}
```

Bootstrapping, before anyone has logged in — email keys are for exactly this:

```ts
access: {
  roles: { admin: ["val:settings:read", "val:settings:write", "val:publish", "val:main:write"] },
  members: { "erik@company.com": { roles: ["admin"] } },
  default: ["editor"],
}
```

A viewer is a role that grants nothing:

```ts
roles: { viewer: [], editor: ["val:main:write"] },
members: { usr_intern: { roles: ["viewer"] } },
default: ["editor"],
```

`usr_intern` still gets `editor` from `default` — union, remember. To make a
real viewer, drop the baseline:

```ts
roles: { editor: ["val:main:write"] },
members: { usr_intern: { roles: [] }, usr_anna: { roles: ["editor"] } },
default: [],
```

### Schema annotations

The basics:

```ts
s.object({
  title: s.string(),
  price: s.number().readonly({ unless: "pricing:edit" }),
  internalNotes: s.string().hidden({ unless: "staff:read" }),
});
```

Any one of several is enough:

```ts
salary: s.number().hidden({ unless: ["hr:read", "finance:read"] }),
```

A built-in as the permission — only people who can ship may backdate:

```ts
publishedAt: s.date().readonly({ unless: "val:publish" }),
```

Part of a section restricted, the rest everyone's — the fields are annotated,
not the section, so the content keeps its shape:

```ts
const seoOnly = { unless: "seo:edit" };

s.object({
  seo: s.object({
    metaDescription: s.string().maxLength(160),
    canonical: s.string().nullable().hidden(seoOnly),
    noindex: s.boolean().hidden(seoOnly),
    structuredData: s.string().hidden(seoOnly),
  }),
});
```

A locked section with one editable field is the same move:

```ts
s.object({
  generated: s.object({
    buildSha: s.string().readonly(),
    builtAt: s.date().readonly(),
    note: s.string(), // a human may annotate
  }),
});
```

Nested restrictions stack — a field has to clear every one on its path:

```ts
s.object({
  a: s
    .object({
      b: s
        .object({
          c: s.string(), // needs hr:read
          d: s.string(), // needs hr:read AND hr:notes
        })
        .hidden({ unless: "hr:notes" }),
    })
    .hidden({ unless: "hr:read" }),
});
```

A child that tries to opt out, and the warning it gets:

```ts
s.object({
  canonical: s.string(),
  metaDescription: s.string().hidden(false),
}).hidden({ unless: "seo:edit" });
// `metaDescription` has .hidden(false), but its parent is hidden for anyone
// without `seo:edit`, so it can never be shown. Restrict the other fields
// instead of the section.
```

Chaining on one field, where the last call wins:

```ts
s.string().hidden().hidden(false); // visible — last call wins
s.string().hidden({ unless: "a" }).hidden({ unless: "b" }); // "b" wins
```

Items of a record or an array:

```ts
tiers: s.record(s.object({ name: s.string(), amount: s.number() }))
  .readonly({ unless: "pricing:edit" }),

authors: s.array(s.object({
  name: s.string(),
  email: s.string().hidden({ unless: "staff:read" }),
})),
```

Media and route:

```ts
heroImage: s.image().readonly({ unless: "design:edit" }),
slug: s.route("/blog/[slug]").readonly({ unless: "val:publish" }),
```

Both on one field:

```ts
legalText: s.richtext({})
  .readonly({ unless: "legal:edit" })
  .hidden({ unless: "legal:read" }),
```

### Locale scope

The content shape it applies to — a locale-keyed record opens one scope per
language, and `slug` is outside every scope:

```ts
s.object({
  slug: s.string(),
  content: s.record(
    s.locale(),
    s.object({ title: s.string(), body: s.richtext({}) }),
  ),
});
```

For `usr_ola`, `{ "en-US": "read", "nb-NO": "write", "fr-FR": null }`:

| Path                    | `localeAt` | Ola sees   |
| ----------------------- | ---------- | ---------- |
| `content."nb-NO".title` | nb-NO      | edits      |
| `content."en-US".title` | en-US      | reads only |
| `content."fr-FR".title` | fr-FR      | not listed |
| `slug`                  | none       | reads only |

An object with a `locale` field, where each array item is its own scope:

```ts
announcements: s.array(s.object({ locale: s.locale(), headline: s.string() }));
```

Scopes and what they mean, in a project with `en-US`, `nb-NO` and `fr-FR`:

```ts
{ roles: ["translator"] }
// unscoped: every locale, read and write

{ locales: { "en-US": "read", "nb-NO": "write", "fr-FR": null } }
// default's roles, writing Norwegian, reading English, not seeing French

{ locales: { "en-US": "read", "nb-NO": "write", "fr-FR": "read" } }
// reads everything, writes Norwegian

{ locales: { "en-US": "write", "nb-NO": "write", "fr-FR": null } }
// two languages, both written

{ locales: { "en-US": "read", "nb-NO": "write" } }
// ERROR: `fr-FR` is missing — the record is complete; fix: record:fill-keys
```

### Resolution

Given:

```ts
roles:   { editor: ["val:main:write"], publisher: ["val:publish"] },
members: { usr_boss: { roles: ["publisher"] }, "boss@company.com": { roles: ["admin"] } },
default: ["editor"],
```

| User                      | Roles                      | Effective permissions                             |
| ------------------------- | -------------------------- | ------------------------------------------------- |
| unlisted                  | editor                     | `val:main:write`                                  |
| `usr_boss` (a.k.a. boss@) | editor + publisher + admin | `val:main:write`, `val:publish`, `val:settings:*` |

Both entries match the same person, so they union — and the Studio warns,
because `/profiles` gives it the email for `usr_boss`.

### Staged content

Field: `notes: s.string().hidden({ unless: "hr:read" })`.

| Situation                                 | A user without `hr:read` sees                            |
| ----------------------------------------- | -------------------------------------------------------- |
| No pending patch                          | nothing                                                  |
| HR has edited it, unpublished             | the field, read-only, with a quiet note saying why       |
| …and they publish                         | nothing again                                            |
| They try to change it                     | they cannot; they can discard it                         |
| A patched field inside a hidden container | the container, drawn only as far as the field, read-only |
| A patch in a locale they cannot read      | the entry, same rule                                     |

The last three are why the rule is stated once over all the axes rather than
per annotation.

### Validation

Errors — self-contained in the settings module:

```ts
members: {
  usr_x: { roles: ["shipper"] };
}
// `shipper` is not a role. Defined roles: editor, publisher, admin.

locales: { "nb-NOO": "write", /* … */ }
// `nb-NOO` is not one of the project's languages.

locales: { "nb-NO": "edit", /* … */ }
// `edit` is not a level. Use "read", "write" or null.
```

Warnings — the other half lives in code:

```ts
roles: {
  hr: ["hr:raed"];
}
// `hr:raed` is not a permission. No schema requires it and it is not one of
// Val's own. Did you mean `hr:read`?

// nothing grants `pricing:edit`
// `price` is read-only for every user. Add `pricing:edit` to a role.

members: {
  usr_deleted: {
    roles: ["editor"];
  }
}
// no profile found for `usr_deleted`.
```

### Edge cases

```ts
// No section: everyone has everything. Existing projects unchanged.
export default c.define("/settings.val.ts", s.settings(), {});

// Empty section: also everyone has everything. Not a statement that nobody
// may do anything.
access: {
}

// Roles defined, nobody listed, no default: every user gets []. Legal, and
// almost certainly a mistake.
access: {
  roles: {
    editor: ["val:main:write"];
  }
}

// Local (fs) mode: every permission, no identity to resolve.
```

## Not in this plan

Server-side enforcement of any kind: no `/sources` redaction, no patch-path
rejection, no check on writes to the access section itself. That last one
means the system is advisory over itself — anyone who can send a patch can grant
themselves a role. It is the cheapest thing to add if the framing ever changes,
and it does not change the data shape.
