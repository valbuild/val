import { Internal, initVal, type ValModule } from "@valbuild/core";
import { createFilePatch } from "../../packages/ui/spa/components/fields/createFilePatch";
import { createWorld, type Studio, type World } from "./world/createWorld";

// See `smoke.scenario.test.ts` and the README for these two.
jest.mock(
  "@tanstack/react-start/server",
  () => jest.requireActual("./world/tanstackStart"),
  { virtual: true },
);
jest.mock("../../packages/ui/spa/validation/schemaValidationBridge", () =>
  jest.requireActual("./world/noWorkerBridge"),
);

/**
 * The Validate page (`/val/validate`), pressed as an editor presses it:
 * "Check everything", **Fix**, **Fix everything**, **Undo**, and "Check
 * again" -- through the page's own actions (`validateActions.ts`), its own
 * rows (`buildValidateGroups`) and its own upload (`uploadLocalMediaFix`).
 *
 * The rule every test here holds the page to: **a row the page fixed does
 * not come back on the next check**, and a row it shows offers what can be
 * done about it. A Fix that "worked" and a check that then finds the same
 * thing again, with nothing left to press, is the failure these are about.
 *
 * Hosted is the case that matters most: a project made from a template on
 * admin.val.build keeps its files remote (`files: { remote: true }`), and
 * every image the template came with is still a local file in the site's
 * build, so the first thing an editor does on this page is Fix them all.
 */

/** A 1×1 PNG, and a second one with other bytes, so the two hash apart. */
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (ch) => ch.charCodeAt(0),
);
const PNG_2 = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (ch) => ch.charCodeAt(0),
);
const PDF = new TextEncoder().encode("%PDF-1.4 a test file");
const MP4 = new TextEncoder().encode("not really an mp4, but bytes");

const PNG_META = { width: 1, height: 1, mimeType: "image/png" };

/**
 * A template's media, as `tanstack/full` lays it out: an image directory
 * with alt text, a file directory, a page whose fields pick from both, and a
 * page field with an image of its own.
 */
function templateModules(config: { files?: { remote: true } }) {
  const { s, c, config: valConfig } = initVal(config);
  const imagesVal = c.define(
    "/src/media/images.val.ts",
    s.imagedir("/public/val/images", {
      accept: "image/*",
      alt: s.string().nullable(),
    }),
    {
      "/public/val/images/hero.png": { ...PNG_META, alt: "A hero" },
      "/public/val/images/card.png": { ...PNG_META, alt: null },
    },
  );
  const filesVal = c.define(
    "/src/media/files.val.ts",
    s.filedir("/public/val/files", { accept: "application/pdf" }),
    {
      "/public/val/files/guide.pdf": { mimeType: "application/pdf" },
    },
  );
  const videosVal = c.define(
    "/src/media/videos.val.ts",
    s.videodir("/public/val/videos", {
      accept: "video/*",
      alt: s.string().nullable(),
    }),
    {
      "/public/val/videos/dusk.mp4": {
        mimeType: "video/mp4",
        width: 1280,
        height: 640,
        duration: 8,
        alt: "Hills at dusk",
        poster: {
          path: "/public/val/videos/dusk-poster.png",
          ...PNG_META,
        },
        posterTime: 0,
      },
    },
  );
  const pageVal = c.define(
    "/src/routes/_site.index.val.ts",
    s.object({
      title: s.string(),
      hero: s.image(imagesVal),
      card: s.image(imagesVal).nullable(),
      guide: s.file(filesVal),
      clip: s.video(videosVal),
      logo: s.image(),
    }),
    {
      title: "Home",
      hero: { path: "/public/val/images/hero.png" },
      card: { path: "/public/val/images/card.png", alt: "Card" },
      guide: { path: "/public/val/files/guide.pdf" },
      clip: { path: "/public/val/videos/dusk.mp4" },
      logo: { path: "/public/val/logo.png", ...PNG_META },
    },
  );
  return {
    config: valConfig,
    modules: [imagesVal, filesVal, videosVal, pageVal] as ValModule<never>[],
    imagesVal,
    pageVal,
  };
}

const PUBLIC_FILES = {
  "/public/val/images/hero.png": PNG,
  "/public/val/images/card.png": PNG_2,
  "/public/val/files/guide.pdf": PDF,
  "/public/val/videos/dusk.mp4": MP4,
  "/public/val/videos/dusk-poster.png": PNG,
  "/public/val/logo.png": PNG,
};

/** A row as the page shows it, in the words a test can compare. */
function shown(studio: Studio) {
  return studio.validate.rows().map((row) => ({
    location: row.location,
    action: row.action.kind,
    ...(row.fixState ? { state: row.fixState.status } : {}),
    ...(row.fixState?.status === "failed"
      ? { failed: row.fixState.message }
      : {}),
  }));
}

/** The rows that still need something: what the top bar counts. */
function open(studio: Studio) {
  return shown(studio).filter(
    (row) => row.state !== "fixed" && row.state !== "resolved",
  );
}

/** What the page says the last check did. */
function runStatus(studio: Studio) {
  const run = studio.validate.run();
  return run.status === "failed" ? `failed: ${run.message}` : run.status;
}

let world: World | null = null;
afterEach(async () => {
  await world?.dispose();
  world = null;
});

/*
 * Both kinds of hosted project: one built from a repository the content
 * service reads (connected), and one made on admin.val.build from a
 * template (no repository: its server is wired at no commit, and the
 * template's files are only in the built site).
 */
describe.each([
  { repository: "connected" as const },
  { repository: "none" as const },
])(
  "hosted ($repository repository): a template's local files in a project with remote files",
  ({ repository }) => {
    const template = templateModules({ files: { remote: true } });

    const start = async () => {
      world = await createWorld({
        config: template.config,
        modules: template.modules,
        server: "http",
        publicFiles: PUBLIC_FILES,
        repository,
      });
      return world.studio("editor");
    };

    test("Check everything lists every local file, each with Fix", async () => {
      const studio = await start();
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      // One row each, and nothing else: in particular not "the file is gone"
      // with a Fix that removes the template's files from their directory.
      expect(shown(studio)).toEqual([
        { location: "/public/val/files/guide.pdf", action: "fix" },
        { location: "/public/val/images/hero.png", action: "fix" },
        { location: "/public/val/images/card.png", action: "fix" },
        { location: "/public/val/videos/dusk.mp4", action: "fix" },
        { location: "Logo", action: "fix" },
      ]);
    });

    test("Fix everything, then Check again: nothing is left", async () => {
      const studio = await start();
      await studio.validate.checkEverything();
      expect(open(studio).length).toBeGreaterThan(0);

      await studio.validate.fixEverything();
      expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
      expect(open(studio)).toEqual([]);

      await world!.settle();
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(shown(studio)).toEqual([]);
    });

    test("Check again straight after Fix everything, before the saves have landed: nothing is left", async () => {
      const studio = await start();
      await studio.validate.checkEverything();
      await studio.validate.fixEverything();

      // No `settle`: an editor presses Check again as soon as the rows say
      // "Fixed". The check has to be of what the page shows, fixes included.
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(shown(studio)).toEqual([]);
    });

    test("every row a check shows after Fix everything still offers something to do", async () => {
      // The weaker promise, for when the strong one above is broken: a row
      // with only **Open** on a file the page itself just moved leaves the
      // editor nowhere to go.
      const studio = await start();
      await studio.validate.checkEverything();
      await studio.validate.fixEverything();
      await world!.settle();
      await studio.validate.checkEverything();
      expect(open(studio).filter((row) => row.action !== "fix")).toEqual([]);
    });

    test("Fix everything twice in a row changes nothing the second time", async () => {
      const studio = await start();
      await studio.validate.checkEverything();
      await studio.validate.fixEverything();
      const patches = studio.system.patchStore.allRecords().length;
      await studio.validate.fixEverything();
      expect(studio.system.patchStore.allRecords().length).toBe(patches);
      expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
    });

    test("Undo a fix, then Check again: its row is back with Fix, and fixing it again clears it", async () => {
      const studio = await start();
      await studio.validate.checkEverything();
      await studio.validate.fixEverything();
      await world!.settle();

      const hero = studio.validate
        .rows()
        .find((row) => row.location === "/public/val/images/hero.png");
      expect(hero?.fixState?.status).toBe("fixed");
      await studio.validate.undo(hero!.id);
      await world!.settle();

      await studio.validate.checkEverything();
      expect(shown(studio)).toEqual([
        { location: "/public/val/images/hero.png", action: "fix" },
      ]);

      await studio.validate.fixEverything();
      await world!.settle();
      await studio.validate.checkEverything();
      expect(shown(studio)).toEqual([]);
    });

    test("an image uploaded in a field is not an error before it is published", async () => {
      // Not the template's files at all: what every hosted project does on its
      // first day. The bytes are in the pending change; the check must find
      // them there.
      const studio = await start();
      const destination = await studio.uploadDestination();
      if (destination.status !== "ready") {
        throw new Error(`uploads are not ready: ${destination.message}`);
      }
      const logoSchema = Internal.getSchema(template.pageVal)?.[
        "executeSerialize"
      ]();
      if (logoSchema?.type !== "object") throw new Error("expected an object");
      const schema = logoSchema.items.logo;
      if (schema.type !== "image") throw new Error("expected an image");
      const dataUrl = `data:image/png;base64,${Buffer.from(PNG_2).toString("base64")}`;
      const { patch } = await createFilePatch(
        ["logo"],
        dataUrl,
        "new-logo.png",
        Internal.getSHA256Hash(PNG_2),
        PNG_META,
        "image",
        { ...destination.remote, schema },
      );
      await studio.write(template.pageVal, patch, "image");
      await world!.settle();

      await studio.validate.checkEverything();
      expect(shown(studio).filter((row) => row.location === "Logo")).toEqual(
        [],
      );
    });
  },
);

describe("local development: a media directory whose entries disagree with their files", () => {
  test("Fix everything, then Check again: nothing is left", async () => {
    const { s, c, config } = initVal({});
    const imagesVal = c.define(
      "/src/media/images.val.ts",
      s.imagedir("/public/val/images", { accept: "image/*" }),
      {
        // Recorded wrong: the file is 1×1.
        "/public/val/images/hero.png": {
          width: 1200,
          height: 600,
          mimeType: "image/png",
          alt: null,
        },
        // Recorded, and gone from the disk.
        "/public/val/images/gone.png": { ...PNG_META, alt: null },
      },
    );
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image() }),
      // Recorded wrong too, in a field of its own.
      { logo: { path: "/public/val/logo.png", ...PNG_META, width: 3 } },
    );
    world = await createWorld({
      config,
      modules: [imagesVal, pageVal],
      server: "fs",
      publicFiles: {
        "/public/val/images/hero.png": PNG,
        "/public/val/logo.png": PNG,
      },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(open(studio).length).toBeGreaterThan(0);
    expect(open(studio).filter((row) => row.action !== "fix")).toEqual([]);

    await studio.validate.fixEverything();
    expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
    await world.settle();

    await studio.validate.checkEverything();
    expect(shown(studio)).toEqual([]);
  });
});

describe.each([
  { repository: "connected" as const },
  { repository: "none" as const },
])(
  "hosted ($repository repository): a project that keeps its files local",
  ({ repository }) => {
    const modulesWith = (logoWidth: number) => {
      const { s, c, config } = initVal({});
      const imagesVal = c.define(
        "/src/media/images.val.ts",
        s.imagedir("/public/val/images", { accept: "image/*" }),
        { "/public/val/images/hero.png": { ...PNG_META, alt: null } },
      );
      const pageVal = c.define(
        "/src/routes/_site.index.val.ts",
        s.object({ hero: s.image(imagesVal), logo: s.image() }),
        {
          hero: { path: "/public/val/images/hero.png" },
          logo: { path: "/public/val/logo.png", ...PNG_META, width: logoWidth },
        },
      );
      return {
        config,
        modules: [imagesVal, pageVal] as ValModule<never>[],
      };
    };
    const start = async (logoWidth: number) => {
      const { config, modules } = modulesWith(logoWidth);
      world = await createWorld({
        config,
        modules,
        server: "http",
        publicFiles: {
          "/public/val/images/hero.png": PNG,
          "/public/val/logo.png": PNG,
        },
        repository,
      });
      return world.studio("editor");
    };

    test("files that match what is recorded are not rows", async () => {
      // Each one read and compared, not reported as a check the server
      // cannot make ("Not implemented: image") with nothing to press.
      const studio = await start(1);
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(shown(studio)).toEqual([]);
    });

    if (repository === "connected") {
      test("a wrong width is found, fixed, and gone on the next check", async () => {
        const studio = await start(3);
        await studio.validate.checkEverything();
        expect(runStatus(studio)).toBe("done");
        expect(open(studio).map((row) => row.action)).toEqual(["fix"]);

        await studio.validate.fixEverything();
        expect(shown(studio).filter((row) => row.state === "failed")).toEqual(
          [],
        );
        await world!.settle();
        await studio.validate.checkEverything();
        expect(shown(studio)).toEqual([]);
      });
    }
  },
);

describe.each([
  { repository: "connected" as const },
  { repository: "none" as const },
])(
  "hosted ($repository repository): an image inside a `.jsonValues()` entry",
  ({ repository }) => {
    test("Fix, then Check again: nothing is left", async () => {
      const { s, c, config } = initVal({ files: { remote: true } });
      const postsVal = c.define(
        "/src/content/posts.val.ts",
        s
          .record(s.object({ title: s.string(), photo: s.image() }))
          .jsonValues(),
        {
          first: c.json(() =>
            Promise.resolve({
              default: {
                title: "First",
                photo: { path: "/public/val/first.png", ...PNG_META },
              },
            }),
          ),
        },
      );
      world = await createWorld({
        config,
        modules: [postsVal] as ValModule<never>[],
        server: "http",
        publicFiles: { "/public/val/first.png": PNG },
        repository,
      });
      const studio = await world.studio("editor");
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(open(studio).map((row) => row.action)).toEqual(["fix"]);

      await studio.validate.fixEverything();
      expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
      await world.settle();
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(shown(studio)).toEqual([]);
    });
  },
);

describe("hosted: a remote image whose ref is out of date and whose file cannot be downloaded", () => {
  test("Fix says it could not, and offers the field, rather than Fixed", async () => {
    const { s, c, config } = initVal({ files: { remote: true } });
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image() }),
      {
        logo: {
          path: "https://remote.val.build/file/p/proj/b/01/v/0.0.1/h/0000000000/f/111111111111/p/public/val/logo.png",
          ...PNG_META,
        },
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "http",
      repository: "none",
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(shown(studio)).toEqual([{ location: "Logo", action: "fix" }]);

    await studio.validate.fixEverything();
    // Not "Fixed": the server made no change, and said why.
    const [logo] = studio.validate.rows();
    expect(logo?.fixState).toEqual({
      status: "failed",
      message:
        "Nothing was changed: The file is no longer at its address (HTTP 404). Choose the file again.",
      action: "open",
    });
    // And Fix everything does not press it again: it did all it could.
    await studio.validate.fixEverything();
    expect(studio.system.patchStore.allRecords()).toEqual([]);
  });
});

describe("Fix everything pressed again while it is still at work", () => {
  test("makes each change once", async () => {
    const template = templateModules({ files: { remote: true } });
    world = await createWorld({
      config: template.config,
      modules: template.modules,
      server: "http",
      publicFiles: PUBLIC_FILES,
      repository: "none",
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    const rows = open(studio).length;

    await Promise.all([
      studio.validate.fixEverything(),
      studio.validate.fixEverything(),
    ]);
    expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
    const once = studio.system.patchStore.allRecords().length;

    await world.settle();
    await studio.validate.checkEverything();
    expect(shown(studio)).toEqual([]);
    // As many patches as one press makes: one more check of the same project
    // and one press gives the count to compare with.
    await world.dispose();
    world = await createWorld({
      config: template.config,
      modules: template.modules,
      server: "http",
      publicFiles: PUBLIC_FILES,
      repository: "none",
    });
    const fresh = await world.studio("editor");
    await fresh.validate.checkEverything();
    expect(open(fresh).length).toBe(rows);
    await fresh.validate.fixEverything();
    expect(once).toBe(fresh.system.patchStore.allRecords().length);
  });
});

describe.each([
  { repository: "connected" as const },
  { repository: "none" as const },
])(
  "hosted ($repository repository): fields that name a directory entry by its key",
  ({ repository }) => {
    test("follow the entry when Fix moves it to remote storage", async () => {
      const { s, c, config } = initVal({ files: { remote: true } });
      const imagesVal = c.define(
        "/src/media/images.val.ts",
        s.imagedir("/public/val/images", { accept: "image/*" }),
        { "/public/val/images/hero.png": { ...PNG_META, alt: null } },
      );
      const pageVal = c.define(
        "/src/routes/_site.index.val.ts",
        s.object({
          featured: s.keyOf(imagesVal),
          more: s.array(s.keyOf(imagesVal)),
        }),
        {
          featured: "/public/val/images/hero.png",
          more: ["/public/val/images/hero.png"],
        },
      );
      world = await createWorld({
        config,
        modules: [imagesVal, pageVal] as ValModule<never>[],
        server: "http",
        publicFiles: { "/public/val/images/hero.png": PNG },
        repository,
      });
      const studio = await world.studio("editor");
      await studio.validate.checkEverything();
      expect(shown(studio)).toEqual([
        { location: "/public/val/images/hero.png", action: "fix" },
      ]);

      await studio.validate.fixEverything();
      expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
      await world.settle();
      await studio.validate.checkEverything();
      expect(shown(studio)).toEqual([]);
    });
  },
);

describe("local development: an image with no size recorded, whose file is gone", () => {
  test("is listed as gone, with the field to choose it again, not a Fix that cannot work", async () => {
    const { s, c, config } = initVal({});
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image(), banner: s.image() }),
      {
        logo: { path: "/public/val/gone.png" },
        // There, so it is still Fix: recording its size is what fixes it.
        banner: { path: "/public/val/banner.png" },
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: { "/public/val/banner.png": PNG },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(
      studio.validate.rows().map((row) => ({
        location: row.location,
        message: row.message,
        action: row.action.kind,
      })),
    ).toEqual([
      {
        location: "Logo",
        message:
          "The image /public/val/gone.png is not in the project. Choose the image again.",
        action: "open",
      },
      {
        location: "Banner",
        message: "Image metadata is missing: width, height and mimeType.",
        action: "fix",
      },
    ]);

    await studio.validate.fixEverything();
    await world.settle();
    await studio.validate.checkEverything();
    expect(shown(studio)).toEqual([{ location: "Logo", action: "open" }]);
  });
});

describe("local development: an image a field does not accept", () => {
  test("is listed, with the field to choose another", async () => {
    const { s, c, config } = initVal({});
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image({ accept: "image/webp" }) }),
      { logo: { path: "/public/val/logo.png", ...PNG_META } },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: { "/public/val/logo.png": PNG },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(
      studio.validate.rows().map((row) => ({
        location: row.location,
        message: row.message,
        action: row.action.kind,
      })),
    ).toEqual([
      {
        location: "Logo",
        message:
          "This image is image/png, and this field takes image/webp. Choose another image.",
        action: "open",
      },
    ]);
  });
});

describe.each([
  { repository: "connected" as const, action: "command" },
  { repository: "none" as const, action: "open" },
])(
  "hosted ($repository repository): an error only `val validate --fix` can fix",
  ({ repository, action }) => {
    test(`offers ${action}`, async () => {
      // A remote image in a project that keeps its files local: the CLI
      // downloads it. Without a repository there is nowhere to run it.
      const { s, c, config } = initVal({});
      const pageVal = c.define(
        "/src/routes/_site.index.val.ts",
        s.object({ logo: s.image() }),
        {
          logo: {
            path: "https://remote.val.build/file/p/proj/b/01/v/0.0.1/h/0000000000/f/111111111111/p/public/val/logo.png",
            ...PNG_META,
          },
        },
      );
      world = await createWorld({
        config,
        modules: [pageVal] as ValModule<never>[],
        server: "http",
        repository,
      });
      const studio = await world.studio("editor");
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(shown(studio)).toEqual([{ location: "Logo", action }]);
    });
  },
);

describe("local development: a project with remote files and no project id", () => {
  test("Fix says what is missing and where it comes from", async () => {
    const { s, c, config } = initVal({ files: { remote: true } });
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image() }),
      { logo: { path: "/public/val/logo.png", ...PNG_META } },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: { "/public/val/logo.png": PNG },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(shown(studio)).toEqual([{ location: "Logo", action: "fix" }]);
    await studio.validate.fixEverything();
    expect(studio.validate.rows()[0]?.fixState).toEqual({
      status: "failed",
      message: expect.stringContaining("https://admin.val.build"),
      action: "none",
    });
  });
});

describe("local development: images in rich text whose recorded details are wrong", () => {
  test("are found, fixed, and gone on the next check", async () => {
    const { s, c, config } = initVal({});
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ body: s.richtext({ img: true }) }),
      {
        body: [
          {
            tag: "p",
            children: [
              // Recorded 50 wide: the file is 1×1.
              {
                tag: "img",
                src: { path: "/public/val/wide.png", ...PNG_META, width: 50 },
              },
              // Recorded as a JPEG: the file is a PNG.
              {
                tag: "img",
                src: {
                  path: "/public/val/typed.png",
                  ...PNG_META,
                  mimeType: "image/jpeg",
                },
              },
            ],
          },
        ],
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: {
        "/public/val/wide.png": PNG,
        "/public/val/typed.png": PNG_2,
      },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(open(studio).length).toBe(2);
    expect(open(studio).filter((row) => row.action !== "fix")).toEqual([]);

    await studio.validate.fixEverything();
    expect(shown(studio).filter((row) => row.state === "failed")).toEqual([]);
    await world.settle();
    await studio.validate.checkEverything();
    expect(shown(studio)).toEqual([]);
  });
});

describe("hosted: a remote image in rich text whose ref is out of date", () => {
  test("is found, as the same image in a field is", async () => {
    const { s, c, config } = initVal({ files: { remote: true } });
    const stale =
      "https://remote.val.build/file/p/proj/b/01/v/0.0.1/h/0000000000/f/111111111111/p/public/val/logo.png";
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ logo: s.image(), body: s.richtext({ img: true }) }),
      {
        logo: { path: stale, ...PNG_META },
        body: [
          {
            tag: "p",
            children: [{ tag: "img", src: { path: stale, ...PNG_META } }],
          },
        ],
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "http",
      repository: "none",
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(shown(studio)).toEqual([
      { location: "Body / 0 / Children / 0 / Src", action: "fix" },
      { location: "Logo", action: "fix" },
    ]);

    // Its file is not at the address either: Fix says so for both, the
    // same way, rather than "no longer there" for the one in rich text.
    await studio.validate.fixEverything();
    const states = studio.validate.rows().map((row) => row.fixState);
    expect(states[0]).toEqual(states[1]);
    expect(states[0]).toMatchObject({ status: "failed", action: "open" });
  });
});

/** What a row says, and what it offers. */
function said(studio: Studio) {
  return studio.validate.rows().map((row) => ({
    location: row.location,
    message: row.message,
    action: row.action.kind,
  }));
}

const VIDEO_META = {
  mimeType: "video/mp4",
  width: 1,
  height: 1,
  duration: 1,
};

describe("local development: a video whose files are gone, or whose poster is not what it says", () => {
  test("each file is listed, with the field to choose it again", async () => {
    const { s, c, config } = initVal({});
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ intro: s.video(), outro: s.video() }),
      {
        intro: { path: "/public/val/gone.mp4", ...VIDEO_META },
        outro: {
          path: "/public/val/outro.mp4",
          ...VIDEO_META,
          poster: {
            path: "/public/val/outro-poster.png",
            width: 800,
            height: 600,
            mimeType: "image/png",
          },
          captions: [
            { path: "/public/val/outro-en.vtt", srclang: "en" },
            { path: "/public/val/outro-nb.vtt", srclang: "nb" },
          ],
        },
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: {
        "/public/val/outro.mp4": MP4,
        "/public/val/outro-poster.png": PNG,
        "/public/val/outro-en.vtt": new TextEncoder().encode("WEBVTT\n"),
      },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(said(studio)).toEqual([
      {
        location: "Intro",
        message:
          "The video /public/val/gone.mp4 is not in the project. Choose the video again.",
        action: "open",
      },
      {
        location: "Outro",
        message:
          "The poster does not match its file: width 800 → 1, height 600 → 1. Take the poster again.",
        action: "open",
      },
      {
        location: "Outro",
        message:
          "The subtitle track nb /public/val/outro-nb.vtt is not in the project. Choose it again, or remove the track.",
        action: "open",
      },
    ]);
  });
});

describe.each([
  {
    repository: "connected" as const,
    // Any ref can be edited by hand in a repository, so each is asked.
    rows: [
      {
        location: "Intro",
        message:
          "The video is not at its address: remote.val.build answered 404.",
        action: "open",
      },
      {
        location: "Intro",
        message:
          "The poster is not at its address: remote.val.build answered 404.",
        action: "open",
      },
    ],
  },
  {
    repository: "none" as const,
    // Only the Studio writes a managed project's refs: one published ref
    // answers for its host, as for an image.
    rows: [
      {
        location: "remote.val.build",
        message: expect.stringContaining(
          "remote.val.build does not have the files it is asked for.",
        ),
        action: "try-again",
      },
    ],
  },
])(
  "hosted ($repository repository): a remote video its host does not have",
  ({ repository, rows }) => {
    test("the video and its poster are asked of the host, as an image is", async () => {
      const { s, c, config } = initVal({ files: { remote: true } });
      const ref = (file: string) =>
        `https://remote.val.build/file/p/proj/b/01/v/0.0.1/h/0000000000/f/111111111111/p/public/val/${file}`;
      const pageVal = c.define(
        "/src/routes/_site.index.val.ts",
        s.object({ intro: s.video() }),
        {
          intro: {
            path: ref("intro.mp4"),
            ...VIDEO_META,
            poster: { path: ref("intro-poster.png"), ...PNG_META },
          },
        },
      );
      world = await createWorld({
        config,
        modules: [pageVal] as ValModule<never>[],
        server: "http",
        repository,
      });
      const studio = await world.studio("editor");
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      expect(said(studio)).toEqual(rows);
    });
  },
);

describe.each([
  { repository: "connected" as const },
  { repository: "none" as const },
])(
  "hosted ($repository repository): a local video with a caption track whose file is gone",
  ({ repository }) => {
    test("Fix says which file, and offers the field", async () => {
      const { s, c, config } = initVal({ files: { remote: true } });
      const pageVal = c.define(
        "/src/routes/_site.index.val.ts",
        s.object({ intro: s.video() }),
        {
          intro: {
            path: "/public/val/intro.mp4",
            ...VIDEO_META,
            captions: [
              { path: "/public/val/intro-en.vtt", srclang: "en" },
              { path: "/public/val/gone.vtt", srclang: "nb" },
            ],
          },
        },
      );
      world = await createWorld({
        config,
        modules: [pageVal] as ValModule<never>[],
        server: "http",
        repository,
        publicFiles: {
          "/public/val/intro.mp4": MP4,
          "/public/val/intro-en.vtt": new TextEncoder().encode("WEBVTT\n"),
        },
      });
      const studio = await world.studio("editor");
      await studio.validate.checkEverything();
      expect(runStatus(studio)).toBe("done");
      const fixable = shown(studio).filter((row) => row.action === "fix");
      expect(fixable.length).toBeGreaterThan(0);

      await studio.validate.fixEverything();
      const failed = studio.validate
        .rows()
        .map((row) => row.fixState)
        .filter((state) => state?.status === "failed");
      expect(failed).toEqual([
        {
          status: "failed",
          message: expect.stringContaining("gone.vtt"),
          action: "open",
        },
      ]);
    });
  },
);

describe("local development: fields picking an entry that Fix removed from its directory", () => {
  test("are listed on the next check, with the field to choose another", async () => {
    const { s, c, config } = initVal({});
    const imagesVal = c.define(
      "/src/media/images.val.ts",
      s.imagedir("/public/val/images", { accept: "image/*" }),
      {
        "/public/val/images/gone.png": { ...PNG_META, alt: null },
        "/public/val/images/kept.png": { ...PNG_META, alt: null },
      },
    );
    const fontsVal = c.define(
      "/src/media/fonts.val.ts",
      s.fontdir("/public/val/fonts"),
      {
        "/public/val/fonts/gone.woff2": { mimeType: "font/woff2" },
      },
    );
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({
        logo: s.image(imagesVal),
        banner: s.image(imagesVal),
        body: s.richtext({ img: s.image(imagesVal) }),
        heading: s.font(fontsVal),
      }),
      {
        logo: { path: "/public/val/images/gone.png" },
        banner: { path: "/public/val/images/kept.png" },
        body: [
          {
            tag: "p",
            children: [
              { tag: "img", src: { path: "/public/val/images/gone.png" } },
            ],
          },
        ],
        heading: { path: "/public/val/fonts/gone.woff2" },
      },
    );
    world = await createWorld({
      config,
      modules: [imagesVal, fontsVal, pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: { "/public/val/images/kept.png": PNG },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(shown(studio)).toEqual([
      { location: "/public/val/fonts/gone.woff2", action: "fix" },
      { location: "/public/val/images/gone.png", action: "fix" },
    ]);

    await studio.validate.fixEverything();
    await world.settle();
    await studio.validate.checkEverything();
    expect(said(studio)).toEqual([
      {
        location: "Logo",
        message:
          "The gallery does not have an image at '/public/val/images/gone.png'. Choose another image.",
        action: "open",
      },
      {
        location: "Body / 0 / Children / 0 / Src",
        message:
          "The gallery does not have an image at '/public/val/images/gone.png'. Choose another image.",
        action: "open",
      },
      {
        location: "Heading",
        message:
          "The gallery does not have a file at '/public/val/fonts/gone.woff2'. Choose another file.",
        action: "open",
      },
    ]);
  });
});

describe("local development: video files inside a `.jsonValues()` entry", () => {
  test("are checked like the same video in a module's own source", async () => {
    const { s, c, config } = initVal({});
    const postsVal = c.define(
      "/src/content/posts.val.ts",
      s.record(s.object({ intro: s.video() })).jsonValues(),
      {
        first: c.json(() =>
          Promise.resolve({
            default: {
              intro: {
                path: "/public/val/intro.mp4",
                ...VIDEO_META,
                captions: [{ path: "/public/val/gone.vtt", srclang: "en" }],
              },
            },
          }),
        ),
      },
    );
    world = await createWorld({
      config,
      modules: [postsVal] as ValModule<never>[],
      server: "fs",
      publicFiles: { "/public/val/intro.mp4": MP4 },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(
      said(studio).map(({ message, action }) => ({ message, action })),
    ).toEqual([
      {
        message:
          "The subtitle track en /public/val/gone.vtt is not in the project. Choose it again, or remove the track.",
        action: "open",
      },
    ]);
  });
});

describe("local development: a video directory's default poster and captions, and a poster that is not an image", () => {
  test("are listed, and one bad file does not stop the check", async () => {
    const { s, c, config } = initVal({});
    const videosVal = c.define(
      "/src/media/videos.val.ts",
      s.videodir("/public/val/videos", { accept: "video/*" }),
      {
        "/public/val/videos/dusk.mp4": {
          ...VIDEO_META,
          alt: null,
          poster: {
            path: "/public/val/videos/gone-poster.png",
            ...PNG_META,
          },
          captions: [{ path: "/public/val/videos/gone.vtt", srclang: "en" }],
        },
      },
    );
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ outro: s.video() }),
      {
        outro: {
          path: "/public/val/outro.mp4",
          ...VIDEO_META,
          poster: { path: "/public/val/broken.png", ...PNG_META },
        },
      },
    );
    world = await createWorld({
      config,
      modules: [videosVal, pageVal] as ValModule<never>[],
      server: "fs",
      publicFiles: {
        "/public/val/videos/dusk.mp4": MP4,
        "/public/val/outro.mp4": MP4,
        "/public/val/broken.png": new TextEncoder().encode("not an image"),
      },
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(
      said(studio).map(({ message, action }) => ({ message, action })),
    ).toEqual([
      {
        message:
          "The poster /public/val/videos/gone-poster.png is not in the project. Take the poster again.",
        action: "open",
      },
      {
        message:
          "The subtitle track en /public/val/videos/gone.vtt is not in the project. Choose it again, or remove the track.",
        action: "open",
      },
      {
        message:
          "The poster /public/val/broken.png could not be read as an image. Take the poster again.",
        action: "open",
      },
    ]);
  });
});

describe("hosted (connected repository): remote subtitles and captions in the same language", () => {
  test("are each asked of the host", async () => {
    const { s, c, config } = initVal({ files: { remote: true } });
    const ref = (file: string) =>
      `https://remote.val.build/file/p/proj/b/01/v/0.0.1/h/0000000000/f/111111111111/p/public/val/${file}`;
    const pageVal = c.define(
      "/src/routes/_site.index.val.ts",
      s.object({ intro: s.video() }),
      {
        intro: {
          path: ref("intro.mp4"),
          ...VIDEO_META,
          captions: [
            { path: ref("intro-en.vtt"), srclang: "en" },
            { path: ref("intro-en-cc.vtt"), srclang: "en", kind: "captions" },
          ],
        },
      },
    );
    world = await createWorld({
      config,
      modules: [pageVal] as ValModule<never>[],
      server: "http",
      repository: "connected",
    });
    const studio = await world.studio("editor");
    await studio.validate.checkEverything();
    expect(runStatus(studio)).toBe("done");
    expect(said(studio).map((row) => row.message)).toEqual([
      "The video is not at its address: remote.val.build answered 404.",
      "The subtitle track en is not at its address: remote.val.build answered 404.",
      "The caption track en is not at its address: remote.val.build answered 404.",
    ]);
  });
});
