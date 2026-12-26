import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeYouTube } from "../mock/services";
import { reach } from "../reach";
import { isDemo, videoIdOf, youtubeThumbnail } from "./youtubeUrls";

type Snippet = { title: string; channelTitle: string };

async function youtube<T>(
  path: string,
  query: Record<string, string>,
): Promise<T> {
  const key = process.env.YOUTUBE_API_KEY;
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  url.search = new URLSearchParams({
    part: "snippet",
    ...query,
    key: key ?? "",
  }).toString();
  const response = await (key ? reach : fakeYouTube)(url.href);
  if (!response.ok) {
    throw new Error("YouTube could not be reached. Try again in a moment.");
  }
  return response.json();
}

export type FoundVideo = {
  id: string;
  title: string;
  detail: string;
  image: string;
};

/**
 * The video of a link, by YouTube's oEmbed address. It needs no key, so a
 * pasted link works in any project.
 */
async function videoOfLink(id: string): Promise<FoundVideo[]> {
  const url = new URL("https://www.youtube.com/oembed");
  url.searchParams.set("format", "json");
  url.searchParams.set("url", `https://www.youtube.com/watch?v=${id}`);
  const response = await (isDemo(id) ? fakeYouTube : reach)(url.href);
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      "This video is private, or its owner does not allow it on other sites.",
    );
  }
  if (response.status === 400 || response.status === 404) return [];
  if (!response.ok) {
    throw new Error("YouTube could not be reached. Try again in a moment.");
  }
  const video: { title: string; author_name: string } = await response.json();
  return [
    {
      id,
      title: video.title,
      detail: video.author_name,
      image: youtubeThumbnail(id),
    },
  ];
}

/** Search the channel, or look up the video of a link that was pasted. */
export const searchVideos = createServerFn()
  .validator((query: string) => query)
  .handler(async ({ data: query }): Promise<FoundVideo[]> => {
    await requireValEditor();
    const pasted = videoIdOf(query);
    if (pasted) return videoOfLink(pasted);
    const { items } = await youtube<{
      items: { id: { videoId: string }; snippet: Snippet }[];
    }>("search", {
      type: "video",
      maxResults: "20",
      q: query,
      ...(process.env.YOUTUBE_CHANNEL_ID && {
        channelId: process.env.YOUTUBE_CHANNEL_ID,
      }),
    });
    return items.map(({ id: { videoId: id }, snippet }) => ({
      id,
      title: snippet.title,
      detail: snippet.channelTitle,
      image: youtubeThumbnail(id),
    }));
  });
