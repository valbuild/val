/**
 * @jest-environment jsdom
 */
// FIRST: the store layer builds a `TextEncoder` at module scope.
import "../../stores/react/testPolyfills";
import { act, render, screen } from "@testing-library/react";
import { initVal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import type { ReactNode } from "react";
import { createSystem, type System } from "../../stores/createSystem";
import { ValSystemProvider } from "../../stores/react/SystemContext";
import { AccessContext } from "../../hooks/useAccess";
import { useAccessViewOf } from "../../hooks/useAccessViewOf";
import { useSchemaAtPath } from "../ValFieldProvider";

jest.mock("../../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

/**
 * Access in the Studio, through the same hook `ValProvider` provides it with
 * (`useAccessViewOf`) and the same schema hook every field reads.
 */
const project = () => {
  const { c, s } = initVal();
  return [
    c.define("/settings.val.ts", s.settings(), {
      access: {
        roles: {
          contributor: ["val:proposal:write"],
          finance: ["pricing:edit", "val:main:write"],
          admin: ["val:settings:write"],
        },
        members: {
          usr_siri: { roles: ["finance"], locales: null },
          usr_erik: { roles: ["admin"], locales: null },
        },
        default: ["contributor"],
      },
    }),
    c.define(
      "/page.val.ts",
      s.object({
        title: s.string(),
        price: s.number().readonly({ unless: "pricing:edit" }),
      }),
      { title: "Hello", price: 49 },
    ),
  ];
};

function makeSystem(): System {
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: (() => {
      let next = 0;
      return () => `access-${++next}` as never;
    })(),
  });
  system.host.receive(project());
  return system;
}

function AsPerson({
  system,
  profileId,
  where = "main",
  identityKnown = true,
  children,
}: {
  system: System;
  profileId: string;
  where?: "main" | "proposal";
  identityKnown?: boolean;
  children: ReactNode;
}) {
  const view = useAccessViewOf(system, {
    mode: "http",
    profileId,
    email: null,
    identityKnown,
    where,
  });
  return (
    <AccessContext.Provider value={view}>{children}</AccessContext.Provider>
  );
}

function ReadonlyOf({ path }: { path: string }) {
  const schema = useSchemaAtPath(path as SourcePath);
  return (
    <span data-testid={path}>
      {schema.status === "success"
        ? schema.data.readonly
          ? "readonly"
          : "editable"
        : schema.status}
    </span>
  );
}

const TITLE = '/page.val.ts?p="title"';
const PRICE = '/page.val.ts?p="price"';

function renderAs(
  system: System,
  profileId: string,
  where: "main" | "proposal" = "main",
  identityKnown = true,
) {
  return render(
    <ValSystemProvider system={system}>
      <AsPerson
        system={system}
        profileId={profileId}
        where={where}
        identityKnown={identityKnown}
      >
        <ReadonlyOf path={TITLE} />
        <ReadonlyOf path={PRICE} />
      </AsPerson>
    </ValSystemProvider>,
  );
}

describe("access in the Studio", () => {
  it("a field read-only unless a permission is editable for its holder alone", () => {
    const system = makeSystem();
    renderAs(system, "usr_siri");
    expect(screen.getByTestId(TITLE).textContent).toBe("editable");
    expect(screen.getByTestId(PRICE).textContent).toBe("editable");
    system.dispose();
  });

  it("without the permission to write on the site, every field is read-only there", () => {
    const system = makeSystem();
    renderAs(system, "usr_anna");
    expect(screen.getByTestId(TITLE).textContent).toBe("readonly");
    expect(screen.getByTestId(PRICE).textContent).toBe("readonly");
    system.dispose();
  });

  it("until the person is known, nothing is taken away", () => {
    const system = makeSystem();
    // Anna is read-only on the site, once the Studio knows she is Anna.
    renderAs(system, "usr_anna", "main", false);
    expect(screen.getByTestId(TITLE).textContent).toBe("editable");
    expect(screen.getByTestId(PRICE).textContent).toBe("editable");
    system.dispose();
  });

  it("in a proposal a contributor writes, and still not the price", () => {
    const system = makeSystem();
    renderAs(system, "usr_anna", "proposal");
    expect(screen.getByTestId(TITLE).textContent).toBe("editable");
    expect(screen.getByTestId(PRICE).textContent).toBe("readonly");
    system.dispose();
  });

  it("an unpublished access edit changes nothing until it is published", async () => {
    const system = makeSystem();
    renderAs(system, "usr_anna", "proposal");
    await act(async () => {
      // Anna gives herself finance, as a draft.
      await system.patchStore.createPatch(
        "/settings.val.ts" as ModuleFilePath,
        [
          {
            op: "add",
            path: ["access", "members", "usr_anna"],
            value: { roles: ["finance"], locales: null },
          },
        ],
      );
    });
    // The draft has it; what is in effect does not.
    expect(
      JSON.stringify(
        system.sourceStore.moduleSource("/settings.val.ts" as ModuleFilePath),
      ),
    ).toContain("usr_anna");
    expect(screen.getByTestId(PRICE).textContent).toBe("readonly");
    system.dispose();
  });

  it("the same change, once published, takes effect", async () => {
    const system = makeSystem();
    renderAs(system, "usr_anna", "proposal");
    expect(screen.getByTestId(PRICE).textContent).toBe("readonly");
    const { c, s } = initVal();
    await act(async () => {
      system.host.receive([
        c.define("/settings.val.ts", s.settings(), {
          access: {
            roles: {
              contributor: ["val:proposal:write"],
              finance: ["pricing:edit", "val:main:write"],
            },
            members: { usr_anna: { roles: ["finance"], locales: null } },
            default: ["contributor"],
          },
        }),
        project()[1],
      ]);
    });
    expect(screen.getByTestId(PRICE).textContent).toBe("editable");
    system.dispose();
  });
});
