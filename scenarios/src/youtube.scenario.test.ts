import { initVal } from "@valbuild/core";
import { defineExternal } from "@valbuild/server";
import { createWorld, moduleFilePathOf, type World } from "./world/createWorld";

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
 * Feasibility of a YouTube component: a channel's videos as a read-only
 * external record, and a section, linked to a component, that points at one.
 * See docs/plans/youtube-component.md. `test.failing` is a gap that plan
 * names: it goes red when the gap is closed, and then becomes a `test`.
 */

const { s, c, config } = initVal({});

const videosVal = c.define(
  "/content/youtube.val.ts",
  s
    .record(
      s
        .object({
          title: s.string(),
          channel: s.string(),
          publishedAt: s.string(),
          thumbnail: s.string(),
        })
        .preview(({ val }) => ({ title: val.title, subtitle: val.channel })),
    )
    .readonly()
    .external("youtube"),
  c.external(),
);

/** The component on the site: it needs the id, and nothing from YouTube. */
function YouTubeEmbed(props: { video: string; caption: string | null }) {
  return props.video;
}

const section = s
  .object({
    type: s.literal("youtube"),
    video: s.keyOf(videosVal),
    caption: s.string().nullable(),
  })
  .component(() => Promise.resolve({ default: YouTubeEmbed }), {
    name: "YouTube",
  });

const pageVal = c.define(
  "/content/page.val.ts",
  s.object({ sections: s.array(section) }),
  { sections: [{ type: "youtube", video: "vid2", caption: null }] },
);

type Video = {
  title: string;
  channel: string;
  publishedAt: string;
  thumbnail: string;
};

/**
 * YouTube, mocked: `listed` videos are the channel's, and `someoneElse` is a
 * public video that is found by id and never listed.
 */
function mockYouTube(listed: string[]) {
  const calls: string[] = [];
  const videoOf = (id: string): Video => ({
    title: `Video ${id}`,
    channel: "Val",
    publishedAt: "2026-12-01",
    thumbnail: "",
  });
  const adapter = {
    keys: async (args: { cursor: string | null; limit: number }) => {
      calls.push("keys");
      const from = Number(args.cursor ?? 0);
      const end = from + args.limit;
      return {
        keys: listed.slice(from, end),
        cursor: end < listed.length ? String(end) : null,
      };
    },
    get: async (ids: string[]) => {
      calls.push("get");
      const found: Record<string, Video> = {};
      for (const id of ids) {
        if (listed.includes(id) || id === "someoneElse") {
          found[id] = videoOf(id);
        }
      }
      return found;
    },
  };
  return { adapter, calls };
}

describe("a YouTube component", () => {
  let world: World | undefined;
  afterEach(async () => {
    await world?.dispose();
    world = undefined;
  });

  async function start() {
    const youtube = mockYouTube(["vid1", "vid2", "vid3"]);
    const { entry, modules } = defineExternal();
    world = await createWorld({
      config,
      modules: [videosVal, pageVal],
      server: "memory",
      external: modules({ youtube: entry(videosVal, youtube.adapter) }),
    });
    return { w: world, youtube };
  }

  test("a video that is not the channel's is still found by its id", async () => {
    const { w } = await start();
    const res = await w.externalStore.entries(videosVal, [
      "someoneElse",
      "deleted",
    ]);
    expect(res.json).toMatchObject({
      entries: [
        { key: "someoneElse", content: { title: "Video someoneElse" } },
        { key: "deleted", content: null },
      ],
    });
  });

  test("a page reads the section, and the video it points at, with one call to the store", async () => {
    const { w, youtube } = await start();
    const page = w.page("/", { draftMode: false });
    page.reads("video", async (val) => {
      const { sections } = await val.fetchVal(pageVal);
      return val.fetchValKey(videosVal, sections[0].video);
    });
    await w.observe();
    expect(w.frames.last("video")).toMatchObject({
      title: "Video vid2",
    });
    expect(youtube.calls).toEqual(["get"]);
  });

  /** What the Studio shows, and what stops a publish. */
  async function errorsOf(w: World) {
    const studio = await w.studio("editor");
    await studio.write(pageVal, [
      { op: "replace", path: ["sections", "0", "caption"], value: "Hi" },
    ]);
    await studio.system.validationStore.validate(moduleFilePathOf(pageVal));
    await w.settle();
    return studio.system.validationStore.surfacedErrors();
  }

  /*
   * The resolver looks the key up in the module's Source, which for an
   * external record is the marker: every reference is "missing", the closest
   * match is `_type`, and the page cannot be published.
   */
  test.failing("a reference to a video that exists is valid", async () => {
    const { w } = await start();
    expect(await errorsOf(w)).toEqual({});
  });
});
