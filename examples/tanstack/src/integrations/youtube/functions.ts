import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeYouTube } from "../mock/services";
import { videoIdOf, youtubeThumbnail } from "./youtubeUrls";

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
  const response = await (key ? fetch : fakeYouTube)(url.href);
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

/** Search the channel, or look up the video of a link that was pasted. */
export const searchVideos = createServerFn()
  .validator((query: string) => query)
  .handler(async ({ data: query }): Promise<FoundVideo[]> => {
    await requireValEditor();
    const pasted = videoIdOf(query);
    const found: { id: string; snippet: Snippet }[] = pasted
      ? (
          await youtube<{ items: { id: string; snippet: Snippet }[] }>(
            "videos",
            { id: pasted },
          )
        ).items
      : (
          await youtube<{
            items: { id: { videoId: string }; snippet: Snippet }[];
          }>("search", {
            type: "video",
            maxResults: "20",
            q: query,
            ...(process.env.YOUTUBE_CHANNEL_ID && {
              channelId: process.env.YOUTUBE_CHANNEL_ID,
            }),
          })
        ).items.map(({ id, snippet }) => ({ id: id.videoId, snippet }));
    return found.map(({ id, snippet }) => ({
      id,
      title: snippet.title,
      detail: snippet.channelTitle,
      image: youtubeThumbnail(id),
    }));
  });
