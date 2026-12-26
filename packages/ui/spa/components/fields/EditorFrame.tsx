import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  VAL_EDITOR_MESSAGES,
  type EditorChangeResult,
  type EditorInit,
  type EditorState,
} from "@valbuild/core";
import { Loader2, X } from "lucide-react";
import { cn } from "../designSystem/cn";
import { Button } from "../designSystem/button";
import { editorThemeAt } from "../../utils/editorTheme";
import { setLeaveBusy } from "../../utils/leaveWhileBusy";

/** The route in the host app that renders editor components (`ValEditorHost`). */
export const VAL_EDITOR_ROUTE = "/val-editor";

/**
 * How long the frame is given to say it is there, before the Studio says the
 * site has no such route. Generous: a dev server compiles it on first load.
 */
const NO_ANSWER_MS = 20_000;

/** How tall the frame is taken to be until it says. */
const UNMEASURED_HEIGHT_PX = 160;

/**
 * EXPERIMENTAL: an object's component for editors, rendered by the site
 * itself on its `/val-editor` route in a frame, and the Studio's side of
 * their conversation (`VAL_EDITOR_MESSAGES`).
 *
 * In a frame so it runs with the app's own React, CSS and packages, and so a
 * service's widget cannot reach into the Studio's page. It is told what the
 * object is and what is in it, and says what it should become; what that is
 * worth is `onChange`'s to decide.
 */
export function EditorFrame({
  title,
  init,
  state,
  onChange,
  src = VAL_EDITOR_ROUTE,
}: {
  title: string;
  /** Read when the frame asks, so it is what the module holds then. */
  init: () => Pick<EditorInit, "path" | "moduleSource">;
  state: Omit<EditorState, "expanded" | "theme">;
  onChange: (next: unknown) => Promise<EditorChangeResult>;
  /** For stories, which have no host app. */
  src?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "no-answer">(
    "loading",
  );
  const [attempt, setAttempt] = useState(0);
  const [height, setHeight] = useState(UNMEASURED_HEIGHT_PX);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  const { value, readonly, user, mode } = state;
  const full = useMemo<Omit<EditorState, "theme">>(
    () => ({ value, readonly, user, mode, expanded }),
    [value, readonly, user, mode, expanded],
  );
  // What the listener reads, without listening anew for every keystroke
  const latest = useRef({ init, full, onChange });
  latest.current = { init, full, onChange };

  const post = useCallback((message: object) => {
    iframeRef.current?.contentWindow?.postMessage(
      message,
      window.location.origin,
    );
  }, []);
  /** What the frame is told of the object, and of how the Studio looks now. */
  const stateNow = useCallback(
    (box: HTMLElement): EditorState => ({
      ...latest.current.full,
      theme: editorThemeAt(box),
    }),
    [],
  );

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow;
      const box = boxRef.current;
      if (!frame || !box || event.source !== frame) return;
      if (event.origin !== window.location.origin) return;
      const data: unknown = event.data;
      if (typeof data !== "object" || data === null || !("type" in data)) {
        return;
      }
      if (data.type === VAL_EDITOR_MESSAGES.ready) {
        setStatus("ready");
        // A frame that starts again (its code was changed) has forgotten both
        setBusy(null);
        setExpanded(false);
        post({
          type: VAL_EDITOR_MESSAGES.init,
          ...latest.current.init(),
          ...stateNow(box),
          expanded: false,
        });
      } else if (
        data.type === VAL_EDITOR_MESSAGES.size &&
        "height" in data &&
        typeof data.height === "number"
      ) {
        setHeight(data.height);
      } else if (
        data.type === VAL_EDITOR_MESSAGES.expand &&
        "expanded" in data &&
        typeof data.expanded === "boolean"
      ) {
        setExpanded(data.expanded);
      } else if (data.type === VAL_EDITOR_MESSAGES.busy && "what" in data) {
        setBusy(typeof data.what === "string" ? data.what : null);
      } else if (
        data.type === VAL_EDITOR_MESSAGES.change &&
        "requestId" in data &&
        typeof data.requestId === "string" &&
        "value" in data
      ) {
        const { requestId } = data;
        void latest.current.onChange(data.value).then((result) => {
          setRefused(result.status === "error" ? result.message : null);
          post({ type: VAL_EDITOR_MESSAGES.changed, requestId, result });
        });
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [post, stateNow]);

  useEffect(() => {
    if (status === "ready" && boxRef.current !== null) {
      post({ type: VAL_EDITOR_MESSAGES.value, ...stateNow(boxRef.current) });
    }
  }, [status, full, post, stateNow]);

  useEffect(() => {
    if (status !== "loading") return;
    const timer = window.setTimeout(() => setStatus("no-answer"), NO_ANSWER_MS);
    return () => window.clearTimeout(timer);
  }, [status, attempt]);

  // Leaving is asked about while something is under way: by the browser
  // here, and by the Studio's own router (`confirmLeave`)
  const [owner] = useState(() => Symbol(title));
  useEffect(() => {
    setLeaveBusy(owner, busy);
    if (busy === null) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // Chrome asks only when this is set
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
      setLeaveBusy(owner, null);
    };
  }, [busy, owner]);

  /*
   * Filling the Studio is the browser's top layer, by `popover`: the frame
   * stays where it is in the document. Moved to a dialog it would load again
   * and lose what the component was doing, and `position: fixed` alone is
   * caught by whichever parent has a transform (a list row being sortable).
   */
  useEffect(() => {
    const box = boxRef.current;
    if (!expanded || box === null || !("showPopover" in box)) return;
    box.setAttribute("popover", "manual");
    box.showPopover();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      box.hidePopover();
      box.removeAttribute("popover");
    };
  }, [expanded]);

  return (
    <div className="min-w-0">
      {expanded && <div style={{ height }} />}
      <div
        ref={boxRef}
        className={cn(
          "min-w-0 bg-bg-primary text-fg-primary",
          expanded
            ? "fixed inset-0 m-0 flex h-full max-h-none w-full max-w-none flex-col border-0 p-0"
            : "relative",
        )}
      >
        {expanded && (
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-primary pl-4 pr-2">
            <span className="min-w-0 truncate text-sm">{title}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Close"
              onClick={() => setExpanded(false)}
            >
              <X size={16} />
            </Button>
          </div>
        )}
        {status !== "no-answer" && (
          <iframe
            key={attempt}
            ref={iframeRef}
            src={src}
            title={title}
            referrerPolicy="same-origin"
            // What a service's own widget commonly needs
            allow="clipboard-write; fullscreen; geolocation"
            className={cn("block w-full border-0", {
              "min-h-0 flex-1": expanded,
              invisible: status === "loading",
            })}
            style={{
              height: expanded ? undefined : height,
              colorScheme: mode,
            }}
          />
        )}
        {status === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-fg-secondary">
            <Loader2 size={16} className="animate-spin" />
            Loading
          </div>
        )}
        {status === "no-answer" && (
          <div role="alert" className="flex flex-col items-start gap-3 p-4">
            <p className="m-0 text-sm">
              This part of the editor did not load. You can still edit the
              fields.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="border-border-primary"
              onClick={() => {
                setStatus("loading");
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
            <details className="text-xs text-fg-secondary">
              <summary>For developers</summary>
              The site has to serve {VAL_EDITOR_ROUTE} with ValEditorHost.
            </details>
          </div>
        )}
      </div>
      {busy !== null && (
        <p
          role="status"
          className="m-0 border-t border-border-primary px-4 py-2 text-xs text-fg-secondary"
        >
          {busy}. Stay on this page until it is done.
        </p>
      )}
      {refused !== null && (
        <p
          role="alert"
          className="m-0 border-t border-border-primary bg-bg-error-primary px-4 py-2 text-xs text-fg-error-primary"
        >
          The last change was not saved. {refused}
        </p>
      )}
    </div>
  );
}
