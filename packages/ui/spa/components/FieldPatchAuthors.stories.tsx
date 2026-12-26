import type { Meta, StoryObj } from "@storybook/react";
import { ModuleFilePath } from "@valbuild/core";
import {
  FieldPatchAuthorsPure,
  PatchAuthorsSummary,
} from "./FieldPatchAuthors";
import { PendingPatch, Profile } from "./ValProvider";
import { placeholderAvatar } from "./stories/placeholderAssets";

const now = new Date("2025-03-24T12:00:00Z");

const basePatches = (authorId: string): PendingPatch[] => [
  {
    moduleFilePath: "/content/articles.val.ts" as ModuleFilePath,
    patch: [{ op: "replace", path: ["title"], value: "Hello" }],
    isPending: true,
    createdAt: "2025-03-24T11:45:00Z",
    authorId,
    sessionId: null,
    isCommitted: undefined,
  },
  {
    moduleFilePath: "/content/articles.val.ts" as ModuleFilePath,
    patch: [{ op: "add", path: ["tags", "-"], value: "news" }],
    isPending: true,
    createdAt: "2025-03-24T11:30:00Z",
    authorId,
    sessionId: null,
    isCommitted: undefined,
  },
];

const alice: Profile = { fullName: "Alice Andersen", avatar: null };
const bob: Profile = {
  fullName: "Bob Berntsen",
  avatar: { url: placeholderAvatar("bob", 48) },
};
const carol: Profile = { fullName: "Carol Christensen", avatar: null };
const dave: Profile = { fullName: "Dave Dahl", avatar: null };
const eve: Profile = { fullName: "Eve Eriksen", avatar: null };

const meta: Meta<typeof FieldPatchAuthorsPure> = {
  title: "Components/FieldPatchAuthors",
  component: FieldPatchAuthorsPure,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="p-8 bg-bg-primary flex items-center justify-end min-h-[80px]">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof FieldPatchAuthorsPure>;

export const SingleAuthor: Story = {
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{ alice: basePatches("alice") }}
      profilesByAuthorIds={{ alice }}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

export const SingleAuthorWithAvatar: Story = {
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{ bob: basePatches("bob") }}
      profilesByAuthorIds={{ bob }}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

export const MultipleAuthors: Story = {
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{
        alice: basePatches("alice"),
        bob: basePatches("bob"),
        carol: basePatches("carol"),
      }}
      profilesByAuthorIds={{ alice, bob, carol }}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

export const ManyAuthors: Story = {
  name: "Many Authors (overflow badge)",
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{
        alice: basePatches("alice"),
        bob: basePatches("bob"),
        carol: basePatches("carol"),
        dave: basePatches("dave"),
        eve: basePatches("eve"),
      }}
      profilesByAuthorIds={{ alice, bob, carol, dave, eve }}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

const manyPatches = (authorId: string): PendingPatch[] =>
  Array.from({ length: 20 }, (_, i) => ({
    moduleFilePath: "/content/articles.val.ts" as ModuleFilePath,
    patch: [
      { op: "replace" as const, path: ["title"], value: `Edit ${i + 1}` },
    ],
    isPending: true,
    createdAt: new Date(now.getTime() - i * 5 * 60 * 1000).toISOString(),
    authorId,
    sessionId: null,
    isCommitted: undefined,
  }));

export const ManyPatches: Story = {
  name: "Many Patches (scroll)",
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{
        alice: manyPatches("alice"),
        bob: manyPatches("bob"),
      }}
      profilesByAuthorIds={{ alice, bob }}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

export const UnknownAuthor: Story = {
  name: "Unknown Author (fallback icon)",
  render: () => (
    <FieldPatchAuthorsPure
      patchesByAuthorIds={{ unknown42: basePatches("unknown42") }}
      profilesByAuthorIds={{}}
      now={now}
      mode="http"
      portalContainer={null}
    />
  ),
};

export const SummaryLinkOnly: Story = {
  name: "Summary (link-only, outside compare)",
  render: () => (
    <button
      className="flex items-center"
      onClick={() => alert("Would navigate to compare view")}
    >
      <PatchAuthorsSummary
        patchesByAuthorIds={{
          alice: basePatches("alice"),
          bob: basePatches("bob"),
        }}
        profilesByAuthorIds={{ alice, bob }}
        now={now}
        mode="http"
      />
    </button>
  ),
};

export const SummaryWithHistoryIcon: Story = {
  name: "Summary (with history icon, inside compare)",
  render: () => (
    <button className="flex items-center">
      <PatchAuthorsSummary
        patchesByAuthorIds={{
          alice: basePatches("alice"),
          bob: basePatches("bob"),
          carol: basePatches("carol"),
        }}
        profilesByAuthorIds={{ alice, bob, carol }}
        now={now}
        mode="http"
        showHistoryIcon
      />
    </button>
  ),
};
