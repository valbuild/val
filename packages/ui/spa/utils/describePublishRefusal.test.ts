import { describePublishRefusal } from "./describePublishRefusal";
import type { PatchId, ModuleFilePath } from "@valbuild/core";

/**
 * Every refusal says what it is.
 *
 * The call site used to be an if/else over two reasons, so when the publish gate
 * grew two more they were both reported as "A publish is already in progress" —
 * a message that is not just unhelpful but false.
 */
describe("describePublishRefusal", () => {
  test("validation errors name the modules", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "validation-errors",
      modules: ["/a.val.ts" as ModuleFilePath, "/b.val.ts" as ModuleFilePath],
    });
    expect(said.message).toContain("validation errors");
    expect(said.details).toContain("/a.val.ts");
    expect(said.details).toContain("/b.val.ts");
  });

  test("edits held for a schema change offer the edits, where they are settled", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "held-edits",
      patchIds: ["p1" as PatchId, "p2" as PatchId],
    });
    expect(said.message).toContain("2 edits do not fit");
    expect(said.action).toBe("show-held-edits");
  });

  test("a publish already running says so", () => {
    expect(
      describePublishRefusal({
        status: "refused",
        reason: "already-publishing",
      }).message,
    ).toContain("already in progress");
  });

  test("changes held for the plan give its reason, and no retry that cannot help", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
      planRefusal:
        "site has used this week's 1,000 changes on the Free plan. An owner can upgrade to Pro: https://admin.val.build/orgs/acme/billing",
    });
    expect(said.message).toContain("plan");
    expect(said.details).toContain("upgrade to Pro");
    expect(said.details).toContain("changes are kept");
    expect(said.details).not.toMatch(/connection|try again/i);
  });

  test("changes the service explained it cannot take say why, link to the fix, and offer no save that cannot help", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
      saveFailure: "Val Build answered with an error.",
      saveProblem: {
        code: "repository-no-access",
        message: "Val's GitHub app cannot read acme/site.",
        action: {
          label: "Open repository settings",
          url: "https://admin.val.build/~/acme/site/repository?check=1",
        },
        retryable: false,
      },
    });
    expect(said.message).toBe("Val's GitHub app cannot read acme/site.");
    expect(said.action).toEqual({
      kind: "open-url",
      label: "Open repository settings",
      url: "https://admin.val.build/~/acme/site/repository?check=1",
    });
    expect(said.details).toContain("saved once that is fixed");
    expect(said.details).not.toMatch(/save them again/i);
  });

  test("an explained failure that asking again can help, with no page to fix it on, offers Save again", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
      saveFailure: "Val Build is busy.",
      saveProblem: {
        code: "publish-in-progress",
        message: "A publish is already in progress.",
        retryable: true,
      },
    });
    expect(said.message).toBe("A publish is already in progress.");
    expect(said.action).toBe("retry-save");
  });

  test("unsaved changes say nothing was lost", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
    });
    expect(said.message).toContain("could not be saved");
    expect(said.details).toContain("no work is lost");
  });

  test("unsaved changes do not blame the connection", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
    });
    expect(said.details).not.toMatch(/connection|network/i);
    // Nothing to press: the sync is retrying by itself.
    expect(said.action).toBeUndefined();
  });

  test("a save the content service failed says so, and offers to save again", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "unsaved-changes",
      patchIds: ["p1" as PatchId],
      saveFailure:
        "Val Build answered with an error, so Val could not save your change.",
    });
    expect(said.message).toContain("could not be saved");
    expect(said.details).toContain("Val Build answered with an error");
    expect(said.details).toContain("no work is lost");
    expect(said.details).not.toMatch(/connection|network/i);
    expect(said.action).toBe("retry-save");
  });

  test("a moved chain asks to try again", () => {
    const said = describePublishRefusal({
      status: "refused",
      reason: "chain-moved",
    });
    expect(said.message).toContain("changed while it was being checked");
    expect(said.details).toContain("Try again");
  });

  /** Every reason gets its own message: none falls through to the default. */
  test("no reason reports another reason's message", () => {
    const messages = [
      describePublishRefusal({
        status: "refused",
        reason: "validation-errors",
        modules: [],
      }).message,
      describePublishRefusal({
        status: "refused",
        reason: "already-publishing",
      }).message,
      describePublishRefusal({
        status: "refused",
        reason: "unsaved-changes",
        patchIds: [],
      }).message,
      describePublishRefusal({ status: "refused", reason: "chain-moved" })
        .message,
    ];
    expect(new Set(messages).size).toBe(messages.length);
  });
});
