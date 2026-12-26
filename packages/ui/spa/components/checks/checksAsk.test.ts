import {
  checksAskRequest,
  heldPublishAskTarget,
  proposalAskTarget,
  readHeldPublishLink,
} from "./checksAsk";

/*
 * What Ask sends about a failing check (valbuild/home
 * `docs/plans/checks.md`, decision 12), and the link to a held publish.
 */

const PROPOSAL = "0123456789abcdef0123";

test("a proposal's failing check: about that check on that proposal, opening the proposal's Checks", () => {
  expect(
    checksAskRequest({
      target: proposalAskTarget(PROPOSAL),
      failing: ["Front page"],
      overrides: true,
      subject: "proposal",
    }),
  ).toEqual({
    kind: "failing-check",
    title: "Look at the failing check ‘Front page’",
    message:
      "‘Front page’ fails in this proposal. Can you look at it, and publish it anyway if that is right?",
    link: { label: "Open the failure", path: "/val/checks" },
    proposal: PROPOSAL,
    about: { kind: "failing-check", key: `${PROPOSAL}:Front page` },
  });
});

test("a held site publish: no proposal, and its link names the publish", () => {
  const request = checksAskRequest({
    target: heldPublishAskTarget("J7"),
    failing: ["a", "b", "c", "d"],
    overrides: true,
    subject: "publish",
  });
  expect(request.proposal).toBeNull();
  expect(request.about).toEqual({ kind: "failing-check", key: "J7:a" });
  expect(request.message).toMatch(/^‘a’, ‘b’, ‘c’ and 1 more fail in this/);
  const { path } = request.link;
  expect(path).toBe("/val/checks?val_held_publish=J7");
  expect(readHeldPublishLink(path.slice(path.indexOf("?")))).toBe("J7");
});

test("switched off: the owners are asked for the switch, and told where it is", () => {
  const request = checksAskRequest({
    target: proposalAskTarget(PROPOSAL),
    failing: ["Front page"],
    overrides: false,
    subject: "proposal",
  });
  expect(request.title).toBe("Switch Publish past failing checks on");
  expect(request.message).toMatch(/Checks section in Val Build/);
  expect(request.about?.kind).toBe("checks-overrides");
});

test("a check with a very long name still fits what Val Build takes", () => {
  const request = checksAskRequest({
    target: proposalAskTarget(PROPOSAL),
    failing: ["x".repeat(500)],
    overrides: true,
    subject: "proposal",
  });
  expect(request.title.length).toBeLessThanOrEqual(120);
  expect(request.about?.key.length).toBeLessThanOrEqual(200);
});

test("a link that names no publish, or not one, opens none", () => {
  expect(readHeldPublishLink("")).toBeNull();
  expect(readHeldPublishLink("?val_held_publish=")).toBeNull();
  expect(readHeldPublishLink("?val_held_publish=../x")).toBeNull();
});
