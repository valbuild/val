import { publishFailure } from "./publishFailure";

describe("a failed publish, as the person is told it", () => {
  test("a step that kept failing on our side: what happened, that the changes are kept, the raw text under Details", () => {
    const told = publishFailure(
      "verify failed 3 times: The canary could not be published (503).",
    );
    expect(told.message).toBe(
      "Your changes were not published: Val could not check the new version of the site before putting it live. Nothing on the site changed, and your changes are kept.",
    );
    expect(told.details).toBe(
      "verify failed 3 times: The canary could not be published (503).",
    );
  });

  test("names the step that failed, and says so without one too", () => {
    expect(publishFailure("upload failed 2 times").message).toMatch(
      /could not upload the new version of the site/,
    );
    expect(publishFailure("build failed 3 times: boom").message).toMatch(
      /could not build the new version of the site/,
    );
    expect(publishFailure("seal-write failed 3 times: x").message).toMatch(
      /could not put the new version of the site live/,
    );
    expect(publishFailure("frobnicate failed 3 times: x").message).toMatch(
      /^Your changes were not published: Val could not finish publishing them\./,
    );
  });

  test("a message already written for the person is left as it is", () => {
    expect(
      publishFailure(
        "The live site's stylesheet could not be read (the site answered 404), so the site was not published without it. Try again.",
      ),
    ).toEqual({
      message:
        "The live site's stylesheet could not be read (the site answered 404), so the site was not published without it. Try again.",
    });
  });
});
