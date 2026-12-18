import {
  IMAGE_TOOLS_OFF,
  cutRegions,
  featuresOf,
  filesMatching,
  memoryProject,
  removeFeatures,
  resolveRemoval,
  type FeaturesInput,
} from "./templateFeatures";
import { featuresFromCatalog } from "./templateFeatures/index";

/**
 * The same cases as `scripts/features.test.mjs` in valbuild/templates, whose
 * `features.mjs` is the reference this is kept equal to.
 */

function expectEqual(actual: unknown, expected: unknown) {
  expect(actual).toEqual(expected);
}

/** A file that has to be there. */
function text(project: { read(path: string): string | null }, file: string) {
  const value = project.read(file);
  if (value === null) throw new Error(`${file} is gone`);
  return value;
}

function expectTruthy(value: unknown) {
  expect(value).toBeTruthy();
}

const template: { features: FeaturesInput; regenerate: unknown } = {
  regenerate: { script: "generate-routes", files: ["src/routeTree.gen.ts"] },
  features: {
    removable: [
      {
        id: "blog",
        name: "Blog",
        description: "A blog",
        removes: "The blog",
        requires: [],
        paths: ["src/blog", "src/routes/_site.blog.*", "public/avatar-*.svg"],
        dependencies: [],
        scripts: [],
        regions: ["src/nav.tsx", "README.md"],
      },
      {
        id: "storybook",
        name: "Storybook",
        description: "Storybook",
        removes: "Storybook",
        requires: [],
        paths: [".storybook", "src/**/*.stories.tsx"],
        dependencies: ["storybook"],
        scripts: ["storybook"],
        regions: [],
      },
    ],
    mcp: {
      paths: ["src/mcp.ts"],
      dependencies: ["sharp", "mcp-handler"],
      docs: ["README.md"],
    },
    imageUploads: {
      file: "src/images.ts",
      dependencies: ["sharp"],
    },
  },
};

const files = (): Record<string, string> => ({
  "package.json": `${JSON.stringify(
    {
      scripts: { dev: "vite", storybook: "storybook dev" },
      dependencies: { react: "^19", sharp: "^0.35", "mcp-handler": "^2" },
      devDependencies: { storybook: "^10" },
    },
    null,
    2,
  )}\n`,
  "pnpm-workspace.yaml":
    'allowBuilds:\n  "esbuild": true\n  "sharp": true\n\noverrides:\n  "sharp": "1"\n',
  "src/blog/Post.tsx": "export const Post = 1;\n",
  "src/blog/Post.stories.tsx": "export default {};\n",
  "src/routes/_site.blog.index.tsx": "x\n",
  "src/routes/_site.index.tsx": "x\n",
  "src/Button.stories.tsx": "export default {};\n",
  ".storybook/main.ts": "x\n",
  "public/avatar-ada.svg": "<svg/>",
  "src/mcp.ts": "x\n",
  "src/images.ts": "import sharp from 'sharp';\n",
  "src/nav.tsx": [
    "<nav>",
    "  <a>Home</a>",
    "  {/* val:blog:start */}",
    "  <a>Blog</a>",
    "  {/* val:blog:end */}",
    "</nav>",
    "",
  ].join("\n"),
  "README.md": [
    "# Site",
    "",
    "<!-- val:blog:start -->",
    "",
    "## The blog",
    "",
    "<!-- val:blog:end -->",
    "",
    "## Running it",
    "",
    "<!-- val:mcp:start -->",
    "",
    "## MCP",
    "",
    "<!-- val:mcp:end -->",
    "",
  ].join("\n"),
});

test("a region is cut from its start line to its end line", () => {
  const { text, cut, problems } = cutRegions(files()["src/nav.tsx"], ["blog"]);
  expectEqual(problems, []);
  expectEqual(cut, true);
  expectEqual(text, "<nav>\n  <a>Home</a>\n</nav>\n");
});

test("a kept feature's markers stay, so it can be removed later", () => {
  const source = files()["src/nav.tsx"];
  expectEqual(cutRegions(source, ["docs"]), {
    text: source,
    cut: false,
    problems: [],
  });
});

test("every comment syntax is a marker", () => {
  const text = [
    "a",
    "// val:x:start",
    "b",
    "// val:x:end",
    "/* val:x:start */",
    "c",
    "/* val:x:end */",
    "# val:x:start",
    "d",
    "# val:x:end",
    "e",
  ].join("\n");
  expectEqual(cutRegions(text, ["x"]).text, "a\ne");
});

test("nested regions go when either feature does", () => {
  const text = [
    "a",
    "// val:x:start",
    "b",
    "// val:y:start",
    "c",
    "// val:y:end",
    "// val:x:end",
    "d",
  ].join("\n");
  expectEqual(
    cutRegions(text, ["y"]).text,
    "a\n// val:x:start\nb\n// val:x:end\nd",
  );
  expectEqual(cutRegions(text, ["x"]).text, "a\nd");
});

test("a cut between two blank lines leaves one", () => {
  expectEqual(
    cutRegions(files()["README.md"], ["blog", "mcp"]).text,
    "# Site\n\n## Running it\n",
  );
});

test("markers that do not pair up are not cut at a guess", () => {
  for (const text of [
    "// val:x:start\na",
    "a\n// val:x:end",
    "// val:x:start\n// val:y:start\n// val:x:end\n// val:y:end",
  ]) {
    const result = cutRegions(text, ["x"]);
    expectEqual(result.text, text);
    expectEqual(result.cut, false);
    expect(result.problems.length).toBeGreaterThan(0);
  }
});

test("a marker is a line of its own, not a mention", () => {
  const text = 'const s = "// val:x:start";\n// see val:x:end\n';
  expectEqual(cutRegions(text, ["x"]).problems, []);
  expectEqual(cutRegions(text, ["x"]).text, text);
});

test("globs: * within a segment, ** across them", () => {
  const all = Object.keys(files());
  expectEqual(filesMatching(all, "src/**/*.stories.tsx").sort(), [
    "src/Button.stories.tsx",
    "src/blog/Post.stories.tsx",
  ]);
  expectEqual(filesMatching(all, "src/routes/_site.blog.*"), [
    "src/routes/_site.blog.index.tsx",
  ]);
  expectEqual(filesMatching(all, "src/blog"), [
    "src/blog/Post.tsx",
    "src/blog/Post.stories.tsx",
  ]);
  expectEqual(filesMatching(all, "src/bl"), []);
});

test("removing a feature removes what requires it", () => {
  expectEqual(resolveRemoval(featuresOf(template.features), ["mcp"]), {
    ids: ["mcp", "imageUploads"],
    unknown: [],
  });
  expectEqual(
    resolveRemoval(featuresOf(template.features), ["imageUploads", "nope"]),
    {
      ids: ["imageUploads"],
      unknown: ["nope"],
    },
  );
});

test("blog: its files and regions go, nothing else", () => {
  const project = memoryProject(files());
  const result = removeFeatures(project, template, ["blog"]);
  expectEqual(result.removed, ["blog"]);
  expectEqual(result.deleted, [
    "public/avatar-ada.svg",
    "src/blog/Post.stories.tsx",
    "src/blog/Post.tsx",
    "src/routes/_site.blog.index.tsx",
  ]);
  expectEqual(result.changed, ["README.md", "src/nav.tsx"]);
  expectEqual(result.regenerate, true);
  expectEqual(project.read("package.json"), files()["package.json"]);
  expectTruthy(project.read(".storybook/main.ts"));
});

test("storybook: globbed files, a dependency and a script", () => {
  const project = memoryProject(files());
  removeFeatures(project, template, ["storybook"], { dropDependencies: true });
  const pkg = JSON.parse(text(project, "package.json"));
  expectEqual(pkg.scripts, { dev: "vite" });
  expectEqual(pkg.devDependencies, {});
  expectEqual(project.read("src/Button.stories.tsx"), null);
  expectEqual(project.read(".storybook/main.ts"), null);
  expectTruthy(project.read("src/blog/Post.tsx"));
});

test("imageUploads: the file is replaced, sharp goes from both lists", () => {
  const project = memoryProject(files());
  removeFeatures(project, template, ["imageUploads"], {
    dropDependencies: true,
  });
  expectEqual(project.read("src/images.ts"), IMAGE_TOOLS_OFF);
  expectEqual(JSON.parse(text(project, "package.json")).dependencies, {
    react: "^19",
    "mcp-handler": "^2",
  });
  expectEqual(
    project.read("pnpm-workspace.yaml"),
    'allowBuilds:\n  "esbuild": true\n\noverrides:\n  "sharp": "1"\n',
  );
});

test("mcp: takes imageUploads with it, and its docs region", () => {
  const project = memoryProject(files());
  const result = removeFeatures(project, template, ["mcp"]);
  expectEqual(result.removed, ["mcp", "imageUploads"]);
  expectEqual(project.read("src/mcp.ts"), null);
  expectTruthy(!text(project, "README.md").includes("## MCP"));
  expectTruthy(text(project, "README.md").includes("## The blog"));
});

test("mcp: the image tools file goes too, even listed only under imageUploads", () => {
  const project = memoryProject(files());
  const result = removeFeatures(project, template, ["mcp"]);
  expectEqual(project.read("src/images.ts"), null);
  expectTruthy(result.deleted.includes("src/images.ts"));
});

test("by default package.json and allowBuilds stay the template's", () => {
  const project = memoryProject(files());
  const result = removeFeatures(project, template, ["storybook", "mcp"]);
  expectEqual(project.read("package.json"), files()["package.json"]);
  expectEqual(
    project.read("pnpm-workspace.yaml"),
    files()["pnpm-workspace.yaml"],
  );
  expectEqual(project.read(".storybook/main.ts"), null);
  expectEqual(project.read("src/mcp.ts"), null);
  expectEqual(result.keptDependencies, ["storybook", "sharp", "mcp-handler"]);
  expectEqual(result.keptScripts, ["storybook"]);
  expectTruthy(!result.changed.includes("package.json"));
});

test("nothing to remove changes nothing", () => {
  const project = memoryProject(files());
  const result = removeFeatures(project, template, []);
  expectEqual(result, {
    removed: [],
    unknown: [],
    changed: [],
    deleted: [],
    regenerate: false,
    problems: [],
    keptDependencies: [],
    keptScripts: [],
  });
  expectEqual(Object.fromEntries(project.files), files());
});

/**
 * The catalog writes a template's features as a map by id (`features.blog`,
 * `features.mcp`, …), not in the shape `removeFeatures` takes. Whatever reads
 * the catalog outside the CLI goes through `featuresFromCatalog`, exported
 * beside the removal, so it converts it the way `npm create` does.
 */
describe("featuresFromCatalog", () => {
  const catalogShaped = {
    mcp: template.features.mcp,
    imageUploads: template.features.imageUploads,
    blog: {
      name: "Blog",
      description: "A blog",
      removes: "The blog",
      paths: ["src/blog", "src/routes/_site.blog.*", "public/avatar-*.svg"],
      regions: ["src/nav.tsx", "README.md"],
    },
  };

  test("a catalog entry's features remove what they name", () => {
    const converted = featuresFromCatalog(catalogShaped);
    if (!converted.ok) throw new Error(converted.error);
    const project = memoryProject(files());
    const result = removeFeatures(project, { features: converted.features }, [
      "blog",
    ]);
    expectEqual(result.unknown, []);
    expectEqual(result.removed, ["blog"]);
    expectEqual(project.read("src/blog/Post.tsx"), null);
    expectEqual(text(project, "src/nav.tsx"), "<nav>\n  <a>Home</a>\n</nav>\n");
  });

  test("passed as it is, a catalog map is not the runner's shape", () => {
    // Why the conversion is exported: without it, blog is "unknown".
    const project = memoryProject(files());
    const result = removeFeatures(
      project,
      { features: catalogShaped as unknown as FeaturesInput },
      ["blog"],
    );
    expectEqual(result.unknown, ["blog"]);
  });

  test("refuses what npm create refuses", () => {
    expectEqual(featuresFromCatalog("blog"), {
      ok: false,
      error: "an invalid features value",
    });
    expectEqual(featuresFromCatalog({ blog: { paths: ["../outside"] } }), {
      ok: false,
      error: "an invalid blog feature",
    });
    expectEqual(
      featuresFromCatalog({ imageUploads: template.features.imageUploads }),
      {
        ok: false,
        error: "image uploads without the MCP endpoint that serves them",
      },
    );
    expectEqual(featuresFromCatalog({ blog: { requires: ["docs"] } }), {
      ok: false,
      error: "a blog feature that requires docs, which it does not have",
    });
    expectEqual(featuresFromCatalog(undefined), { ok: true, features: {} });
  });
});
