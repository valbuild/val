/** A `demo-` id is one the fake Mux made: see `../mock`. */
const isDemo = (playbackId: string) => playbackId.startsWith("demo-");

export function muxThumbnail(playbackId: string): string {
  return isDemo(playbackId)
    ? `/mock/art/${playbackId}.svg`
    : `https://image.mux.com/${playbackId}/thumbnail.jpg?width=960`;
}

/** Mux's own player page, for an iframe; `null` for a demo, which has none. */
export function muxPlayer(playbackId: string): string | null {
  return isDemo(playbackId) ? null : `https://player.mux.com/${playbackId}`;
}

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
