import type { Meta, StoryObj } from "@storybook/react";
import { DEFAULT_CANVAS_SELECTION } from "@valbuild/shared/client";
import { useState } from "react";
import { userEvent, within } from "storybook/test";
import { ItemControls, type ItemRect } from "./ValComponentItemControls";

/**
 * What the Studio's canvas draws over a component on the customer's page
 * (`ValComponentEditor`): the outline, the add buttons and the toolbar.
 *
 * The page behind it is the customer's, so it is drawn here on a light page
 * and a dark one: the controls do not follow either, and have to be read on
 * both. The colour is the project's selection colour.
 */

type Page = "light" | "dark";

const ITEMS = [
  { title: "Ship content, not tickets", text: "Your team edits the page." },
  { title: "We stopped writing tickets", text: "And started writing copy." },
  { title: "Get started", text: "It takes a minute to set up." },
];

const WIDTH = 720;
const MARGIN = 48;
const GAP = 16;

/** A page with a list on it, and the controls on the item at `index`. */
function PageWithControls({
  page,
  color,
  horizontal,
  index,
  followPointer,
}: {
  page: Page;
  color: string;
  horizontal: boolean;
  /** The item the controls are on, or `null` for none: the pointer is away. */
  index: number | null;
  /** Move the controls to the item under the pointer, as the canvas does. */
  followPointer: boolean;
}) {
  const [hovered, setHovered] = useState(index);
  const rects = ITEMS.map((_, i): ItemRect => {
    if (horizontal) {
      const width = (WIDTH - GAP * (ITEMS.length - 1)) / ITEMS.length;
      return {
        top: MARGIN,
        left: MARGIN + i * (width + GAP),
        width,
        height: 150,
      };
    }
    return { top: MARGIN + i * 150, left: MARGIN, width: WIDTH, height: 150 };
  });
  const last = rects[rects.length - 1];
  const height = last.top + last.height + MARGIN;
  const dark = page === "dark";
  return (
    <div
      style={{
        position: "relative",
        width: WIDTH + 2 * MARGIN,
        height,
        background: dark ? "#0b0b0f" : "#ffffff",
        color: dark ? "#f4f4f5" : "#18181b",
        fontFamily: "Georgia, serif",
      }}
      onPointerLeave={followPointer ? () => setHovered(null) : undefined}
    >
      {ITEMS.map((item, i) => (
        <section
          key={item.title}
          onPointerEnter={followPointer ? () => setHovered(i) : undefined}
          style={{
            position: "absolute",
            ...rects[i],
            boxSizing: "border-box",
            padding: horizontal ? 20 : 36,
            background: dark
              ? i % 2
                ? "#15151b"
                : "#1c1c24"
              : i % 2
                ? "#ffffff"
                : "#f4f4f5",
          }}
        >
          <h2 style={{ margin: 0, fontSize: horizontal ? 18 : 26 }}>
            {item.title}
          </h2>
          <p style={{ margin: "8px 0 0", opacity: 0.7 }}>{item.text}</p>
        </section>
      ))}
      {hovered !== null && (
        <div style={{ position: "absolute", top: 0, left: 0 }}>
          <ItemControls
            key={hovered}
            rect={rects[hovered]}
            bounds={{
              top: 0,
              left: 0,
              right: WIDTH + 2 * MARGIN,
              bottom: height,
            }}
            index={hovered}
            count={ITEMS.length}
            horizontal={horizontal}
            color={color}
            onStartDrag={() => {}}
            onInsert={() => {}}
            onMove={() => {}}
            onOpen={() => {}}
            onOpenComponent={() => {}}
            onRemove={() => setHovered(null)}
          />
        </div>
      )}
    </div>
  );
}

const meta: Meta<typeof PageWithControls> = {
  title: "Page/Component editor controls",
  component: PageWithControls,
  parameters: { layout: "fullscreen" },
  argTypes: { page: { control: "inline-radio", options: ["light", "dark"] } },
  args: {
    page: "light",
    color: DEFAULT_CANVAS_SELECTION,
    horizontal: false,
    index: 1,
    followPointer: false,
  },
};
export default meta;
type Story = StoryObj<typeof PageWithControls>;

const removeButton = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole("button", { name: "Remove this section" });

/** The pointer is nowhere on the list: nothing is drawn on the page. */
export const Idle: Story = { args: { index: null } };

/** The controls follow the pointer, and everything can be clicked. */
export const Interactive: Story = {
  args: { index: null, followPointer: true },
};

export const Hovered: Story = {};
export const HoveredOnDark: Story = { args: { page: "dark" } };

/** The first and the last item cannot be moved past the end of the list. */
export const FirstItem: Story = { args: { index: 0 } };

export const DeleteHovered: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.hover(removeButton(canvasElement));
  },
};

export const DeleteFocused: Story = {
  play: async ({ canvasElement }) => {
    while (document.activeElement !== removeButton(canvasElement)) {
      await userEvent.tab();
    }
  },
};

export const Confirming: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(removeButton(canvasElement));
  },
};
export const ConfirmingOnDark: Story = {
  ...Confirming,
  args: { page: "dark" },
};

export const ConfirmingRemoveHovered: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(removeButton(canvasElement));
    await userEvent.hover(removeButton(canvasElement));
  },
};

/** Asked with the keyboard: the focus is on Cancel, and Escape cancels. */
export const ConfirmingWithKeyboard: Story = {
  play: async (context) => {
    await DeleteFocused.play?.(context);
    await userEvent.keyboard("{Enter}");
  },
};

/** Cards side by side: narrower, and the add buttons are on their sides. */
export const HorizontalHovered: Story = { args: { horizontal: true } };
export const HorizontalConfirming: Story = {
  ...Confirming,
  args: { horizontal: true },
};

/** A project with a selection colour of its own, and a red one at that. */
export const RedSelectionColor: Story = {
  ...Confirming,
  args: { color: "#e11d48" },
};
