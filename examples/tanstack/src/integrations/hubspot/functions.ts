import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeHubSpot } from "../mock/services";
import { reach } from "../reach";

export type FoundForm = { id: string; title: string; detail: string };

/**
 * The forms in HubSpot, for someone with the role `marketing` in the
 * project's access settings. A project without access settings has no roles,
 * and everyone who can edit it can do this too.
 */
export const listForms = createServerFn()
  .validator((query: string) => query)
  .handler(async ({ data: query }): Promise<FoundForm[]> => {
    await requireValEditor({ role: "marketing" });
    const token = process.env.HUBSPOT_TOKEN;
    const response = await (token ? reach : fakeHubSpot)(
      "https://api.hubapi.com/marketing/v3/forms?limit=100",
      { headers: { Authorization: `Bearer ${token ?? ""}` } },
    );
    if (!response.ok) {
      throw new Error("HubSpot could not be reached. Try again in a moment.");
    }
    const {
      results,
    }: { results: { id: string; name: string; createdAt: string }[] } =
      await response.json();
    // HubSpot cannot search its forms by name, so it is done here
    return results
      .filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()))
      .map(({ id, name, createdAt }) => ({
        id,
        title: name,
        detail: `Made ${createdAt.slice(0, 10)}`,
      }));
  });
