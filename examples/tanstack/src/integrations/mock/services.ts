/*
 * The services, faked: each takes the request the real one would get and
 * answers in its shape, so `functions.ts` is the code that would run with a
 * key. Only what the examples read is here.
 */
type Service = (url: string, init?: RequestInit) => Promise<Response>;

/** Services are not instant, and an editor should be seen waiting for one. */
const soon = () => new Promise((resolve) => setTimeout(resolve, 200));

const matches = (query: string, ...texts: string[]) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = texts.join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
};

const PLACES = [
  ["Torggata 15", "0181 Oslo, Norway", 59.9152, 10.7512],
  ["Torgallmenningen 8", "5014 Bergen, Norway", 60.3921, 5.3242],
  ["Karl Johans gate 22", "0159 Oslo, Norway", 59.9127, 10.7401],
  ["Thorvald Meyers gate 40", "0552 Oslo, Norway", 59.9233, 10.7588],
  ["Kongens gate 14", "7011 Trondheim, Norway", 63.4297, 10.3936],
  ["Storgata 73", "9008 Tromsø, Norway", 69.6496, 18.9553],
] as const;

export const fakeMapbox: Service = async (url) => {
  await soon();
  const query = new URL(url).searchParams.get("q") ?? "";
  return Response.json({
    type: "FeatureCollection",
    features: PLACES.filter(([name, place]) => matches(query, name, place)).map(
      ([name, place, latitude, longitude]) => ({
        type: "Feature",
        properties: {
          mapbox_id: `demo.${name}`,
          feature_type: "address",
          name,
          place_formatted: place,
          coordinates: { latitude, longitude },
        },
      }),
    ),
  });
};

const PRODUCTS = [
  ["8001", "fjord-mug", "Fjord mug", "289.0"],
  ["8002", "stoneware-bowl", "Stoneware bowl", "349.0"],
  ["8003", "tea-pot-graphite", "Teapot, graphite", "890.0"],
  ["8004", "linen-apron", "Linen apron", "549.0"],
  ["8005", "serving-plate", "Serving plate", "620.0"],
].map(([id, handle, title, amount]) => ({
  id: `gid://shopify/Product/${id}`,
  handle,
  title,
  featuredImage: { url: `/mock/art/${handle}.svg` },
  priceRange: { minVariantPrice: { amount, currencyCode: "NOK" } },
}));

export const fakeShopify: Service = async (_url, init) => {
  await soon();
  const { variables }: { variables: { query?: string; id?: string } } =
    JSON.parse(String(init?.body));
  if (variables.id !== undefined) {
    return Response.json({
      data: {
        product: PRODUCTS.find(({ id }) => id === variables.id) ?? null,
      },
    });
  }
  return Response.json({
    data: {
      products: {
        edges: PRODUCTS.filter(({ title }) =>
          matches(variables.query ?? "", title ?? ""),
        ).map((node) => ({ node })),
      },
    },
  });
};

/** Uploads the fake Mux was asked for, and when the last byte came. */
const uploads = new Map<string, { doneAt: number | null }>();
/** How long it pretends to work on a video. */
const PREPARING_MS = 4000;

export const fakeMux: Service = async (url, init) => {
  await soon();
  const [kind, id] = new URL(url).pathname.split("/").slice(3);
  if (kind === "uploads" && init?.method === "POST") {
    const created = `up${uploads.size + 1}x${Date.now().toString(36)}`;
    uploads.set(created, { doneAt: null });
    return Response.json(
      {
        data: {
          id: created,
          status: "waiting",
          timeout: 3600,
          url: `/mock/mux/${created}`,
        },
      },
      { status: 201 },
    );
  }
  const upload = uploads.get(id ?? "");
  if (upload === undefined) return new Response(null, { status: 404 });
  if (kind === "uploads") {
    return Response.json({
      data:
        upload.doneAt === null
          ? { id, status: "waiting" }
          : { id, status: "asset_created", asset_id: id },
    });
  }
  const ready =
    upload.doneAt !== null && Date.now() - upload.doneAt > PREPARING_MS;
  return Response.json({
    data: ready
      ? {
          id,
          status: "ready",
          duration: 42.3,
          playback_ids: [{ id: `demo-${id}`, policy: "public" }],
        }
      : { id, status: "preparing" },
  });
};

/** One chunk of a video, sent by Mux's uploader. 308: it wants the next one. */
export async function receiveMuxChunk(
  id: string,
  request: Request,
): Promise<Response> {
  const upload = uploads.get(id);
  if (upload === undefined) return new Response(null, { status: 404 });
  await request.arrayBuffer(); // and nothing is kept
  await soon();
  const range = /bytes \d+-(\d+)\/(\d+)/.exec(
    request.headers.get("content-range") ?? "",
  );
  if (range && Number(range[1]) + 1 < Number(range[2])) {
    return new Response(null, {
      status: 308,
      headers: { Range: `bytes=0-${range[1]}` },
    });
  }
  upload.doneAt = Date.now();
  return new Response(null, { status: 200 });
}

const VIDEOS = [
  ["demoGlaze01", "Glazing for beginners"],
  ["demoWheel02", "Centring clay on the wheel"],
  ["demoKiln003", "What happens inside the kiln"],
  ["demoTour004", "A tour of the workshop"],
] as const;

export const fakeYouTube: Service = async (url) => {
  await soon();
  const { pathname, searchParams } = new URL(url);
  const snippet = (title: string) => ({
    title,
    channelTitle: "Fjord Ceramics",
  });
  if (pathname === "/oembed") {
    const link = searchParams.get("url") ?? "";
    const video = VIDEOS.find(([id]) => link.endsWith(id));
    return video
      ? Response.json({ title: video[1], author_name: "Fjord Ceramics" })
      : new Response("Not Found", { status: 404 });
  }
  return Response.json({
    items: VIDEOS.filter(([, title]) =>
      matches(searchParams.get("q") ?? "", title),
    ).map(([videoId, title]) => ({
      id: { kind: "youtube#video", videoId },
      snippet: snippet(title),
    })),
  });
};

const POSTS = [
  ["1001", "Open studio on Saturday, 11 to 4. Come and throw a bowl."],
  [
    "1002",
    "Second firing of the week.\nThe blue came out &amp; it is better than last time.",
  ],
  ["1003", "The kiln is cooling. No peeking until tomorrow."],
  ["1004", "Two places left in the spring workshop."],
] as const;

/** X's oEmbed and search, for an account that does not exist. */
export const fakeX: Service = async (url) => {
  await soon();
  const { pathname, searchParams } = new URL(url);
  if (pathname === "/2/tweets/search/all") {
    const words = (searchParams.get("query") ?? "").replace(/-is:\w+/g, "");
    const data = POSTS.filter(([, text]) =>
      matches(words.replace(/[()]/g, ""), text),
    ).map(([id, text]) => ({ id, text, author_id: "1" }));
    // As X answers: no `data` at all when there is nothing
    return Response.json(
      data.length === 0
        ? { meta: { result_count: 0 } }
        : {
            data,
            includes: {
              users: [
                {
                  id: "1",
                  name: "Fjord Ceramics",
                  username: "fjordceramics_demo",
                },
              ],
            },
            meta: { result_count: data.length },
          },
    );
  }
  const link = searchParams.get("url") ?? "";
  const post = POSTS.find(([id]) => link.endsWith(`/${id}`));
  const text = post?.[1].replace("\n", "<br>");
  return text === undefined
    ? new Response(null, { status: 404 })
    : Response.json({
        url: link,
        author_name: "Fjord Ceramics",
        html: `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${text}</p>&mdash; Fjord Ceramics (@fjordceramics_demo) <a href="${link}">December 5, 2026</a></blockquote>`,
      });
};

export const fakeHubSpot: Service = async () => {
  await soon();
  return Response.json({
    results: [
      [
        "3f0c7a52-11aa-4c0e-9d4e-0d6f5a2b7c01",
        "Newsletter sign-up",
        "2026-02-11",
      ],
      ["3f0c7a52-11aa-4c0e-9d4e-0d6f5a2b7c02", "Book a workshop", "2026-05-03"],
      [
        "3f0c7a52-11aa-4c0e-9d4e-0d6f5a2b7c03",
        "Wholesale enquiry",
        "2026-09-19",
      ],
    ].map(([id, name, date]) => ({
      id,
      name,
      formType: "hubspot",
      createdAt: `${date}T09:00:00.000Z`,
      archived: false,
    })),
  });
};
