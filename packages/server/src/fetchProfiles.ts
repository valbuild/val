import { z } from "zod";
import { fromError } from "zod-validation-error";
import { fetchFresh } from "./crossRequest";

const ProfilesResponse = z.object({
  profiles: z.array(
    z.object({
      profileId: z.string(),
      fullName: z.string(),
      email: z.string().optional(),
      avatar: z
        .object({
          url: z.string(),
        })
        .nullable(),
    }),
  ),
});

/** Someone with access to the project, as Val Build names them. */
export type ValProfile = z.infer<typeof ProfilesResponse>["profiles"][number];

/**
 * The people of a project, from the content host. One function for the two
 * who ask: the Studio (`/profiles`) and the server itself, when an app asks
 * who is editing (`ValRuntime.editorOf`).
 */
export async function fetchProfiles({
  valContentUrl,
  project,
  headers,
}: {
  valContentUrl: string;
  project: string;
  headers: Record<string, string>;
}): Promise<
  | { status: 200; json: { profiles: ValProfile[] } }
  | { status: 401 | 500; json: { message: string } }
> {
  try {
    const upstreamRes = await fetchFresh(
      `${valContentUrl}/v1/${project}/profiles`,
      { method: "GET", headers },
    );
    if (!upstreamRes.ok) {
      const text = await upstreamRes.text();
      const isAuthError =
        upstreamRes.status === 401 || upstreamRes.status === 403;
      return {
        status: isAuthError ? 401 : 500,
        json: {
          message: isAuthError
            ? `Profile authentication failed: ${upstreamRes.status} ${text}`
            : `Profiles failed: ${upstreamRes.status} ${text}`,
        },
      };
    }
    const parseRes = ProfilesResponse.safeParse(await upstreamRes.json());
    if (!parseRes.success) {
      return {
        status: 500,
        json: {
          message:
            "Could not parse profiles response: " +
            fromError(parseRes.error).toString(),
        },
      };
    }
    return { status: 200, json: { profiles: parseRes.data.profiles } };
  } catch (err) {
    return {
      status: 500,
      json: {
        message: err instanceof Error ? err.message : "Profiles request failed",
      },
    };
  }
}
