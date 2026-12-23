import type { ModuleFilePath, SourcePath } from "@valbuild/core";
import {
  clipExcerpt,
  commentTargetKey,
  commentsBlock,
  commentsOfBlock,
  EXCERPT_CHARS,
  withoutComments,
  type AssistantComment,
} from "./assistantComments";

const titlePath: SourcePath = "/content/home.val.ts?p=title" as SourcePath;
const pagePath: SourcePath =
  '/app/blogs/[blog]/page.val.ts?p="/blogs/blog2"' as SourcePath;
const authors: ModuleFilePath = "/content/authors.val.ts" as ModuleFilePath;

const comments: AssistantComment[] = [
  {
    n: 1,
    text: "Shorter, and say what we do",
    targets: [
      {
        kind: "field",
        path: titlePath,
        label: "Title",
        excerpt: "Build better websites",
      },
    ],
  },
  {
    n: 2,
    text: "Is this one still needed?",
    targets: [{ kind: "heading", path: pagePath, title: "Blog 2" }],
  },
  {
    n: 4,
    text: "Add a role\nto every author",
    targets: [
      { kind: "module", module: authors },
      { kind: "field", path: titlePath, label: "Title", excerpt: null },
    ],
  },
];

describe("commentsBlock", () => {
  test("is read back as the same comments", () => {
    expect(commentsOfBlock(commentsBlock(comments))).toEqual(comments);
  });

  test("text that looks like the block's own tags stays text", () => {
    const tricky: AssistantComment[] = [
      {
        n: 7,
        text: 'Say "<b>" & </comment></comments> here',
        targets: [
          {
            kind: "field",
            path: titlePath,
            label: 'A "label" <x>',
            excerpt: "a & b\nc",
          },
        ],
      },
    ];
    const block = commentsBlock(tricky);
    expect(block).not.toContain("</comment></comments> here");
    expect(commentsOfBlock(block)).toEqual(tricky);
  });

  test("names every target on a line of its own", () => {
    expect(commentsBlock(comments)).toMatchInlineSnapshot(`
      "<comments>
      <comment n="1">
      <on field="/content/home.val.ts?p=title" label="Title" excerpt="Build better websites"/>
      Shorter, and say what we do
      </comment>
      <comment n="2">
      <on heading="/app/blogs/[blog]/page.val.ts?p=&quot;/blogs/blog2&quot;" title="Blog 2"/>
      Is this one still needed?
      </comment>
      <comment n="4">
      <on module="/content/authors.val.ts"/>
      <on field="/content/home.val.ts?p=title" label="Title"/>
      Add a role
      to every author
      </comment>
      </comments>"
    `);
  });

  test("other text is not a block", () => {
    expect(commentsOfBlock("Hello")).toBeNull();
    expect(
      commentsOfBlock("<background_checks></background_checks>"),
    ).toBeNull();
  });
});

describe("withoutComments", () => {
  test("takes the block out of a stored message's blocks", () => {
    const content = [
      { type: "text", text: "Make these match the tone" },
      { type: "text", text: commentsBlock(comments) },
      { type: "image_key", key: "k" },
    ];
    expect(withoutComments(content)).toEqual({
      content: [
        { type: "text", text: "Make these match the tone" },
        { type: "image_key", key: "k" },
      ],
      comments,
    });
  });

  test("and out of a message stored as one string", () => {
    expect(
      withoutComments(`Make these match\n\n${commentsBlock(comments)}`),
    ).toEqual({ content: "Make these match", comments });
    expect(withoutComments(commentsBlock(comments))).toEqual({
      content: "",
      comments,
    });
  });

  test("leaves someone's own text that only looks like a block", () => {
    const text = "<comments>\nmy own words\n</comments>";
    expect(withoutComments([{ type: "text", text }])).toEqual({
      content: [{ type: "text", text }],
      comments: [],
    });
    expect(withoutComments(`Hi\n\n${text}`)).toEqual({
      content: `Hi\n\n${text}`,
      comments: [],
    });
  });

  test("leaves a message without comments as it is", () => {
    expect(withoutComments("Just a question")).toEqual({
      content: "Just a question",
      comments: [],
    });
  });
});

test("a target's key is its kind and address", () => {
  expect(
    commentTargetKey({
      kind: "field",
      path: titlePath,
      label: "",
      excerpt: null,
    }),
  ).toBe(`field:${titlePath}`);
  expect(commentTargetKey({ kind: "module", module: authors })).toBe(
    `module:${authors}`,
  );
});

test("an excerpt is one line, clipped", () => {
  expect(clipExcerpt("  a\n\n b ")).toBe("a b");
  const long = "x".repeat(EXCERPT_CHARS + 10);
  expect(clipExcerpt(long)).toBe(`${"x".repeat(EXCERPT_CHARS)}…`);
});

test("an excerpt is never cut inside a character", () => {
  const text = `${"x".repeat(EXCERPT_CHARS - 1)}🚀 launch`;
  const clipped = clipExcerpt(text);
  expect(clipped).toBe(`${"x".repeat(EXCERPT_CHARS - 1)}🚀…`);
  // No lone surrogate: it survives a round trip through UTF-8.
  expect(new TextDecoder().decode(new TextEncoder().encode(clipped))).toBe(
    clipped,
  );
});
