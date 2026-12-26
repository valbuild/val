/** The video a YouTube link is to, in any of the forms people copy. */
export function videoIdOf(link: string): string | null {
  return (
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(
      link,
    )?.[1] ?? null
  );
}

/** A `demo` id is one of the fake YouTube's: see `../mock`. */
export const isDemo = (videoId: string) => videoId.startsWith("demo");

export function youtubeThumbnail(videoId: string): string {
  return isDemo(videoId)
    ? `/mock/art/${videoId}.svg`
    : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function youtubePlayer(videoId: string): string | null {
  return isDemo(videoId)
    ? null
    : `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
}
