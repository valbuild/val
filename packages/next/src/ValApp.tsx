"use client";

import { ValConfig } from "@valbuild/core";
import { VAL_APP_PATH, VAL_APP_ID, VERSION as UIVersion } from "@valbuild/ui";
import Script from "next/script";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useConfigStorageSave } from "./useConfigStorageSave";
import { cn, valPrefixedClass } from "./cssUtils";
import { canvasDarkBg, canvasLightBg } from "./fallbackColors";

/**
 * How often the embedded Studio announces itself to the opener.
 *
 * It repeats because the parent's `message` listener may not be attached yet
 * when this frame first loads, and it does not need an ACK: the parent clears
 * `iframeSrc` on the first one it receives, which unmounts this frame and
 * takes the interval with it. 100ms matches the parent's own
 * `DRAFT_HANDSHAKE_POLL_MS`, so the two sides of the handshake tick together.
 *
 * `setInterval` was previously called with NO delay, which is a 0ms interval —
 * a `postMessage` every tick of the event loop for as long as the handshake
 * took.
 */
const VAL_READY_PING_MS = 100;

/**
 * Whether the Studio's stylesheet has loaded in this page. `val-css-loaded`
 * fires once per page, so a `ValApp` that mounts again after it -- the `/val`
 * route left and come back to -- must not wait for it a second time.
 */
let studioStylesLoaded = false;

/**
 * The longest the loading screen covers the page. Past it, whatever the Studio
 * shows -- unstyled, or its own error -- is better than a spinner that never
 * ends.
 */
const LOADING_SCREEN_MAX_MS = 15_000;

export const ValApp = ({
  config,
  children,
}: {
  config: ValConfig;
  children?: ReactNode;
}) => {
  const route = "/api/val"; // TODO: make configurable
  const [inMessageMode, setInMessageMode] = useState<boolean>();
  const isClientSIde = inMessageMode === undefined;
  useConfigStorageSave(config);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (location.search === "?message_onready=true") {
      setInMessageMode(true);
      const interval = setInterval(() => {
        window.parent.postMessage(
          {
            type: "val-ready",
          },
          "*",
        );
      }, VAL_READY_PING_MS);
      return () => {
        clearInterval(interval);
      };
    } else {
      setInMessageMode(false);
    }
  }, []);
  useEffect(() => {
    if (container.current?.childElementCount === 0) {
      window.dispatchEvent(new CustomEvent("val-append-studio"));
    }
  });

  /*
   * Whether the loading screen still covers the page: until the Studio's
   * stylesheet has loaded, or the wait runs out. Its own state rather than
   * `loadingTheme`, which a new `config` sets again after the event has fired.
   */
  const [covering, setCovering] = useState(() => !studioStylesLoaded);
  useEffect(() => {
    if (!covering) {
      return;
    }
    const onCssLoaded = () => {
      studioStylesLoaded = true;
      setCovering(false);
    };
    window.addEventListener("val-css-loaded", onCssLoaded);
    const timeout = setTimeout(() => setCovering(false), LOADING_SCREEN_MAX_MS);
    return () => {
      window.removeEventListener("val-css-loaded", onCssLoaded);
      clearTimeout(timeout);
    };
  }, [covering]);

  // this theme is used to avoid flickering
  const [loadingTheme, setLoadingTheme] = useState<string | null>(
    config.defaultTheme || null,
  );
  useEffect(() => {
    const theme = localStorage.getItem(
      "val-theme-" + (config?.project || "unknown"),
    );
    if (theme === "dark") {
      setLoadingTheme("dark");
    } else if (theme === "light") {
      setLoadingTheme("light");
    } else if (config.defaultTheme) {
      setLoadingTheme(config.defaultTheme);
    }
  }, [config]);
  // The studio's canvas, so the loading screen is the same colour as what
  // replaces it rather than a flash of a different one.
  const darkBg = canvasDarkBg;
  const lightBg = canvasLightBg;
  useEffect(() => {
    if (inMessageMode || loadingTheme === null) {
      return;
    }
    const body = document.body;
    const prevBodyBg = body.style.backgroundColor;
    const prevBodyMinHeight = body.style.minHeight;
    const prevBodyMinWidth = body.style.minWidth;
    body.style.backgroundColor = loadingTheme === "dark" ? darkBg : lightBg;
    body.style.minHeight = "100vh";
    body.style.minWidth = "100%";
    // A stable reference: `removeEventListener` compares by identity, so a
    // second arrow function removes nothing and every re-run of this effect
    // used to leave another listener behind.
    const onCssLoaded = () => {
      // css was loaded, has been loaded, so let app decide what to do
      setLoadingTheme(null);
    };
    window.addEventListener("val-css-loaded", onCssLoaded);
    return () => {
      body.style.backgroundColor = prevBodyBg;
      body.style.minHeight = prevBodyMinHeight;
      body.style.minWidth = prevBodyMinWidth;
      window.removeEventListener("val-css-loaded", onCssLoaded);
    };
  }, [inMessageMode, loadingTheme]);

  /*
   * Opened for a site being set up on val.build (`?setup=`): the person has
   * been waiting for a site, so the loading screen says that it is on its
   * way. After the first render, never in it: the server does not know the
   * address, and what it rendered is what hydration has to find.
   */
  const [openingSite, setOpeningSite] = useState(false);
  useEffect(() => {
    setOpeningSite(new URLSearchParams(location.search).has("setup"));
  }, []);

  /*
   * The loading screen stays up until the Studio's stylesheet has loaded, as
   * an overlay above the Studio mounting underneath it. It used to be rendered
   * INSTEAD of the Studio and dropped at hydration, which was before the
   * Studio's script had even been requested: the spinner went, an empty page
   * stood there while the Studio downloaded, and then the Studio appeared.
   * It is the first element both in the server render and after, so hydration
   * keeps it rather than restarting it. Only with a theme to draw it in --
   * `config.defaultTheme`, as the templates set -- as before.
   */
  const loadingScreen =
    !covering || loadingTheme === null || inMessageMode ? null : (
      <div
        style={{
          color: loadingTheme === "dark" ? "white" : "black",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          padding: "1rem",
          backgroundColor: loadingTheme === "dark" ? darkBg : lightBg,
          position: "fixed",
          inset: 0,
          zIndex: 2147483647,
        }}
      >
        <style>
          {`.${valPrefixedClass}animate-spin {
  display: inline-flex;
  animation: ${valPrefixedClass}spin 2s linear infinite;
  will-change: transform;
}
@keyframes ${valPrefixedClass}spin {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}`}
        </style>
        {/* The span spins, not the SVG: Safari wobbles a spinning SVG that
            sits at a fractional pixel offset, which centring produces. */}
        <span className={cn(["animate-spin"])}>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
        </span>
        {openingSite && (
          <span
            role="status"
            style={{
              // Under the spinner without moving it: it is there before the
              // words are.
              position: "absolute",
              top: "calc(50% + 2rem)",
              fontFamily: "system-ui, sans-serif",
              fontSize: "0.875rem",
            }}
          >
            Opening your site…
          </span>
        )}
      </div>
    );
  if (isClientSIde && loadingScreen !== null) {
    return loadingScreen;
  }
  if (inMessageMode) {
    return <div>Val Studio is disabled: in message mode</div>;
  }
  return (
    <>
      {loadingScreen}
      <Script
        type="module"
        src={`${route}/static${UIVersion ? `/${UIVersion}` : ""}${VAL_APP_PATH}`}
        crossOrigin="anonymous"
      />
      <div id={VAL_APP_ID} ref={container}></div>
      {children}
    </>
  );
};
