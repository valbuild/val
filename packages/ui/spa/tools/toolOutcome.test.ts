import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "../proposals/proposalsClient";
import {
  PageNoAnswerError,
  PageRefusedError,
  PageReloadedError,
} from "../components/shell/canvas/canvasInteraction";
import {
  classifyError,
  DeadlineError,
  failure,
  failureCodeOf,
  success,
  toAnswer,
} from "./toolOutcome";

/*
 * The one place a thrown thing gets a code, and the one place an outcome
 * becomes what the model reads. The errors are the ones the product's
 * clients throw (`ProposalsApiError`, `StudioPublishError`, `fetch`'s
 * `TypeError`, the canvas's page errors), made as those clients make them.
 */
const refused = (status: number, body: unknown) =>
  new ProposalsApiError(status, "Refused.", body);

describe("classifyError", () => {
  test.each([
    ["no answer at all", new TypeError("Failed to fetch"), "network"],
    ["Safari's no answer", new TypeError("Load failed"), "network"],
    ["the runner's deadline", new DeadlineError(30_000), "timeout"],
    [
      "a session that ran out",
      refused(401, { message: "Unauthorized" }),
      "signed-out",
    ],
    ["not a member", refused(403, { message: "Forbidden" }), "not-allowed"],
    [
      "the plan",
      refused(403, {
        error: {
          code: "trial-ended",
          billingUrl: "https://val.build/billing",
        },
      }),
      "plan",
    ],
    [
      "code mode turned off",
      refused(409, { details: { code: "code-mode-off", changedBy: null } }),
      "code-mode-off",
    ],
    [
      "the site's code mode off",
      refused(403, { details: { code: "site-code-mode-off" } }),
      "code-mode-off",
    ],
    [
      "the staging moved",
      refused(409, { details: { code: "inputs-moved" } }),
      "inputs-moved",
    ],
    [
      "someone pushed",
      refused(409, { details: { code: "someone-pushed" } }),
      "someone-pushed",
    ],
    [
      "another 409",
      refused(409, { details: { code: "committing" } }),
      "conflict",
    ],
    ["a 502", refused(502, { message: "Bad gateway" }), "server-error"],
    [
      "the publish API's 500",
      new StudioPublishError(500, "Boom.", null),
      "server-error",
    ],
    [
      "the publish API's 401",
      new StudioPublishError(401, "Unauthorized", null),
      "signed-out",
    ],
    [
      "a page gone silent",
      new PageNoAnswerError("No answer."),
      "page-not-answering",
    ],
    ["a page reloaded", new PageReloadedError("Gone."), "page-reloaded"],
    [
      "a page that refused",
      new PageRefusedError("No such element."),
      "page-refused",
    ],
  ])("%s", (_name, error, code) => {
    expect(classifyError(error, { kind: "reads" }).code).toBe(code);
  });

  test("anything else is the Studio's own fault, and never retried", () => {
    const failed = classifyError(
      new TypeError("Cannot read properties of undefined"),
      { kind: "reads" },
    );
    expect(failed).toMatchObject({ code: "internal", retry: "never" });
  });

  test("a write with no answer is read again before it is tried again", () => {
    expect(
      classifyError(new TypeError("Failed to fetch"), { kind: "writes" }).retry,
    ).toBe("after-reading");
    expect(
      classifyError(new TypeError("Failed to fetch"), { kind: "reads" }).retry,
    ).toBe("now");
    expect(
      classifyError(new DeadlineError(1000), { kind: "writes" }).retry,
    ).toBe("after-reading");
  });

  test("code mode off names who turned it off", () => {
    const failed = classifyError(
      refused(409, {
        details: { code: "code-mode-off", changedBy: "ada", changedAt: null },
      }),
      { kind: "writes", nameOf: (id) => (id === "ada" ? "Ada" : null) },
    );
    expect(failed).toMatchObject({
      code: "code-mode-off",
      retry: "ask-person",
    });
    expect(failed.message).toContain("Ada");
  });

  test("code that does not build (422) is the tool's own failure: change what was sent", () => {
    const failed = classifyError(
      refused(422, { message: "The proposal's code does not build." }),
      { kind: "reads", unprocessable: "quick-preview-failed" },
    );
    expect(failed).toMatchObject({
      code: "quick-preview-failed",
      retry: "change-args",
    });
  });

  test("an unknown 409 keeps the server's code", () => {
    expect(
      classifyError(refused(409, { details: { code: "committing" } }), {
        kind: "writes",
      }).details,
    ).toEqual({ serverCode: "committing" });
  });
});

describe("toAnswer", () => {
  test("a failure keeps today's success and error, and adds code and retry", () => {
    expect(
      toAnswer(
        failure("edit-no-match", "old_string is not in the file.", {
          extra: { line: 3 },
        }),
      ),
    ).toEqual({
      result: {
        success: false,
        code: "edit-no-match",
        retry: "change-args",
        error: "old_string is not in the file.",
        line: 3,
      },
      isError: true,
    });
  });

  test("a success is its value, and says when it took a second try", () => {
    expect(
      toAnswer({ ...success({ text: "hi" }), retried: "network" }),
    ).toEqual({
      result: {
        text: "hi",
        retried: { code: "network", note: expect.any(String) },
      },
      isError: false,
    });
    expect(toAnswer(success({ text: "hi" }, ["img-1"]))).toEqual({
      result: { text: "hi" },
      isError: false,
      images: ["img-1"],
    });
  });

  test("failureCodeOf reads back what toAnswer wrote", () => {
    expect(failureCodeOf(toAnswer(failure("network", "x")).result)).toBe(
      "network",
    );
    expect(failureCodeOf({ success: false, error: "x" })).toBeNull();
    expect(failureCodeOf({ success: false, code: "made-up" })).toBeNull();
    expect(failureCodeOf({ success: true })).toBeNull();
  });
});
