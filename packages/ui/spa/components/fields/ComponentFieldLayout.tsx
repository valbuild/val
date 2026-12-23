import { useId, useState, type ReactNode } from "react";
import { Eye, PenLine } from "lucide-react";
import { cn } from "../designSystem/cn";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../designSystem/tabs";

/**
 * Where an object's fields are, when its component is shown with them:
 *
 * - `tabs`: the component, with the fields behind a tab.
 * - `above`: the fields over the component.
 * - `below`: the fields under the component.
 */
export type ComponentFieldsPlacement = "tabs" | "above" | "below";

type ComponentTab = "component" | "fields";

/**
 * PROTOTYPE, used by its stories only: an object's component shown where the
 * object is edited, in one of the three layouts a schema would choose with
 * `.render({ as: "component", fields })`. See docs/plans/youtube-component.md.
 *
 * It is layout and nothing else. The component is handed in: in the Studio it
 * would be a `ComponentFrame`, which loads the site's own preview route.
 */
export function ComponentFieldLayout({
  fields,
  component,
  children,
  hasValue = true,
  errorCount = 0,
}: {
  fields: ComponentFieldsPlacement;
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
}) {
  const [tab, setTab] = useState<ComponentTab>(
    hasValue ? "component" : "fields",
  );
  const errorId = useId();

  if (fields !== "tabs") {
    const frame = <ComponentSurface>{component}</ComponentSurface>;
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
      value={tab}
      onValueChange={(next) =>
        setTab(next === "fields" ? "fields" : "component")
      }
      className="min-w-0"
    >
      <TabsList className="h-8 gap-0.5 bg-bg-secondary p-0.5">
        <ComponentTabTrigger value="component">
          <Eye size={14} />
          Preview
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
        <ComponentSurface>{component}</ComponentSurface>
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

function ComponentSurface({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border-primary bg-bg-primary">
      {children}
    </div>
  );
}
