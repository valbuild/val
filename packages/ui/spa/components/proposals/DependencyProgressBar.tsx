import { useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "../designSystem/button";
import {
  dependencyProgressText,
  useDependencyProgress,
} from "../../proposals/dependencyProgress";

/** What "Fix it" sends as the person, when the change's packages could not be installed. */
export const FIX_DEPENDENCIES_MESSAGE =
  "The packages the last change asks for could not be installed. Fix the change.";

/**
 * Above the composer, while a change's dependencies are worked on: what
 * Val Build is doing, and roughly how long it takes (`dependencyProgress.ts`).
 * The one wait in code mode that takes minutes, so the person is not left
 * looking at a preview that does not move. When it fails, what to do: the
 * change is what is wrong, so the assistant is asked to fix it, with what
 * Val Build said under Details.
 */
export function DependencyProgressBar({
  onFixIt,
}: {
  /** Sends a message as the person, asking for the change to be fixed. */
  onFixIt: () => void;
}) {
  const progress = useDependencyProgress();
  const [now, setNow] = useState(() => Date.now());
  const running =
    progress.state === "versions" || progress.state === "installing";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  if (progress.state === "idle") return null;
  const { title, line } = dependencyProgressText(progress, now);
  return (
    <div
      className="mb-2 flex flex-col gap-1 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-xs touch:text-sm"
      role="status"
      aria-label="The change's packages"
    >
      <div className="flex items-start gap-2">
        {running ? (
          <Loader2
            className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin"
            aria-hidden
          />
        ) : (
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-warning-primary"
            aria-hidden
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-fg-primary">{title}</div>
          <div className="text-fg-secondary">{line}</div>
        </div>
        {progress.state === "failed" && progress.fixable && (
          <Button size="xs" onClick={onFixIt}>
            Fix it
          </Button>
        )}
      </div>
      {progress.state === "failed" && progress.details !== null && (
        <details className="pl-5 text-fg-secondary">
          <summary className="cursor-pointer">Details</summary>
          <pre className="mt-1 whitespace-pre-wrap break-words">
            {progress.details}
          </pre>
        </details>
      )}
    </div>
  );
}
