import {
  UPGRADE_CHECK_MAX_AGE_MS,
  askUpgradeCheck,
  checkIsDue,
  resetUpgradeCheck,
  upgradeCheckState,
  type UpgradeCheckState,
} from "./useUpgradeCheck";
import { StudioPublishError } from "@valbuild/shared/publish";
import type { UpgradeCheck, UpgradesClient } from "./upgradesClient";

const CHECKED: UpgradeCheck = {
  state: "checked",
  checkedAt: "2026-10-21T10:00:00.000Z",
  available: false,
  cves: { vulnerable: 0, severity: null, packages: [] },
  latest: { packages: [] },
  majors: { packages: [] },
};

describe("whether there is anything to upgrade", () => {
  afterEach(resetUpgradeCheck);

  test("is asked when never asked, and again only once the answer is hours old", () => {
    expect(checkIsDue({ status: "idle" }, 0)).toBe(true);
    const at = 1_000;
    const checked: UpgradeCheckState = {
      status: "checked",
      check: CHECKED,
      at,
    };
    expect(checkIsDue(checked, at + 60_000)).toBe(false);
    expect(checkIsDue(checked, at + UPGRADE_CHECK_MAX_AGE_MS + 1)).toBe(true);
    // A failure is asked again by a person, with Try again.
    expect(checkIsDue({ status: "failed", message: "x" }, at)).toBe(false);
  });

  test("two asking at once are one request", async () => {
    let asked = 0;
    const client: UpgradesClient = {
      check: async () => {
        asked++;
        return CHECKED;
      },
      dependencyFiles: async () => ({}),
    };
    await Promise.all([askUpgradeCheck(client), askUpgradeCheck(client)]);
    expect(asked).toBe(1);
  });

  describe("while Val Build does not answer", () => {
    /** Fails with each of `failures` in turn, then answers. */
    function flaky(failures: unknown[]) {
      let asked = 0;
      const client: UpgradesClient = {
        check: async () => {
          const failure = failures[asked++];
          if (failure !== undefined) throw failure;
          return CHECKED;
        },
        dependencyFiles: async () => ({}),
      };
      return { client, asked: () => asked };
    }
    const down = () => new StudioPublishError(502, "Bad gateway", undefined);

    test("is asked again, waiting longer each time, and says so without failing", async () => {
      const { client, asked } = flaky([down(), new TypeError("fetch failed")]);
      const seen: { waited: number; state: UpgradeCheckState }[] = [];
      await askUpgradeCheck(client, async (ms) => {
        seen.push({ waited: ms, state: upgradeCheckState() });
      });
      expect(asked()).toBe(3);
      expect(seen.map((s) => s.waited)).toEqual([1000, 2000]);
      // Never failed on the way: checking, then trying again.
      expect(seen.map((s) => s.state.status)).toEqual(["checking", "checking"]);
      expect(seen[1]?.state).toEqual({
        status: "checking",
        retry: { attempt: 2, of: 5 },
      });
      expect(upgradeCheckState().status).toBe("checked");
    });

    test("fails after the fifth try, with what Val Build said", async () => {
      const { client, asked } = flaky([down(), down(), down(), down(), down()]);
      const waits: number[] = [];
      await askUpgradeCheck(client, async (ms) => {
        waits.push(ms);
      });
      expect(asked()).toBe(5);
      expect(waits).toEqual([1000, 2000, 4000, 8000]);
      expect(upgradeCheckState()).toEqual({
        status: "failed",
        message: "Bad gateway",
      });
    });

    test("an answer that is not an outage is not asked again", async () => {
      const { client, asked } = flaky([
        new StudioPublishError(403, "Not allowed", undefined),
      ]);
      await askUpgradeCheck(client, async () => {});
      expect(asked()).toBe(1);
      expect(upgradeCheckState().status).toBe("failed");
    });
  });
});
