import { SKETCHPAD_TOOLS } from "../components/sketchpad/sketchpadTools";
import { PAGE_CHECK_TOOLS, VERIFY_TOOL } from "../proposals/pageCheck";
import {
  CODE_TOOLS,
  QUICK_PREVIEW_TOOL,
  REQUEST_CODE_MODE_TOOL,
} from "../proposals/proposalCode";
import { ALL_TOOLS } from "./assistantTools";
import {
  INTERACT_PAGE_TOOL,
  READ_PAGE_LOG_TOOL,
  READ_PAGE_TOOL,
  SCREENSHOT_PAGE_TOOL,
} from "./pageTools";
import { REPORT_BUILD_STEPS_TOOL } from "./setupMode";
import { callPaths, callWords, firstSentence, pathWords } from "./setupWords";
import { REQUEST_WEB_SEARCH_TOOL } from "./webSearchSetting";

test("every tool the assistant is offered has words of its own, or is left out", () => {
  const offered = [
    ...ALL_TOOLS,
    ...CODE_TOOLS,
    ...PAGE_CHECK_TOOLS,
    ...SKETCHPAD_TOOLS,
    VERIFY_TOOL,
    QUICK_PREVIEW_TOOL,
    REQUEST_CODE_MODE_TOOL,
    REQUEST_WEB_SEARCH_TOOL,
    REPORT_BUILD_STEPS_TOOL,
    READ_PAGE_TOOL,
    READ_PAGE_LOG_TOOL,
    SCREENSHOT_PAGE_TOOL,
    INTERACT_PAGE_TOOL,
  ].map((tool) => tool.name);
  const without = offered.filter(
    (name) => callWords(name, [])?.doing === "Working on the site",
  );
  expect(without).toEqual([]);
  // One this Studio does not know still says that something is going on.
  expect(callWords("something_new", [])?.doing).toBe("Working on the site");
});

test.each([
  // TanStack's routes, by what they are to a visitor.
  ["/src/routes/index.tsx", "the front page"],
  ["/src/routes/_site.index.val.ts", "the front page"],
  ["/src/routes/{-$locale}/index.tsx", "the front page"],
  ["/src/routes/$slug.tsx", "the pages"],
  ["/src/routes/$.tsx", "the pages"],
  ["src/routes/_site.menu.tsx", "the Menu page"],
  ["/src/routes/wedding-cakes.val.ts", "the Wedding cakes page"],
  ["/src/routes/posts.$postId.tsx", "the Posts pages"],
  ["/src/routes/{-$locale}/about.tsx", "the About page"],
  ["/src/routes/__root.tsx", "the site's frame"],
  ["/src/routes/_site.tsx", "the site's frame"],
  ["/src/routes/api/$.ts", "the site's code"],
  // Next's.
  ["/app/page.tsx", "the front page"],
  ["/app/[locale]/page.tsx", "the front page"],
  ["/app/[slug]/page.tsx", "the pages"],
  ["/app/[[...slug]]/page.tsx", "the pages"],
  ["/src/app/(site)/menu/page.val.ts", "the Menu page"],
  ["/app/blogs/[blog]/page.val.ts", "the Blogs pages"],
  ["/app/layout.tsx", "the site's frame"],
  // The rest of a site.
  ["/src/components/WeddingCakes.tsx", "the Wedding cakes section"],
  ["/src/components/hero/index.tsx", "the Hero section"],
  ["/content/opening-hours.val.ts", "the Opening hours content"],
  ['/content/menu.val.ts?p="title"', "the Menu content"],
  ["/src/styles.css", "the styles"],
  ["package.json", "the packages"],
  ["/public/val/shop.jpg", "a picture"],
  ["/src/lib/utils.ts", "the site's code"],
])("%s is %s", (path, words) => {
  expect(pathWords(path)).toBe(words);
});

test("a call is about the files its arguments name", () => {
  expect(callPaths({ path: "/a.ts" })).toEqual(["/a.ts"]);
  expect(callPaths({ module_file_path: "/b.val.ts", patch: [] })).toEqual([
    "/b.val.ts",
  ]);
  expect(
    callPaths({ files: [{ path: "/a.ts", content: "" }, { path: "/b.ts" }] }),
  ).toEqual(["/a.ts", "/b.ts"]);
  expect(callPaths(undefined)).toEqual([]);
  expect(callPaths("{")).toEqual([]);
});

test("several files are the first, and how many more", () => {
  expect(
    callWords("write_files", [
      "/src/routes/menu.tsx",
      "/src/routes/menu.val.ts",
      "/src/styles.css",
      "/src/routes/index.tsx",
    ])?.doing,
  ).toBe("Writing the Menu page and 2 more");
});

describe("the first sentence", () => {
  test("only once it is whole", () => {
    expect(firstSentence("I'll start with", false)).toBeNull();
    // The stop is there, but it may be "3.5": the next letter says.
    expect(firstSentence("It takes 3.", false)).toBeNull();
    expect(firstSentence("It takes 3.5 hours. Then", false)).toBe(
      "It takes 3.5 hours.",
    );
    expect(firstSentence("I'll start with the hero", true)).toBe(
      "I'll start with the hero",
    );
  });
  test("ends with its line, without markdown's marks", () => {
    expect(firstSentence("## The **menu** first\nThen", false)).toBe(
      "The menu first",
    );
    expect(firstSentence("Now the `Hero`, see [it](/x). And", false)).toBe(
      "Now the Hero, see it.",
    );
    expect(firstSentence("Next, the menu:\n- cakes", false)).toBe(
      "Next, the menu.",
    );
  });
  test("nothing to say, or only code, is no sentence", () => {
    expect(firstSentence("", true)).toBeNull();
    expect(firstSentence("---\n", false)).toBeNull();
    expect(firstSentence("```ts\nconst a = 1;\n```", true)).toBeNull();
  });
  test("a long one is cut", () => {
    const long = firstSentence(`${"very ".repeat(60)}long.`, true);
    expect(long).toHaveLength(140);
    expect(long?.endsWith("…")).toBe(true);
  });
});

describe("callPaths", () => {
  test("write_files: the paths its files are under, a deleted one too", () => {
    expect(
      callPaths({
        files: { "/src/routes/menu.tsx": "…", "/src/old.tsx": null },
        message: "Adds the menu",
      }),
    ).toEqual(["/src/routes/menu.tsx", "/src/old.tsx"]);
  });
});
