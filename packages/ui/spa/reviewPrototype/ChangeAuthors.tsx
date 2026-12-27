import { useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "../components/designSystem/cn";
import { ProfileAvatar } from "../components/Avatar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/designSystem/popover";
import { useValPortal } from "../components/ValPortalProvider";
import { listSummary } from "../diff/DiffValue";
import { profiles, type ProtoChange } from "./fixtures";

/** How many faces the stack shows before it says "+N". */
const SHOWN = 2;

/**
 * Who changed a field, as faces, and everything else about the change behind
 * them.
 *
 * A field's heading has room for its name and one more thing, and the thing a
 * reviewer scans for is who: "what did Ada do" is how a publish is read. So
 * the heading carries the faces -- several overlap, with a count past two, and
 * a spark when the assistant made it -- and a click opens the rest: when, in
 * which chat, what the change amounts to, and what can be done about it.
 */
export function ChangeAuthors({
  change,
  actions,
}: {
  change: ProtoChange;
  /** What can be done from here: Edit, Revert, In review. */
  actions?: { label: string; icon: ReactNode; onClick: () => void }[];
}) {
  const portal = useValPortal();
  const [open, setOpen] = useState(false);
  const ids = change.authorIds;
  const names = ids.map((id) => profiles[id]?.fullName ?? "Someone");
  const shown = ids.slice(0, SHOWN);
  const more = ids.length - shown.length;
  const summary =
    change.diff.kind === "list" ? listSummary(change.diff.items) : null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Changed by ${names.join(" and ")}, ${change.when}`}
          title={`${names.join(", ")} · ${change.when}`}
          className="relative inline-flex shrink-0 items-center rounded-full p-0.5 hover:bg-bg-float-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
        >
          <span className="flex -space-x-1.5">
            {shown.map((id) => (
              <ProfileAvatar
                key={id}
                profile={profiles[id] ?? null}
                mode="http"
                className="ring-2 ring-bg-canvas"
              />
            ))}
            {more > 0 && (
              <span className="grid h-6 min-w-6 place-items-center rounded-full bg-bg-float-raised px-1 text-[0.625rem] font-semibold text-fg-secondary ring-2 ring-bg-canvas">
                +{more}
              </span>
            )}
          </span>
          {change.session !== undefined && (
            <span
              aria-hidden
              className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-violet-500 text-white ring-2 ring-bg-canvas"
            >
              <Sparkles size={8} />
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        container={portal}
        align="end"
        className="w-64 border-border-float bg-bg-float p-0 text-xs"
      >
        <ul className="flex flex-col gap-2 px-3 pb-2 pt-3">
          {ids.map((id, index) => (
            <li key={id} className="flex items-center gap-2">
              <ProfileAvatar profile={profiles[id] ?? null} mode="http" />
              <span className="min-w-0 flex-1 truncate text-fg-primary">
                {names[index]}
              </span>
              {index === 0 && (
                <span className="shrink-0 text-fg-secondary-alt">
                  {change.when}
                </span>
              )}
            </li>
          ))}
        </ul>
        {(change.session !== undefined || summary !== null) && (
          <div className="flex flex-col gap-1.5 border-t border-border-float px-3 py-2 text-fg-secondary">
            {change.session !== undefined && (
              <p className="flex items-start gap-1.5">
                <Sparkles
                  size={12}
                  className="mt-0.5 shrink-0 text-violet-400"
                  aria-hidden
                />
                <span>
                  With the assistant, in &ldquo;{change.session}&rdquo;
                </span>
              </p>
            )}
            {summary !== null && <p>{summary}</p>}
          </div>
        )}
        {actions !== undefined && actions.length > 0 && (
          <div className="flex flex-col border-t border-border-float p-1">
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={() => {
                  setOpen(false);
                  action.onClick();
                }}
                className={cn(
                  "flex h-8 items-center gap-2 rounded px-2 text-left text-fg-primary hover:bg-bg-float-raised",
                )}
              >
                <span className="text-fg-secondary">{action.icon}</span>
                {action.label}
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
