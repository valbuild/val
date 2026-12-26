import type { Profile } from "../components/ValProvider";
import type {
  ShellData,
  ShellDataModule,
  ShellPage,
} from "../components/shell/types";
import { mockShellData } from "../components/shell/mockShellData";
import type {
  FieldDiff,
  ListItemDiff,
  RichTextBlockDiff,
  ValueDiff,
} from "../diff/types";
import { profiles as reviewProfiles } from "../reviewPage/fixtures";
import { ASSISTANT, COVER, OFFICE, TEAM } from "./mockImages";
import demoPoster1 from "./media/demo-poster_a1b11.jpg";
import demoPoster2 from "./media/demo-poster_c6e02.jpg";
import demoClip from "./media/demo_7c2d1.mp4";
import launchCaptions from "./media/launch-en_5a3f0.vtt?url";
import launchPoster1 from "./media/launch-poster_1f0a2.jpg";
import launchPoster2 from "./media/launch-poster_6d8e3.jpg";
import launchCut1 from "./media/launch_cut1_4e1a0.mp4";
import launchCut2 from "./media/launch_cut2_9b3c7.mp4";

/**
 * Content for the review prototype: the Shell's own mock site, with a publish
 * worth of changes spread over it.
 *
 * Everything is written by hand. This is a layout prototype, so the content is
 * chosen to show every case a reviewer meets (a word changed, an image
 * replaced, a list reordered, a paragraph added, an entry added to data, a
 * change the assistant made) rather than derived from Sources.
 */

export const profiles: Record<string, Profile> = reviewProfiles;
export const FREDRIK = "profile-fredrik";
export const ADA = "profile-ada";
export const LINUS = "profile-linus";

/** What a field holds, drawn by the editor and by the mock site page. */
export type ProtoValue =
  | { kind: "text"; text: string }
  | { kind: "textarea"; text: string }
  | { kind: "image"; image: ProtoImage }
  | { kind: "video"; video: ProtoVideo }
  | { kind: "list"; items: ProtoItem[] }
  | { kind: "richtext"; blocks: ProtoBlock[] };

/** A picture, as an image field holds it. */
export type ProtoImage = {
  name: string;
  /** Its size: `2400 × 1260`. */
  note: string;
  src: string;
  alt: string;
  /** Where the crop centres, from 0 to 1 across and down. */
  hotspot?: { x: number; y: number };
};

/**
 * A video, as an `s.video()` field holds it: the file, and what was written
 * about it. Times are seconds into the file.
 */
export type ProtoVideo = {
  name: string;
  src: string;
  /** Its size and length: `640 × 360 · 0:12`. */
  note: string;
  duration: number;
  /** Where it starts and stops playing: a trim, without a new file. */
  startTime?: number;
  endTime?: number;
  poster: { name: string; src: string; time: number };
  captions: ProtoCaption[];
  alt: string;
};

export type ProtoCaption = {
  id: string;
  srclang: string;
  label: string;
  src: string;
};

export type ProtoItem = { id: string; title: string; subtitle?: string };
export type ProtoBlock = { id: string; tag: "p" | "h2"; text: string };

/** An unpublished change to one field. */
export type ProtoChange = {
  /** The value as it is published: what the site shows now. */
  before: ProtoValue;
  diff: ValueDiff;
  authorIds: string[];
  /** When it was last changed, already spelled. */
  when: string;
  /** Set when the assistant made it: the chat it was made in. */
  session?: string;
};

export type ProtoField = {
  id: string;
  label: string;
  hint?: string;
  /** The value now: what the editor shows, and what publishing makes live. */
  value: ProtoValue;
  change?: ProtoChange;
};

/** A page or a data module, as the editor and review both see it. */
export type ProtoDoc = {
  id: string;
  kind: "page" | "data";
  title: string;
  /** A page's URL, or a data module's file. */
  location: string;
  fields: ProtoField[];
};

// ---------------------------------------------------------------- helpers

function text(text: string): ProtoValue {
  return { kind: "text", text };
}
function textarea(text: string): ProtoValue {
  return { kind: "textarea", text };
}

type Meta = Pick<ProtoChange, "authorIds" | "when" | "session">;

/** A text field whose words changed. The diff follows from the two values. */
function changedText(
  id: string,
  label: string,
  before: string,
  after: string,
  meta: Meta,
  options: { hint?: string; multiline?: boolean } = {},
): ProtoField {
  const make = options.multiline ? textarea : text;
  return {
    id,
    label,
    hint: options.hint,
    value: make(after),
    change: {
      before: make(before),
      diff: { kind: "text", before, after },
      ...meta,
    },
  };
}

function changedImage(
  id: string,
  label: string,
  before: ProtoImage,
  after: ProtoImage,
  meta: Meta,
): ProtoField {
  return {
    id,
    label,
    value: { kind: "image", image: after },
    change: {
      before: { kind: "image", image: before },
      diff: {
        kind: "media",
        before: { url: before.src, name: before.name, note: before.note },
        after: { url: after.src, name: after.name, note: after.note },
      },
      ...meta,
    },
  };
}

function changedVideo(
  id: string,
  label: string,
  before: ProtoVideo,
  after: ProtoVideo,
  meta: Meta,
): ProtoField {
  return {
    id,
    label,
    value: { kind: "video", video: after },
    change: {
      before: { kind: "video", video: before },
      // What the Studio's diff draws today, for anything that is not this
      // prototype's own video diff: the files, by their posters.
      diff: {
        kind: "media",
        before: {
          url: before.poster.src,
          name: before.name,
          note: before.note,
        },
        after: { url: after.poster.src, name: after.name, note: after.note },
      },
      ...meta,
    },
  };
}

/**
 * A list, before and after, matched by id.
 *
 * An item is marked moved only when it is out of order relative to the items
 * around it, which is the rule `diffSource` keeps: an item pushed down by an
 * insertion above it did not move.
 */
function listDiff(before: ProtoItem[], after: ProtoItem[]): ListItemDiff[] {
  const wasOf = new Map(before.map((item, index) => [item.id, index + 1]));
  const kept = after.filter((item) => wasOf.has(item.id));
  const inOrder = new Set(
    stayedInOrder(kept.map((item) => wasOf.get(item.id) ?? 0)).map(
      (index) => kept[index].id,
    ),
  );
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const now: ListItemDiff[] = after.map((item, index) => {
    const was = wasOf.get(item.id) ?? null;
    const old = beforeById.get(item.id);
    const fields: FieldDiff[] =
      old !== undefined && old.subtitle !== item.subtitle
        ? [
            {
              id: `${item.id}-subtitle`,
              label: "text",
              value: {
                kind: "text",
                before: old.subtitle ?? null,
                after: item.subtitle ?? null,
              },
            },
          ]
        : [];
    return {
      id: item.id,
      title: item.title,
      at: index + 1,
      was,
      moved: was !== null && !inOrder.has(item.id),
      fields: fields.length > 0 ? fields : undefined,
      detail:
        was === null && item.subtitle !== undefined
          ? [
              {
                id: `${item.id}-detail`,
                label: "text",
                value: { kind: "text", before: null, after: item.subtitle },
              },
            ]
          : undefined,
    };
  });
  const afterIds = new Set(after.map((item) => item.id));
  const gone: ListItemDiff[] = before
    .filter((item) => !afterIds.has(item.id))
    .map((item) => ({
      id: item.id,
      title: item.title,
      at: null,
      was: wasOf.get(item.id) ?? null,
    }));
  return [...now, ...gone];
}

/** Indexes of the longest run of values that is already increasing. */
function stayedInOrder(values: number[]): number[] {
  const lengths = values.map(() => 1);
  const previous = values.map(() => -1);
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < i; j++) {
      if (values[j] < values[i] && lengths[j] + 1 > lengths[i]) {
        lengths[i] = lengths[j] + 1;
        previous[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < values.length; i++) {
    if (lengths[i] > lengths[end]) end = i;
  }
  const out: number[] = [];
  for (let i = values.length === 0 ? -1 : end; i !== -1; i = previous[i]) {
    out.unshift(i);
  }
  return out;
}

function changedList(
  id: string,
  label: string,
  before: ProtoItem[],
  after: ProtoItem[],
  meta: Meta,
  hint?: string,
): ProtoField {
  return {
    id,
    label,
    hint,
    value: { kind: "list", items: after },
    change: {
      before: { kind: "list", items: before },
      diff: { kind: "list", items: listDiff(before, after) },
      ...meta,
    },
  };
}

/**
 * Rich text, before and after, with the block diff written by hand: which
 * blocks changed is a judgement the stories want to make, not compute.
 */
function changedRichText(
  id: string,
  label: string,
  before: ProtoBlock[],
  after: ProtoBlock[],
  blocks: RichTextBlockDiff[],
  meta: Meta,
): ProtoField {
  return {
    id,
    label,
    value: { kind: "richtext", blocks: after },
    change: {
      before: { kind: "richtext", blocks: before },
      diff: { kind: "richtext", blocks },
      ...meta,
    },
  };
}

function same(
  id: string,
  label: string,
  value: ProtoValue,
  hint?: string,
): ProtoField {
  return { id, label, value, hint };
}

// A different picture, and new alt text to go with it.
const HERO_BEFORE: ProtoImage = {
  name: "hero_a1b2c.png",
  note: "2400 × 1260",
  src: OFFICE,
  alt: "An office",
};
const HERO_AFTER: ProtoImage = {
  name: "hero_team_7f3e1.webp",
  note: "2400 × 1260",
  src: TEAM,
  alt: "Two people reviewing a change together",
};

// A re-cut: a new file, so a new poster, and English captions added. The
// alt text stays, as it does when a video is replaced in the Studio.
const LAUNCH_BEFORE: ProtoVideo = {
  name: "launch_cut1_4e1a0.mp4",
  src: launchCut1,
  note: "640 × 360 · 0:12",
  duration: 12,
  poster: { name: "launch-poster_1f0a2.jpg", src: launchPoster1, time: 1 },
  captions: [],
  alt: "The spring launch film",
};
const LAUNCH_AFTER: ProtoVideo = {
  ...LAUNCH_BEFORE,
  name: "launch_cut2_9b3c7.mp4",
  src: launchCut2,
  note: "640 × 360 · 0:10",
  duration: 10,
  poster: { name: "launch-poster_6d8e3.jpg", src: launchPoster2, time: 4 },
  captions: [
    { id: "en", srclang: "en", label: "English", src: launchCaptions },
  ],
};

// The same file, trimmed, with its poster taken later in it.
const DEMO_BEFORE: ProtoVideo = {
  name: "demo_7c2d1.mp4",
  src: demoClip,
  note: "640 × 360 · 0:12",
  duration: 12,
  poster: { name: "demo-poster_a1b11.jpg", src: demoPoster1, time: 1 },
  captions: [],
  alt: "The editor, with a change being reviewed",
};
const DEMO_AFTER: ProtoVideo = {
  ...DEMO_BEFORE,
  startTime: 2,
  endTime: 9,
  poster: { name: "demo-poster_c6e02.jpg", src: demoPoster2, time: 6 },
};

// The same picture, cropped around its subject instead of its middle.
const COVER_BEFORE: ProtoImage = {
  name: "cover_9d2e4.webp",
  note: "2400 × 1260",
  src: COVER,
  alt: "A writer at her desk",
  hotspot: { x: 0.5, y: 0.5 },
};
const COVER_AFTER: ProtoImage = {
  ...COVER_BEFORE,
  hotspot: { x: 0.19, y: 0.45 },
};

// Alt text written for a picture that had none.
const ASSISTANT_BEFORE: ProtoImage = {
  name: "assistant_c71a0.webp",
  note: "2400 × 1260",
  src: ASSISTANT,
  alt: "",
};
const ASSISTANT_AFTER: ProtoImage = {
  ...ASSISTANT_BEFORE,
  alt: "A chat where the assistant is asked to shorten a heading",
};

const homeBodyBefore: ProtoBlock[] = [
  {
    id: "b1",
    tag: "p",
    text: "Content lives next to your code. Every change is a patch, every patch is reviewable, and publishing is a commit.",
  },
  {
    id: "b2",
    tag: "p",
    text: "Editors get a real editor. Developers get types, validation and a diff.",
  },
];
const homeBodyAfter: ProtoBlock[] = [
  {
    id: "b1",
    tag: "p",
    text: "Content lives next to your code. Every change is reviewed before it ships, and publishing is a commit.",
  },
  {
    id: "b2",
    tag: "p",
    text: "Editors get a real editor. Developers get types, validation and a diff.",
  },
  { id: "b3", tag: "h2", text: "Made for teams" },
];

const sectionsBefore: ProtoItem[] = [
  { id: "hero", title: "Hero", subtitle: "Build better websites" },
  { id: "features", title: "Features", subtitle: "Three things Val does well" },
  { id: "logos", title: "Logos", subtitle: "Used by teams at" },
  { id: "cta", title: "Call to action", subtitle: "Start for free" },
];
const sectionsAfter: ProtoItem[] = [
  { id: "hero", title: "Hero", subtitle: "Build better websites" },
  { id: "testimonials", title: "Testimonials", subtitle: "What editors say" },
  { id: "features", title: "Features", subtitle: "Three things Val does well" },
  { id: "cta", title: "Call to action", subtitle: "Start for free today" },
  { id: "logos", title: "Logos", subtitle: "Used by teams at" },
];

const plansBefore: ProtoItem[] = [
  { id: "free", title: "Free", subtitle: "One editor" },
  { id: "team", title: "Team", subtitle: "$12 per editor" },
];
const plansAfter: ProtoItem[] = [
  { id: "free", title: "Free", subtitle: "One editor" },
  { id: "team", title: "Team", subtitle: "$15 per editor" },
  { id: "enterprise", title: "Enterprise", subtitle: "Talk to us" },
];

const navBefore: ProtoItem[] = [
  { id: "product", title: "Product", subtitle: "/product" },
  { id: "pricing", title: "Pricing", subtitle: "/pricing" },
  { id: "docs", title: "Docs", subtitle: "/docs" },
];
const navAfter: ProtoItem[] = [
  { id: "product", title: "Product", subtitle: "/product" },
  { id: "pricing", title: "Pricing", subtitle: "/pricing" },
  { id: "docs", title: "Docs", subtitle: "/docs/getting-started" },
  { id: "changelog", title: "Changelog", subtitle: "/changelog" },
];

const COPY_SESSION = "Tighten the homepage copy";
const PRICING_SESSION = "Add an Enterprise plan";

/** The changed documents, keyed by URL for a page and by file for data. */
const changedDocs: ProtoDoc[] = [
  {
    id: "/",
    kind: "page",
    title: "Build better websites, together",
    location: "/",
    fields: [
      changedText(
        "title",
        "Title",
        "Build better websites",
        "Build better websites, together",
        { authorIds: [ADA], when: "12 min ago" },
        { hint: "Shown in the browser tab and search results" },
      ),
      same(
        "description",
        "Meta description",
        textarea(
          "Val is a Git-based CMS for developers. Content lives in your repository as TypeScript, validated by the same types your app uses.",
        ),
      ),
      changedImage("hero", "Hero image", HERO_BEFORE, HERO_AFTER, {
        authorIds: [FREDRIK],
        when: "1 h ago",
      }),
      changedRichText(
        "body",
        "Body",
        homeBodyBefore,
        homeBodyAfter,
        [
          {
            kind: "block",
            id: "b1",
            tag: "p",
            change: "changed",
            before: homeBodyBefore[0].text,
            after: homeBodyAfter[0].text,
          },
          { kind: "unchanged", count: 1 },
          {
            kind: "block",
            id: "b3",
            tag: "h2",
            change: "added",
            after: "Made for teams",
          },
        ],
        { authorIds: [FREDRIK], when: "40 min ago", session: COPY_SESSION },
      ),
      changedList("sections", "Sections", sectionsBefore, sectionsAfter, {
        authorIds: [LINUS, ADA],
        when: "3 h ago",
      }),
    ],
  },
  {
    id: "/pricing",
    kind: "page",
    title: "Pricing that grows with you",
    location: "/pricing",
    fields: [
      changedText(
        "heading",
        "Heading",
        "Simple pricing",
        "Pricing that grows with you",
        { authorIds: [FREDRIK], when: "2 h ago", session: PRICING_SESSION },
      ),
      changedList("plans", "Plans", plansBefore, plansAfter, {
        authorIds: [FREDRIK],
        when: "2 h ago",
        session: PRICING_SESSION,
      }),
      same("faq", "FAQ", {
        kind: "list",
        items: [
          { id: "q1", title: "Can I change plans later?" },
          { id: "q2", title: "Do you offer discounts for non-profits?" },
        ],
      }),
    ],
  },
  {
    id: "/product",
    kind: "page",
    title: "Product",
    location: "/product",
    fields: [
      same("title", "Title", text("Product")),
      changedVideo("intro", "Intro video", LAUNCH_BEFORE, LAUNCH_AFTER, {
        authorIds: [ADA],
        when: "40 min ago",
      }),
      changedVideo("demo", "Demo video", DEMO_BEFORE, DEMO_AFTER, {
        authorIds: [LINUS],
        when: "3 h ago",
      }),
    ],
  },
  {
    id: "/blog/why-we-built-val",
    kind: "page",
    title: "Why we built Val",
    location: "/blog/why-we-built-val",
    fields: [
      same("title", "Title", text("Why we built Val")),
      changedText(
        "lede",
        "Lede",
        "We wanted a CMS that lived in the repository, not next to it.",
        "We wanted content that lives in the repository, reviewed like code and edited like a document.",
        { authorIds: [ADA], when: "yesterday" },
        { multiline: true },
      ),
      changedImage("cover", "Cover image", COVER_BEFORE, COVER_AFTER, {
        authorIds: [LINUS],
        when: "2 h ago",
      }),
      same("author", "Author", text("The Val team")),
    ],
  },
  {
    id: "/features/ai",
    kind: "page",
    title: "AI that edits like an editor",
    location: "/features/ai",
    fields: [
      changedText(
        "heading",
        "Heading",
        "AI assistant",
        "AI that edits like an editor",
        { authorIds: [LINUS], when: "5 h ago" },
      ),
      changedImage(
        "illustration",
        "Illustration",
        ASSISTANT_BEFORE,
        ASSISTANT_AFTER,
        { authorIds: [ADA], when: "5 h ago" },
      ),
      same(
        "summary",
        "Summary",
        textarea(
          "Ask for a change in plain words. Every edit it makes is a change you can review and revert.",
        ),
      ),
    ],
  },
  {
    id: "/content/navigation.val.ts",
    kind: "data",
    title: "navigation",
    location: "/content/navigation.val.ts",
    fields: [
      changedList("links", "Links", navBefore, navAfter, {
        authorIds: [LINUS],
        when: "30 min ago",
      }),
    ],
  },
  {
    id: "/content/shop/shipping/rates.val.ts",
    kind: "data",
    title: "rates",
    location: "/content/shop/shipping/rates.val.ts",
    fields: [
      changedText("standard", "Standard", "49 kr", "59 kr", {
        authorIds: [ADA],
        when: "4 h ago",
      }),
      same("express", "Express", text("129 kr")),
    ],
  },
];

const byLocation = new Map(changedDocs.map((doc) => [doc.location, doc]));

/**
 * The document behind a page or data module, changed or not.
 *
 * A page with no changes gets representative fields so that the editor has
 * something to show and the review can say "nothing changed here".
 */
export function docFor(
  location: string,
  title: string,
  kind: "page" | "data",
): ProtoDoc {
  const known = byLocation.get(location);
  if (known !== undefined) return known;
  return {
    id: location,
    kind,
    title,
    location,
    fields:
      kind === "page"
        ? [
            same(
              "title",
              "Title",
              text(title),
              "Shown in the browser tab and search results",
            ),
            same(
              "description",
              "Meta description",
              textarea(`Everything about ${title}.`),
            ),
          ]
        : [
            same("entries", "Entries", {
              kind: "list",
              items: [{ id: "e1", title: "First entry" }],
            }),
          ],
  };
}

export function changedFields(doc: ProtoDoc): ProtoField[] {
  return doc.fields.filter((field) => field.change !== undefined);
}

export function isChanged(location: string): boolean {
  const doc = byLocation.get(location);
  return doc !== undefined && changedFields(doc).length > 0;
}

export function changeCountOf(location: string): number {
  const doc = byLocation.get(location);
  return doc === undefined ? 0 : changedFields(doc).length;
}

/** Every changed page and data module, in the order review walks them. */
export const changedLocations: string[] = changedDocs.map(
  (doc) => doc.location,
);

export const totalChangeCount: number = changedDocs.reduce(
  (sum, doc) => sum + changedFields(doc).length,
  0,
);

/** The pages tree with `hasDraft` saying exactly what these fixtures change. */
function markPages(pages: ShellPage[]): ShellPage[] {
  return pages.map((page) => ({
    ...page,
    hasDraft: isChanged(page.urlPath),
    children:
      page.children === undefined ? undefined : markPages(page.children),
  }));
}

function markData(modules: ShellDataModule[]): ShellDataModule[] {
  return modules.map((module) => ({
    ...module,
    hasDraft: isChanged(module.moduleFilePath),
  }));
}

export const protoShellData: ShellData = {
  ...mockShellData,
  pages: markPages(mockShellData.pages),
  data: markData(mockShellData.data),
};

/** A page's tree row, by URL. */
export function findPage(
  pages: ShellPage[],
  urlPath: string,
): ShellPage | null {
  for (const page of pages) {
    if (page.urlPath === urlPath && page.sourcePath !== undefined) return page;
    const found = findPage(page.children ?? [], urlPath);
    if (found !== null) return found;
  }
  return null;
}
