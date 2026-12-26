import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeX } from "../mock/services";
import { isDemo, postOf, textOfPost } from "./xPosts";

export type FoundPost = {
  id: string;
  title: string;
  detail: string;
  url: string;
};

/** The post of a link, by X's oEmbed address, which needs no key. */
export const findPost = createServerFn()
  .validator((link: string) => link)
  .handler(async ({ data: link }): Promise<FoundPost[]> => {
    await requireValEditor();
    const post = postOf(link);
    if (post === null) return [];
    const url = new URL("https://publish.x.com/oembed");
    url.searchParams.set("url", post.url);
    url.searchParams.set("omit_script", "true");
    const response = await (isDemo(post.url) ? fakeX : fetch)(url.href);
    // Deleted, or from an account that is private
    if (response.status === 403 || response.status === 404) return [];
    if (!response.ok) {
      throw new Error("X could not be reached. Try again in a moment.");
    }
    const { author_name, html }: { author_name: string; html: string } =
      await response.json();
    return [
      {
        id: post.id,
        title: author_name,
        detail: textOfPost(html),
        url: post.url,
      },
    ];
  });
