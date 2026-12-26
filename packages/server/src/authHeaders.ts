import { VAL_CLIENT_HEADERS } from "./valClient";

/** A call to the content host as one person: by their token, or on their behalf. */
export function getProfileAuthHeaders(
  auth: { apiKey: string } | { pat: string },
  data: { sub: string } | null,
  type: "application/json",
): Record<string, string> {
  if ("pat" in auth) {
    return {
      ...VAL_CLIENT_HEADERS,
      "x-val-pat": auth.pat,
      "Content-Type": type,
    };
  }
  if ("apiKey" in auth && data) {
    return {
      ...getAuthHeaders(auth.apiKey, type),
      "x-val-profile-id": data.sub,
    };
  }
  throw new Error("Invalid auth");
}

export function getAuthHeaders(
  token: string,
  type?: "application/json" | "application/json-patch+json",
): Record<string, string> {
  if (!type) {
    return {
      ...VAL_CLIENT_HEADERS,
      Authorization: `Bearer ${token}`,
    };
  }
  return {
    ...VAL_CLIENT_HEADERS,
    "Content-Type": type,
    Authorization: `Bearer ${token}`,
  };
}
