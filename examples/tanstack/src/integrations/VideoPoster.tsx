import { useState } from "react";

/**
 * A picture with a play button, and the service's player once it is pressed:
 * until then the page has loaded nothing from the service.
 */
export function VideoPoster({
  poster,
  player,
  title,
}: {
  poster: string;
  /** `null` for a demo video, which has nothing to play. */
  player: string | null;
  title: string;
}) {
  const [playing, setPlaying] = useState(false);
  const box = {
    display: "block",
    width: "100%",
    aspectRatio: "16 / 9",
    border: 0,
    borderRadius: 8,
  };
  if (playing && player !== null) {
    return (
      <iframe
        src={player}
        title={title}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        style={box}
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={`Play ${title}`}
      onClick={() => setPlaying(true)}
      style={{
        ...box,
        padding: 0,
        cursor: "pointer",
        background: `url("${poster}") center / cover`,
      }}
    >
      {playing ? (
        <span
          style={{ padding: "0.5rem 1rem", background: "#000", color: "#fff" }}
        >
          This is a demo video, so there is nothing to play
        </span>
      ) : (
        <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden>
          <circle cx="36" cy="36" r="34" fill="#000" fillOpacity="0.65" />
          <path d="M29 23 51 36 29 49Z" fill="#fff" />
        </svg>
      )}
    </button>
  );
}
