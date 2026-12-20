import { createStudioPublishClient } from "./publishClient";

describe("the site's source, read through the publish client", () => {
  /** Answers each of `answers` in turn: a status, with this body. */
  function served(answers: { status: number; body: unknown }[]) {
    let asked = 0;
    const fetchImpl: typeof fetch = async () => {
      const answer = answers[asked++];
      if (!answer) throw new Error("asked once too often");
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
      });
    };
    return { fetchImpl, asked: () => asked };
  }

  test("is read once and shared", async () => {
    const { fetchImpl, asked } = served([
      { status: 200, body: { files: { "package.json": "{}" } } },
    ]);
    const client = createStudioPublishClient({ api: "/api/val", fetchImpl });
    await client.projectSource();
    expect(await client.projectSource()).toEqual({ "package.json": "{}" });
    expect(asked()).toBe(1);
  });

  test("a read that failed is not kept: asking again asks Val Build again", async () => {
    const { fetchImpl, asked } = served([
      { status: 502, body: { message: "Bad gateway" } },
      { status: 200, body: { files: { "package.json": "{}" } } },
    ]);
    const client = createStudioPublishClient({ api: "/api/val", fetchImpl });
    await expect(client.projectSource()).rejects.toThrow("Bad gateway");
    expect(await client.projectSource()).toEqual({ "package.json": "{}" });
    expect(asked()).toBe(2);
  });
});
