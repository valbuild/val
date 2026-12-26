import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeX } from "../mock/services";
import { reach } from "../reach";
import { isDemo, postOf, textOfPost, withoutEntities } from "./xPosts";

export type FoundPost = {
  id: string;
  title: string;
  detail: string;
  url: string;
};

/** The post of a link, by X's oEmbed address, which needs no key. */
async function postOfLink(post: {
  id: string;
  url: string;
}): Promise<FoundPost[]> {
  const url = new URL("https://publish.x.com/oembed");
  url.searchParams.set("url", post.url);
  url.searchParams.set("omit_script", "true");
  const response = await (isDemo(post.url) ? fakeX : reach)(url.href);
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
}

/**
 * Search every public post, or only those of `X_ACCOUNT`. X charges for each
 * post it answers with, so it is asked for ten: the fewest it gives.
 */
async function searchPosts(query: string): Promise<FoundPost[]> {
  const token = process.env.X_BEARER_TOKEN;
  const account = process.env.X_ACCOUNT;
  const url = new URL("https://api.x.com/2/tweets/search/all");
  url.search = new URLSearchParams({
    query: `(${query}) -is:retweet${account ? ` from:${account}` : ""}`,
    max_results: "10",
    // Without it, only the last 30 days
    start_time: "2010-01-01T00:00:00Z",
    "tweet.fields": "note_tweet",
    expansions: "author_id",
    "user.fields": "name,username",
  }).toString();
  const response = await (token ? reach : fakeX)(url.href, {
    headers: { Authorization: `Bearer ${token ?? ""}` },
  });
  if (!response.ok) {
    throw new Error(
      "X did not answer the search. Try again in a moment, or paste a link to the post.",
    );
  }
  const {
    data = [],
    includes,
  }: {
    data?: {
      id: string;
      text: string;
      author_id: string;
      /** The whole text, when it is longer than 280 characters. */
      note_tweet?: { text: string };
    }[];
    includes?: { users?: { id: string; name: string; username: string }[] };
  } = await response.json();
  return data.flatMap(({ id, text, author_id, note_tweet }) => {
    const author = includes?.users?.find((user) => user.id === author_id);
    if (author === undefined) return [];
    return [
      {
        id,
        title: author.name,
        detail: withoutEntities(note_tweet?.text ?? text),
        url: `https://x.com/${author.username}/status/${id}`,
      },
    ];
  });
}

/** The post of a link that was pasted, or the posts a search finds. */
export const findPosts = createServerFn()
  .validator((query: string) => query.trim())
  .handler(async ({ data: query }): Promise<FoundPost[]> => {
    await requireValEditor();
    const pasted = postOf(query);
    if (pasted) return postOfLink(pasted);
    return query === "" ? [] : searchPosts(query);
  });
