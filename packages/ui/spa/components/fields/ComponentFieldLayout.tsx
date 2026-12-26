import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { EditorFieldsPlacement } from "@valbuild/core";
import { Eye, PenLine } from "lucide-react";
import { cn } from "../designSystem/cn";
import { REVEAL_FIELD_EVENT } from "../ValRouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../designSystem/tabs";

type ComponentTab = "component" | "fields";

/**
 * EXPERIMENTAL: an object's component where the object is edited, in the
 * layout its schema chose with `.render({ as: "component", fields })`: the
 * fields `below` it, `above` it, or behind one of two `tabs`.
 *
 * It is layout and nothing else; the component is handed in.
 */
export function ComponentFieldLayout({
  fields,
  component,
  children,
  hasValue = true,
  errorCount = 0,
  errors,
  label = "Preview",
}: {
  fields: EditorFieldsPlacement;
  component: ReactNode;
  /** The object's fields. */
  children: ReactNode;
  /**
   * Whether there is something for the component to show. A new item opens on
   * its fields, since there is nothing to look at until they are filled in.
   */
  hasValue?: boolean;
  /** Errors in the fields, said on the tab since the fields may be hidden. */
  errorCount?: number;
  /** What is wrong with fields that are hidden: said under the component. */
  errors?: ReactNode;
  /** What the component's tab is called. */
  label?: string;
}) {
  const [tab, setTab] = useState<ComponentTab>(
    hasValue ? "component" : "fields",
  );
  const errorId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  // Something is about to scroll to one of the fields: an error in the list
  // of them, a click on the page. They have to be in view first.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const reveal = () => flushSync(() => setTab("fields"));
    root.addEventListener(REVEAL_FIELD_EVENT, reveal);
    return () => root.removeEventListener(REVEAL_FIELD_EVENT, reveal);
  }, [fields]);

  if (fields !== "tabs") {
    const frame = (
      <ComponentSurface errors={errors}>{component}</ComponentSurface>
    );
    return (
      <div className="flex min-w-0 flex-col gap-4">
        {fields === "below" && frame}
        <div className="min-w-0">{children}</div>
        {fields === "above" && frame}
      </div>
    );
  }

  return (
    <Tabs
      ref={rootRef}
      value={tab}
      onValueChange={(next) =>
        setTab(next === "fields" ? "fields" : "component")
      }
      className="min-w-0"
    >
      <TabsList className="h-8 gap-0.5 bg-bg-secondary p-0.5">
        <ComponentTabTrigger value="component">
          <Eye size={14} />
          {label}
        </ComponentTabTrigger>
        <ComponentTabTrigger
          value="fields"
          describedBy={errorCount > 0 ? errorId : undefined}
        >
          <PenLine size={14} />
          Fields
          {errorCount > 0 && (
            <span
              id={errorId}
              className="rounded-full bg-bg-error-primary px-1.5 text-xs text-fg-error-primary"
            >
              {errorCount}
              <span className="sr-only">
                {errorCount === 1 ? " error" : " errors"}
              </span>
            </span>
          )}
        </ComponentTabTrigger>
      </TabsList>
      {/* Both stay mounted: a frame taken out of the page loads the whole
          site again when it is put back, and a field loses what is typed. */}
      <TabsContent
        value="component"
        forceMount
        className="data-[state=inactive]:hidden"
      >
        <ComponentSurface errors={errors}>{component}</ComponentSurface>
      </TabsContent>
      <TabsContent
        value="fields"
        forceMount
        className="data-[state=inactive]:hidden"
      >
        {children}
      </TabsContent>
    </Tabs>
  );
}

function ComponentTabTrigger({
  value,
  describedBy,
  children,
}: {
  value: ComponentTab;
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <TabsTrigger
      value={value}
      aria-describedby={describedBy}
      className={cn(
        "h-7 gap-1.5 px-2.5 py-0 text-xs text-fg-secondary",
        "data-[state=active]:bg-bg-primary data-[state=active]:text-fg-primary",
      )}
    >
      {children}
    </TabsTrigger>
  );
}

function ComponentSurface({
  errors,
  children,
}: {
  errors: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border-primary bg-bg-primary">
      {children}
      {errors && <div className="px-3 pb-3">{errors}</div>}
    </div>
  );
}
