import { useEffect, useRef, useState } from "react";
import type { t } from "../../../val.config";
import type { xPostFields } from "../../routes/_site.integrations.val";
import { isDemo } from "./xPosts";

declare global {
  interface Window {
    twttr?: {
      widgets?: {
        createTweet: (
          id: string,
          into: HTMLElement,
          options: { dnt: boolean },
        ) => Promise<HTMLElement | undefined>;
      };
    };
  }
}

let script: Promise<void> | undefined;
function loadWidgets(): Promise<void> {
  script ??= new Promise((resolve, reject) => {
    const element = document.createElement("script");
    element.src = "https://platform.x.com/widgets.js";
    element.onload = () => resolve();
    element.onerror = () => {
      script = undefined;
      reject(new Error("X could not be reached"));
    };
    document.head.append(element);
  });
  return script;
}

/**
 * The post as X shows it, and until then - or when it was deleted, or X is
 * blocked - what it said when it was chosen, so there is never a hole.
 */
export default function XPostSection({
  postId,
  url,
  author,
  text,
}: t.inferSchema<typeof xPostFields>) {
  const ref = useRef<HTMLDivElement>(null);
  const [shownBy, setShownBy] = useState<"us" | "x">("us");
  useEffect(() => {
    const into = ref.current;
    if (!postId || isDemo(url) || into === null) return;
    let gone = false;
    loadWidgets()
      .then(() =>
        gone
          ? undefined
          : window.twttr?.widgets?.createTweet(postId, into, { dnt: true }),
      )
      .then(
        (post) => {
          if (!gone && post) setShownBy("x");
        },
        () => {}, // the quote below is already there
      );
    return () => {
      gone = true;
      into.replaceChildren();
      setShownBy("us");
    };
  }, [postId, url]);
  if (!postId) return null;
  return (
    <section>
      <div ref={ref} />
      {shownBy === "us" && (
        <blockquote
          style={{
            margin: 0,
            padding: "1rem 1.25rem",
            border:
              "1px solid color-mix(in srgb, currentColor 20%, transparent)",
            borderRadius: 12,
          }}
        >
          <p style={{ margin: "0 0 0.5rem", whiteSpace: "pre-line" }}>{text}</p>
          <a href={url}>{author} on X</a>
        </blockquote>
      )}
    </section>
  );
}
