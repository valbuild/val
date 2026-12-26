import type { Meta, StoryObj } from "@storybook/react";
import { useRef, useState } from "react";
import { Shell, type ShellSelection } from "../components/shell/Shell";
import { docFor, findPage, protoShellData, totalChangeCount } from "./fixtures";
import { PrototypeEditor } from "./PrototypeEditor";
import { ReviewMode } from "./ReviewMode";

/**
 * A clickable prototype of review, in two halves.
 *
 * **Changes in the editor.** Every changed field has a "Changed" marker beside
 * its label; click it to see that field's diff in place. The Changes button in
 * the page heading shows them all and quietens the fields that did not change.
 * You never leave the editor, and every field stays editable.
 *
 * **Review mode.** Review in the top bar (or "Review all" / "In review" in the
 * editor) replaces the whole Studio with review, built from the Studio's own
 * rail, Pages and Data trees and top bar, so routes are found where they always
 * are. The tree shows what changed; "All" brings back the whole site map.
 * "Back to editing" returns to the page you were looking at, with its changes
 * showing.
 *
 * Everything works: the rail, the trees, the filter, Preview, Published
 * and After publishing (or the B key), J and K to walk the changes, V to mark
 * one viewed. Resize the canvas to see the tablet and phone layouts.
 *
 * Content is the Shell's mock site with a publish's worth of changes on it
 * (`fixtures.ts`). Nothing is saved: Revert and Publish do nothing lasting.
 */
function Prototype({
  start,
  location,
  fieldId = null,
  showChanges: initialShowChanges = false,
  reviewPreview = false,
  reviewFilter = "changed",
  viewed = [],
}: {
  start: "edit" | "review";
  location: string;
  fieldId?: string | null;
  showChanges?: boolean;
  reviewPreview?: boolean;
  reviewFilter?: "changed" | "all";
  viewed?: string[];
}) {
  const [mode, setMode] = useState<Mode>(
    start === "edit"
      ? { at: "edit", location }
      : { at: "review", location, fieldId },
  );
  const [showChanges, setShowChanges] = useState(initialShowChanges);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  // Where the editor is now, so Review opens on the same page.
  const current = useRef(location);

  if (mode.at === "review") {
    return (
      <ReviewMode
        data={protoShellData}
        initialLocation={mode.location}
        initialFieldId={mode.fieldId}
        initialPreview={reviewPreview}
        initialFilter={reviewFilter}
        initialViewed={viewed}
        onExit={(back) => {
          // Back from review, the changes stay visible: that is where the
          // reviewer's attention was.
          setShowChanges(true);
          setMode({ at: "edit", location: back ?? current.current });
        }}
      />
    );
  }

  const openReview = (fieldId: string | null) =>
    setMode({ at: "review", location: current.current, fieldId });

  return (
    <Shell
      // Mounted again on the way back from review, to open on that page.
      key={`edit:${mode.location}`}
      data={protoShellData}
      theme={theme}
      onThemeChange={setTheme}
      initialSelectionId={selectionIdOf(mode.location)}
      pendingChanges={totalChangeCount}
      reviewCount={totalChangeCount}
      onCompare={() => openReview(null)}
      onSelectionChange={(selection) => {
        current.current = locationOf(selection);
      }}
      renderEditor={(selection) =>
        selection.kind === "page" || selection.kind === "data" ? (
          <PrototypeEditor
            key={selection.id}
            doc={docFor(locationOf(selection), selection.title, selection.kind)}
            showChanges={showChanges}
            onShowChangesChange={setShowChanges}
            onOpenReview={(fieldId) => {
              current.current = locationOf(selection);
              openReview(fieldId);
            }}
            totalChanges={totalChangeCount}
          />
        ) : (
          <p className="text-sm text-fg-secondary">
            Media and external pages are not part of this prototype.
          </p>
        )
      }
    />
  );
}

type Mode =
  | { at: "edit"; location: string }
  | { at: "review"; location: string; fieldId: string | null };

/** A page is found by its URL, a data module by its file. */
function locationOf(selection: ShellSelection): string {
  return selection.kind === "page" ? selection.urlPath : selection.id;
}

function selectionIdOf(location: string): string {
  return findPage(protoShellData.pages, location)?.id ?? location;
}

const meta: Meta<typeof Prototype> = {
  title: "Review (prototype)/Review",
  component: Prototype,
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof Prototype>;

/**
 * The editor on the home page, changes hidden. The fields that changed carry a
 * "Changed" marker; click one to see what changed. Changes in the heading shows
 * them all. Review in the top bar opens review mode.
 */
export const Editing: Story = {
  args: { start: "edit", location: "/" },
};

/**
 * The same page with Changes on: each changed field shows its diff under the
 * input, the list marks its rows, and the fields nothing happened to step
 * back. "Review all" and each field's "In review" open review mode there.
 */
export const EditingWithChangesShown: Story = {
  args: { start: "edit", location: "/", showChanges: true },
};

/** A page whose changes the assistant made: its chat is named on the field. */
export const EditingAPageTheAssistantChanged: Story = {
  args: { start: "edit", location: "/pricing", showChanges: true },
};

/**
 * Review mode, opened on the home page. The Pages tree is filtered to what
 * changed, each row with its count; "All" shows the whole site map.
 */
export const Reviewing: Story = {
  args: { start: "review", location: "/" },
};

/** Part way through: two pages ticked off, the bar in the top bar moving. */
export const ReviewingPartWayThrough: Story = {
  args: {
    start: "review",
    location: "/pricing",
    viewed: ["/", "/blog/why-we-built-val"],
  },
};

/**
 * Preview, in the editor's place for it: just before Publish. The page opens
 * beside the changes, each change outlined and numbered. Click a number to find
 * its change in the list, or a change's number in the list to find it on the
 * page. Published / After publishing (or B) flips between the two.
 */
export const ReviewingWithPreview: Story = {
  args: { start: "review", location: "/", reviewPreview: true },
};

/** Data has no page: it is reviewed as fields, from the Data tree, and Preview is off. */
export const ReviewingData: Story = {
  args: { start: "review", location: "/content/navigation.val.ts" },
};

/**
 * Every route, changed or not, as in the editor's Pages panel. A page nothing
 * changed on says so, and offers to look at it anyway.
 */
export const ReviewingWithEveryPage: Story = {
  args: { start: "review", location: "/careers", reviewFilter: "all" },
};

/** Opened from a field's "In review" in the editor: that field is pointed at. */
export const ReviewingFromAField: Story = {
  args: { start: "review", location: "/", fieldId: "sections" },
};
