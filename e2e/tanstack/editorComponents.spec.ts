import { expect, type FrameLocator, type Page } from "@playwright/test";
import { openStudio, test } from "../studio";
import { serverSource } from "./serverState";

/**
 * `.render({ as: "component", editor })`: the app's own components for
 * editors, in the Studio.
 *
 * Every section of `/integrations` is chosen with one
 * (`examples/tanstack/src/integrations/`). The component runs in the app's
 * `/val-editor` route in a frame, asks a server function, and hands what was
 * chosen to the Studio, which writes it as an ordinary patch. What the
 * server holds afterwards is the test: everything before it is messages
 * between frames. The services are faked at their addresses, and Mux's
 * uploader is the real one.
 */
const MODULE = "/src/routes/_site.integrations.val.ts";

/** The sections, as the server holds them. */
async function sections(
  request: Parameters<typeof serverSource>[0],
): Promise<Record<string, unknown>[]> {
  const source = await serverSource(request, MODULE);
  const page: unknown = Reflect.get(Object(source), "/integrations");
  const list: unknown = Reflect.get(Object(page), "sections");
  return Array.isArray(list) ? list : [];
}

/** Open one section, and wait for its component to be there. */
async function openSection(page: Page, index: number): Promise<FrameLocator> {
  const path = encodeURIComponent(`"/integrations"."sections".${index}`);
  await openStudio(page, `/val/~${MODULE}?p=${path}`);
  const frame = page.frameLocator('iframe[src="/val-editor"]');
  await expect(frame.locator(".ie")).toBeVisible({ timeout: 60_000 });
  return frame;
}

test("a product is chosen from the shop, and only its fields are written", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 1);
  await frame.getByRole("button", { name: "Choose another product" }).click();
  await frame.getByRole("searchbox", { name: "Search the shop" }).fill("tea");
  await frame.getByRole("button", { name: /Teapot, graphite/ }).click();

  await expect
    .poll(async () => (await sections(request))[1])
    .toEqual({
      type: "product",
      heading: "This week's favourite",
      productId: "gid://shopify/Product/8003",
      handle: "tea-pot-graphite",
      title: "Teapot, graphite",
      image: "/mock/art/tea-pot-graphite.svg",
    });
  // What the component writes is not a field to type in, and the heading is
  await expect(
    page.locator('input[value="This week\'s favourite"]'),
  ).toBeVisible();
});

test("a component has the Studio's colours, and follows light and dark", async ({
  page,
}) => {
  const frame = await openSection(page, 1);
  const button = frame.getByRole("button", { name: "Choose another product" });
  const colour = () =>
    button.evaluate((element) => getComputedStyle(element).color);
  const studio = () =>
    page
      .locator('input[value="This week\'s favourite"]')
      .evaluate((element) => getComputedStyle(element).color);
  const before = await colour();
  expect(before).toBe(await studio());
  await page.getByRole("button", { name: "Account" }).first().click();
  await page
    .getByRole("radio", { checked: false, name: /^(light|dark)$/ })
    .click();
  await expect.poll(colour).not.toBe(before);
  expect(await colour()).toBe(await studio());
});

test("what is wrong with a hidden field is said under its component", async ({
  page,
}) => {
  await openSection(page, 8);
  await page.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "mux" }).click();
  const errors = page.getByLabel("Validation errors for this component");
  await expect(errors.getByText("Upload a video")).toBeVisible({
    timeout: 30_000,
  });
});

test("a post on X is found by a search or its link, and an mp3 is a file in Val", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 8);
  const link = frame.getByRole("searchbox", { name: /Paste a link/ });
  await expect(frame.getByText("post's Share menu")).toBeVisible();
  // A search costs money at X, so it waits for the button
  await link.fill("kiln");
  await page.waitForTimeout(1_000);
  await expect(frame.locator(".ie-list li")).toHaveCount(0);
  await frame.getByRole("button", { name: "Search", exact: true }).click();
  await expect(frame.locator(".ie-list li")).toHaveCount(1);
  await expect(frame.getByText("The kiln is cooling")).toBeVisible();
  // A link is free, and does not wait
  await link.fill("https://twitter.com/fjordceramics_demo/status/1002?s=20");
  await frame.getByRole("button", { name: /Second firing/ }).click();
  await expect
    .poll(async () => (await sections(request))[8])
    .toEqual({
      type: "x",
      postId: "1002",
      url: "https://x.com/fjordceramics_demo/status/1002",
      author: "Fjord Ceramics",
      text: "Second firing of the week.\nThe blue came out & it is better than last time.",
    });

  await page.goto("/integrations");
  // A visitor gets what is published, and with X unreachable, what was said
  await expect(page.getByText("Open studio on Saturday")).toBeVisible();
  const audio = page.locator("audio");
  await audio.scrollIntoViewIfNeeded();
  await expect
    .poll(() => audio.evaluate((el: HTMLAudioElement) => el.duration))
    .toBeGreaterThan(7);
});

test("a place is found by its address, and its pin dragged", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 0);
  await frame.getByRole("button", { name: "Find another address" }).click();
  await frame
    .getByRole("searchbox", { name: "Search for an address" })
    .fill("bergen");
  await frame.getByRole("button", { name: /Torgallmenningen 8/ }).click();
  await expect
    .poll(async () => (await sections(request))[0])
    .toMatchObject({
      address: "Torgallmenningen 8, 5014 Bergen, Norway",
      latitude: 60.3921,
      longitude: 5.3242,
    });

  const pin = frame.getByTitle("Drag to move the pin");
  await pin.scrollIntoViewIfNeeded();
  const box = await pin.boundingBox();
  if (box === null) throw new Error("the pin is not on screen");
  await page.mouse.move(box.x + 14, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 74, box.y + 12, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number((await sections(request))[0]?.longitude))
    .toBeGreaterThan(5.3243);
});

test("a video is uploaded with Mux's uploader, and leaving asks first", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 2);
  await frame.getByRole("button", { name: "Upload another video" }).click();
  await frame.locator("mux-uploader input[type=file]").setInputFiles({
    name: "kiln-opening.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.alloc(300_000, 1),
  });

  // Mux is preparing it: the Studio says so, and leaving stops it
  await expect(
    page.getByText("Mux is preparing the video. Stay on this page"),
  ).toBeVisible();
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await page.getByRole("link", { name: "/integrations" }).click();
  expect(asked).toContain("Mux is preparing the video");
  await expect(frame.locator(".ie")).toBeVisible();

  await expect
    .poll(async () => (await sections(request))[2], { timeout: 20_000 })
    .toMatchObject({
      title: "How we make them",
      playbackId: expect.stringMatching(/^demo-up/),
      seconds: 42,
    });
  await expect(
    page.getByText("Mux is preparing the video. Stay on this page"),
  ).toBeHidden();
});

test("Cloudinary's library fills the Studio, and leaves it again", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 3);
  const element = page.locator('iframe[src="/val-editor"]');
  const open = () =>
    frame.getByRole("button", { name: "Choose another image" }).click();
  const library = frame.frameLocator('iframe[title="Media library"]');

  await open();
  await expect(library.getByText("studio/drying-rack")).toBeVisible();
  await expect
    .poll(async () => (await element.boundingBox())?.width)
    .toBe(page.viewportSize()?.width);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(library.locator("body")).toHaveCount(0);

  // Escape, with the focus still in the app's frame
  await open();
  await page.getByRole("button", { name: "Close", exact: true }).waitFor();
  await frame.locator("body").press("Escape");
  await expect(library.locator("body")).toHaveCount(0);

  await open();
  await library.getByRole("button", { name: "studio/drying-rack" }).click();
  await library.getByRole("button", { name: "Insert" }).click();
  await expect
    .poll(async () => (await sections(request))[3])
    .toMatchObject({
      publicId: "studio/drying-rack",
      url: "/mock/art/drying-rack.svg",
      alt: "Morning light in the workshop",
    });
  // Back in its place, at the size of what is in it
  await expect
    .poll(async () => (await element.boundingBox())?.height)
    .toBeLessThan(200);
});

test("a YouTube link is pasted, and the fields are a tab away", async ({
  page,
  request,
}) => {
  const frame = await openSection(page, 4);
  await frame
    .getByRole("searchbox", { name: /Paste a YouTube link/ })
    .fill("https://youtu.be/demoKiln003?si=abc");
  await expect(frame.locator(".ie-list li")).toHaveCount(1);
  await frame
    .getByRole("button", { name: /What happens inside the kiln/ })
    .click();
  await expect
    .poll(async () => (await sections(request))[4])
    .toMatchObject({ videoId: "demoKiln003", channel: "Fjord Ceramics" });

  await page.getByRole("tab", { name: "Fields" }).click();
  const title = page.locator('input[value="What happens inside the kiln"]');
  await title.fill("Inside the kiln");
  await page.getByRole("tab", { name: "Editor" }).click();
  // What was typed in the field reached the component, which was not reloaded
  await expect(frame.getByText("Inside the kiln").first()).toBeVisible();
});

test("a server function says who may use it, and nobody signs in locally", async ({
  page,
}) => {
  const frame = await openSection(page, 5);
  await expect(frame.getByText("Wholesale enquiry")).toBeVisible();
  await expect(
    frame.getByText("Running locally, where nobody signs in"),
  ).toBeVisible();
});

test("an object with no editor of its own shows its component", async ({
  page,
}) => {
  const path = encodeURIComponent('"/integrations"."sections".6');
  await openStudio(page, `/val/~${MODULE}?p=${path}`);
  // Its frame is loaded when it comes into view, below the fields
  await page.getByText("Attribution").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 2000);
  await expect(
    page.frameLocator('iframe[title="Quote"]').locator("blockquote"),
  ).toBeVisible({ timeout: 30_000 });
});
