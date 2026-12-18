import fs from "fs";
import os from "os";
import path from "path";
import { error } from "./logger";
import { publish } from "./publish";
import { runPublish } from "./publish/runPublish";
import { validateOnce } from "./validate";

jest.mock("./validate");
// chalk is ESM-only, which jest cannot load as CommonJS.
jest.mock("./logger", () => ({ error: jest.fn() }));
jest.mock("./publish/runPublish", () => ({
  ...jest.requireActual("./publish/runPublish"),
  runPublish: jest.fn(),
}));

const mockValidateOnce = jest.mocked(validateOnce);
const mockRunPublish = jest.mocked(runPublish);
const mockError = jest.mocked(error);

/**
 * `val publish` validates first: content that does not validate does not go
 * live. It is what lets the Studio trust a connected project's published
 * content without checking every file itself (docs/plans/studio-validate.md).
 */
describe("val publish validates before it publishes", () => {
  let log: jest.SpyInstance;
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    process.exitCode = undefined;
    log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    errorLog = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockRunPublish.mockResolvedValue({
      status: "verified",
      publishId: "p1",
      artifacts: 1,
      uploaded: 0,
      uploadedBytes: 0,
      previewUrl: null,
    });
  });

  afterEach(() => {
    log.mockRestore();
    errorLog.mockRestore();
    process.exitCode = undefined;
  });

  test("a validation error stops the publish before anything is built", async () => {
    mockValidateOnce.mockResolvedValue(2);
    await publish({ root: "/project", dryRun: true });
    expect(mockValidateOnce).toHaveBeenCalledWith({
      projectRoot: "/project",
      fix: false,
      // Refused on what the Studio's Publish refuses on, and no more.
      blockingOnly: true,
    });
    expect(mockRunPublish).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalledWith(
      "Not published: 2 validation errors.",
    );
    expect(process.exitCode).toBe(1);
  });

  test("it never fixes: CI must not rewrite what it was asked to publish", async () => {
    mockValidateOnce.mockResolvedValue(0);
    await publish({ root: "/project" });
    expect(mockValidateOnce).toHaveBeenCalledWith(
      expect.objectContaining({ fix: false }),
    );
  });

  test("content that validates is published", async () => {
    mockValidateOnce.mockResolvedValue(0);
    await publish({ root: "/project", dryRun: true });
    expect(mockRunPublish).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBeUndefined();
  });

  test("--skip-validation publishes without validating", async () => {
    await publish({ root: "/project", dryRun: true, skipValidation: true });
    expect(mockValidateOnce).not.toHaveBeenCalled();
    expect(mockRunPublish).toHaveBeenCalledTimes(1);
  });
});

describe("--timings-file", () => {
  let dir: string;

  beforeEach(() => {
    jest.resetAllMocks();
    process.exitCode = undefined;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "val-timings-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.exitCode = undefined;
  });

  test("a publish that throws is written with the exit code it ends with", async () => {
    // cli.ts sets the exit code for a throw, after the file has been written.
    mockValidateOnce.mockRejectedValue(new Error("val.config.ts is invalid"));
    const file = path.join(dir, "timings.json");
    await expect(
      publish({ root: "/project", dryRun: true, timingsFile: file }),
    ).rejects.toThrow("val.config.ts is invalid");
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({
      exitCode: 1,
    });
  });
});
