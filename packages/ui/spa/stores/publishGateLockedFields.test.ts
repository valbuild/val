import {
  Internal,
  initVal,
  resolveAccess,
  type ModuleFilePath,
  type PatchId,
  type SettingsSource,
} from "@valbuild/core";
import { createSystem } from "./createSystem";
import { accessViewOf } from "../hooks/useAccess";

/**
 * The publish gate does not wait for an error in a field the person
 * publishing cannot change (`partitionLockedErrors`): it is hidden from them,
 * or read-only, by its schema or by a permission they do not hold. Nobody at
 * that keyboard could unblock it, so blocking on it was a Publish button that
 * could never be pressed.
 *
 * A module that is read-only only because of WHERE they are (no
 * `val:main:write`) is not a field's lock, and still blocks: the person who
 * made the change can fix it.
 */
const project = () => {
  const { c, s } = initVal();
  return [
    c.define(
      "/page.val.ts",
      s.object({
        title: s.string().minLength(4),
        code: s.string().minLength(4).readonly(),
        secret: s.string().minLength(4).hidden(),
        price: s.string().minLength(4).readonly({ unless: "pricing:edit" }),
        seo: s
          .object({
            slug: s.string().minLength(4),
          })
          .hidden({ unless: "seo:edit" }),
      }),
      {
        title: "A title",
        code: "abcd",
        secret: "abcd",
        price: "1000",
        seo: { slug: "slug" },
      },
    ),
  ];
};

const PAGE = "/page.val.ts" as ModuleFilePath;

function makeSystem() {
  const publishes: PatchId[][] = [];
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: (() => {
      let next = 0;
      return () => `locked-${++next}` as PatchId;
    })(),
    saveFlushTimeoutMs: 50,
    savePatches: async ({ patches, parentRef }) => ({
      status: "saved",
      newPatchIds: patches.map((patch) => patch.patchId),
      parentRef,
    }),
    publishPatches: async (request) => {
      publishes.push(request.patchIds);
      return { status: "published" };
    },
  });
  system.host.receive(project());
  system.stat.receiveStat({ patches: [], baseSha: "sha" });
  return { system, publishes };
}

/** Someone who may edit and publish the site, and nothing of the project's. */
function editor(extra: string[] = []) {
  const settings: SettingsSource = {
    access: {
      roles: {
        editor: [
          "val:main:write",
          "val:proposal:write",
          "val:publish",
          ...extra,
        ],
      },
      members: { usr_1: { roles: ["editor"] } },
    },
  };
  return accessViewOf(
    resolveAccess(settings, {
      kind: "user",
      profileId: "usr_1",
      email: null,
    }),
    "main",
  );
}

async function publishWithInvalid(
  path: string[],
  asSeen?: ReturnType<typeof editor>,
) {
  const { system, publishes } = makeSystem();
  if (asSeen !== undefined) {
    system.setSchemasAsSeen(asSeen.asSeenAll);
  }
  // Too short for every field's `minLength(4)`. Written straight to the
  // store: nothing below the Studio's fields stops a write to a locked
  // field, which is how such an error arrives (code, another person, the
  // assistant).
  await system.patchStore.createPatch(PAGE, [
    { op: "replace", path, value: "x" },
  ]);
  const res = await system.publish([]);
  system.dispose();
  return { res, publishes };
}

describe("the publish gate and errors in fields you cannot change", () => {
  it("still refuses an error in a field anyone can change", async () => {
    const { res, publishes } = await publishWithInvalid(["title"]);
    expect(res).toMatchObject({
      status: "refused",
      reason: "validation-errors",
    });
    expect(publishes).toEqual([]);
  });

  it("publishes over an error in a plain .readonly() field", async () => {
    const { res, publishes } = await publishWithInvalid(["code"]);
    expect(res).toMatchObject({ status: "published" });
    expect(publishes).toHaveLength(1);
  });

  it("publishes over an error in a plain .hidden() field", async () => {
    const { res } = await publishWithInvalid(["secret"]);
    expect(res).toMatchObject({ status: "published" });
  });

  it("refuses an error in a permission-locked field for someone who holds it", async () => {
    // Unrestricted: no lens set, the schemas as they are.
    const unrestricted = await publishWithInvalid(["price"]);
    expect(unrestricted.res).toMatchObject({ status: "refused" });
    const holder = await publishWithInvalid(
      ["price"],
      editor(["pricing:edit"]),
    );
    expect(holder.res).toMatchObject({ status: "refused" });
  });

  it("publishes over an error in a permission-locked field for someone who does not hold it", async () => {
    const { res } = await publishWithInvalid(["price"], editor());
    expect(res).toMatchObject({ status: "published" });
  });

  it("publishes over an error inside a container hidden by a permission", async () => {
    const { res } = await publishWithInvalid(["seo", "slug"], editor());
    expect(res).toMatchObject({ status: "published" });
  });

  it("still refuses when the module is read-only only because of where you are", async () => {
    const settings: SettingsSource = {
      access: {
        roles: { publisher: ["val:publish"] },
        members: { usr_1: { roles: ["publisher"] } },
      },
    };
    const publisher = accessViewOf(
      resolveAccess(settings, {
        kind: "user",
        profileId: "usr_1",
        email: null,
      }),
      "main",
    );
    // Every field is read-only for them -- but not by its own lock.
    const pageSchema = Internal.getSchema(project()[0])?.["executeSerialize"]();
    expect(pageSchema && publisher.asSeen(pageSchema).readonly).toBe(true);
    const { res } = await publishWithInvalid(["title"], publisher);
    expect(res).toMatchObject({ status: "refused" });
  });
});
