import { Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Internal, ValImage, ValRichText, ValVideo } from "@valbuild/tanstack";
import { useVal, useValKey, useValRoute } from "../val/client";
import { NotFound } from "../components/NotFound";
import pageVal from "./_site.showcase.val";
import themeVal from "../content/theme.val";
import layoutVal from "../content/layout.val";
import galleryVal from "../content/gallery.val";
import downloadsVal from "../content/downloads.val";
import fontsVal from "../content/fonts.val";
import mediaVal from "../content/media.val";
import videoVal from "../content/video.val";
import linksVal from "../content/links.val";
import kbVal from "../content/kb.val";
import translatedVal from "../content/translated.val";
import accessVal from "../content/access.val";

/** The shapes `media.val.ts` declares for its `cover`, by name. */
const coverRatios = ["hero", "card", "social", "story"];

export const Route = createFileRoute("/_site/showcase")({
  component: Showcase,
});

/**
 * One section per content module, so the page is a map of the schema types.
 *
 * Everything is read with hooks rather than through a loader: the hooks resolve
 * the published content during SSR and whatever the editor currently holds in a
 * browser with the Studio open, which is what makes every value below
 * click-to-edit.
 */
function Showcase() {
  const page = useValRoute(pageVal, {});
  const theme = useVal(themeVal);
  const layout = useVal(layoutVal);
  const gallery = useVal(galleryVal);
  const downloads = useVal(downloadsVal);
  const fonts = useVal(fontsVal);
  const media = useVal(mediaVal);
  const video = useVal(videoVal);
  const links = useVal(linksVal);
  const kb = useVal(kbVal);
  const translated = useVal(translatedVal);
  const access = useVal(accessVal);
  // Returned rather than thrown — see the note in _site.index.tsx.
  if (page === null) {
    return <NotFound />;
  }
  return (
    <main>
      <h1>{page.title}</h1>
      <p>{page.intro}</p>

      <section>
        <h2>s.color()</h2>
        <p>{page.notes.theme}</p>
        <ul>
          {Object.entries(theme).map(([name, value]) => (
            <li key={name}>
              <span
                style={{
                  background: value ?? "transparent",
                  border: "1px solid currentColor",
                  display: "inline-block",
                  height: "1em",
                  marginRight: "0.5em",
                  width: "1em",
                }}
              />
              {name}: {value ?? "not set"}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>s.int() and s.number()</h2>
        <p>{page.notes.layout}</p>
        <div
          style={{
            display: "grid",
            gap: `${layout.gap}px`,
            gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
            lineHeight: layout.lineHeight,
          }}
        >
          {Array.from({ length: layout.columns }, (_, i) => (
            <div
              key={i}
              style={{
                border: "1px solid currentColor",
                opacity: layout.opacity / 100,
                padding: "0.5rem",
              }}
            >
              {"★".repeat(layout.rating)}
              {"☆".repeat(Math.max(0, 5 - layout.rating))}
              <br />
              Card {i + 1}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>s.imagedir()</h2>
        <p>{page.notes.gallery}</p>
        {/*
         * A gallery entry's KEY is the file path, and a bare path is all
         * `Internal.mediaUrl` needs. The metadata — width, height, mime type,
         * alt — is the entry's value, which is the whole point of a collection.
         */}
        {Object.entries(gallery).map(([path, entry]) => (
          <img
            key={path}
            src={Internal.mediaUrl({ path })}
            alt={entry.alt ?? ""}
            width={entry.width}
            height={entry.height}
            style={{ height: "3rem", marginRight: "0.5rem", width: "auto" }}
          />
        ))}
      </section>

      <section>
        <h2>s.filedir()</h2>
        <p>{page.notes.downloads}</p>
        <ul>
          {Object.entries(downloads).map(([path, entry]) => (
            <li key={path}>
              <a href={Internal.mediaUrl({ path })}>{path.split("/").pop()}</a>{" "}
              ({entry.mimeType})
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>s.fontdir()</h2>
        <p>{page.notes.fonts}</p>
        {/*
         * A font is used through `@font-face`, which wants the URL and nothing
         * else — so it is built from the raw `path`, never from `url`, whose
         * edit tag would be part of the URL. The family names are this page's
         * own: one per file, so the field below can name the one it picked.
         */}
        <style>
          {Object.keys(fonts)
            .map(
              (path) =>
                `@font-face { font-family: "${fontFamilyOf(path)}"; src: url("${Internal.mediaUrl({ path })}") format("woff2"); }`,
            )
            .join("\n")}
        </style>
        <ul>
          {Object.keys(fonts).map((path) => (
            <li key={path} style={{ fontFamily: fontFamilyOf(path) }}>
              {path.split("/").pop()}
            </li>
          ))}
        </ul>
        {media.headingFont && (
          <p
            style={{
              fontFamily: fontFamilyOf(media.headingFont.path),
              fontSize: "2rem",
            }}
          >
            The quick brown fox jumps over the lazy dog
          </p>
        )}
      </section>

      <section>
        <h2>s.image() and s.file()</h2>
        <p>{page.notes.media}</p>
        <ValImage src={media.hero} style={{ maxWidth: "8rem" }} />
        {/*
         * One image, every shape its schema declares. `ratio` gives the box
         * that shape and crops around the focal point; the width is the
         * layout's.
         */}
        <div
          data-testid="aspect-ratios"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-start",
            gap: "1rem",
          }}
        >
          {coverRatios.map((ratio) => (
            <figure key={ratio} style={{ margin: 0 }}>
              <ValImage
                src={media.cover}
                ratio={ratio}
                sizes="16rem"
                style={{
                  width: ratio === "story" ? "7rem" : "16rem",
                  display: "block",
                  borderRadius: "0.5rem",
                }}
              />
              <figcaption>{ratio}</figcaption>
            </figure>
          ))}
        </div>
        {media.fromGallery && (
          <ValImage src={media.fromGallery} style={{ maxWidth: "8rem" }} />
        )}
        {media.fromDownloads && (
          <p>
            <a href={media.fromDownloads.url}>The attached handbook</a>
          </p>
        )}
      </section>

      <section>
        <h2>s.video()</h2>
        <p>{page.notes.video}</p>
        {/*
         * hls.js is handed in rather than bundled by Val: it is loaded only
         * when the video is a stream AND the browser cannot play one itself,
         * so a page of mp4s never downloads it.
         */}
        <ValVideo
          src={video.clip}
          controls
          style={{ maxWidth: "24rem", width: "100%", height: "auto" }}
        />
        {video.stream && (
          <ValVideo
            src={video.stream}
            hls={() => import("hls.js")}
            controls
            style={{ maxWidth: "24rem", width: "100%", height: "auto" }}
          />
        )}
        {/* From `s.videodir()`: the reader fills in the set's metadata. */}
        {video.fromSet && (
          <ValVideo
            src={video.fromSet}
            hls={() => import("hls.js")}
            controls
            data-testid="video-from-set"
            style={{ maxWidth: "24rem", width: "100%", height: "auto" }}
          />
        )}
      </section>

      <section>
        <h2>externalPageRouter</h2>
        <p>{page.notes.links}</p>
        <ul>
          {Object.entries(links).map(([url, link]) => (
            <li key={url}>
              <a href={url}>{link.title}</a>
              {link.blurb && <> — {link.blurb}</>}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>.jsonValues()</h2>
        <p>{page.notes.kb}</p>
        {/* `useVal` reads the whole record: every entry's file is loaded. */}
        <ul>
          {Object.entries(kb)
            .sort(([, a], [, b]) => a.order - b.order)
            .map(([key, article]) => (
              <li key={key}>
                <strong>{article.title}</strong> — {article.body}
              </li>
            ))}
        </ul>
        {/* `useValKey` reads one entry, and loads only that entry's file. */}
        <Suspense fallback={null}>
          <FeaturedArticle articleKey="what-is-val" />
        </Suspense>
      </section>

      <section>
        <h2>s.locale()</h2>
        <p>{page.notes.translated}</p>
        <ul>
          {Object.entries(translated.announcements).map(
            ([locale, announcement]) => (
              <li key={locale}>
                {locale}:{" "}
                {announcement ? announcement.title : <em>not written yet</em>}
              </li>
            ),
          )}
        </ul>
        {translated.posts.map((post, i) => (
          <article key={i}>
            <h3>
              {post.title} <small>({post.locale})</small>
            </h3>
            <ValRichText content={post.body} />
          </article>
        ))}
      </section>

      <section>
        <h2>readonly() and hidden()</h2>
        <p>{page.notes.access}</p>
        <p>
          {access.editable} — build {access.buildId} at {access.deploy.commit}
        </p>
        <p>
          {access.price} a month
          {access.canonicalUrl ? ` · canonical: ${access.canonicalUrl}` : ""}
        </p>
      </section>
    </main>
  );
}

/** A CSS family name for a font file, from its path. */
function fontFamilyOf(path: string): string {
  return `showcase-${path
    .split("/")
    .pop()
    ?.replace(/[^a-z0-9-]/gi, "-")}`;
}

/**
 * One `.jsonValues()` entry, read by key. `useValKey` loads only this entry's
 * `*.val.json`, where `useVal(kbVal)` above loads them all -- the reader to
 * use for a page that shows one entry of a large record. It suspends until the
 * entry has loaded, hence the `<Suspense>` around it.
 */
function FeaturedArticle({ articleKey }: { articleKey: string }) {
  const article = useValKey(kbVal, articleKey);
  if (article === undefined) {
    return null;
  }
  return (
    <p>
      Featured: <strong>{article.title}</strong>
    </p>
  );
}
