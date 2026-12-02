import { Internal } from "@valbuild/core";
import { Api, ApiEndpoint, ClientOf, ClientFetchErrors } from "./ApiRoutes";
import { fromError } from "zod-validation-error";
import { SharedValConfig } from "./SharedValConfig";
import { getErrorMessageFromUnknownJson } from "./getErrorMessageFromUnknownJson";

export type ValClient = ClientOf<Api>;
export const createValClient = (
  host: string,
  config: SharedValConfig | null, // We want to use this in the future
  options?: {
    /**
     * What sends a request. The network's `fetch` unless given.
     *
     * The demo passes one that hands the `Request` to Val's server running in
     * the same tab (`@valbuild/server/browser`), so everything on both sides
     * of the call is the real thing and only the network is gone.
     */
    fetch?: (input: string, init: RequestInit) => Promise<Response>;
  },
): ValClient => {
  const send = options?.fetch ?? ((input, init) => fetch(input, init));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyApi = Api as any;
  return (async (path, method, req) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyReq = req as any;
    let fullPath: string = path;
    if (anyReq?.path && anyReq.path.length > 0) {
      fullPath += anyReq.path;
    }
    if (anyReq.query) {
      const params: [string, string][] = [];
      for (const key of Object.keys(anyReq.query)) {
        if (Array.isArray(anyReq.query?.[key])) {
          for (const value of anyReq.query?.[key] || []) {
            if (value !== undefined) {
              params.push([key, value.toString()]);
            }
          }
        } else {
          if (anyReq.query?.[key] !== undefined) {
            params.push([key, anyReq?.query?.[key].toString()]);
          }
        }
      }
      if (anyReq?.query && params.length > 0) {
        fullPath += `?${new URLSearchParams(params).toString()}`;
      }
    }
    const apiEndpoint: ApiEndpoint = anyApi?.[path]?.[method];
    if (!apiEndpoint) {
      return {
        status: null,
        json: {
          message: `Invalid route ${path} with method ${
            method as string
          }. This is most likely a Val bug.`,
          type: "client_side_validation_error",
          details: {
            validationError: `Route ${path} with method ${
              method as string
            } not found.`,
            data: {
              routes: Object.keys(anyApi || {}),
              methods: Object.keys(anyApi?.[path] || {}),
              route: path,
              method,
            },
          },
        },
      } satisfies ClientFetchErrors;
    }
    const reqBodyResult = apiEndpoint.req.body?.safeParse(anyReq.body);
    if (reqBodyResult && !reqBodyResult.success) {
      Internal.log.error(
        "Got an invalid request body while validating client-side. This is most likely a Val bug.",
        {
          path,
          method,
          body: anyReq.body,
          error: reqBodyResult.error,
        },
      );
      return {
        status: null,
        json: {
          message:
            "There was an issue validating your data. This is most likely a Val bug.",
          type: "client_side_validation_error",
          details: {
            validationError: fromError(reqBodyResult.error).toString(),
            data: anyReq.body,
          },
        },
      } satisfies ClientFetchErrors;
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (anyReq?.headers) {
      for (const [name, value] of Object.entries(anyReq.headers)) {
        if (typeof value === "string") {
          headers[name] = value;
        }
      }
    }
    try {
      const res = await send(`${host}${fullPath}`, {
        method: method as string,
        headers,
        body:
          anyReq.body !== undefined ? JSON.stringify(anyReq.body) : undefined,
        ...(anyReq.keepalive === true ? { keepalive: true } : {}),
      }).then(async (res) => {
        const contentTypeHeaders = res.headers.get("content-type");
        if (res.status === 413) {
          return {
            status: 413,
            json: {
              message: `Request too large.`,
              method: method as string,
              path: path,
            },
          } satisfies ClientFetchErrors;
        }
        /*
         * Not modified: the route answered an ETag the caller sent back
         * (`/manifest`). A 304 carries no body, so there is no JSON to read;
         * it is handed on as `null` and checked against the route like any
         * other answer.
         */
        if (res.status === 304) {
          const notModified = { status: 304, json: null };
          if (apiEndpoint.res?.safeParse(notModified).success === false) {
            return {
              status: null,
              json: {
                type: "client_side_validation_error",
                message: `Invalid response (304 from a route that does not answer one). This could be a result of mismatched Val versions.`,
                details: {
                  validationError: "Unexpected 304",
                  data: { status: res.status },
                },
              },
            } satisfies ClientFetchErrors;
          }
          return notModified;
        }
        if (!contentTypeHeaders?.includes("application/json")) {
          return {
            status: null,
            json: {
              type: "client_side_validation_error",
              message: `Invalid response (expected JSON, but got something else). This could be a result of mismatched Val versions or a transient error. ${res.status}`,
              details: {
                validationError: "Invalid content type",
                data: {
                  status: res.status,
                  contentType: contentTypeHeaders,
                },
              },
            },
          } satisfies ClientFetchErrors;
        }
        const json = await res.json();
        const valClientResult = {
          status: res.status,
          json,
        };
        if (res.status === 500) {
          Internal.log.error("Server responded with an error", json);
          /*
           * A 500 the route DECLARES is an answer, not just a failure, and is
           * handed on as declared. `DELETE /patches` is why: its 500 names the
           * changes a running publish holds, and the ones it deleted all the
           * same. Every 500 used to be flattened to its message here, so the
           * Studio never saw either -- it could not offer to cancel the
           * publish, and kept showing changes that were already gone.
           */
          const declared = apiEndpoint.res?.safeParse(valClientResult);
          if (declared?.success) {
            return valClientResult;
          }
          const message = getErrorMessageFromUnknownJson(json, "Unknown error");
          return {
            status: 500,
            json: {
              type: "unknown",
              message,
            },
          } satisfies ClientFetchErrors;
        }
        const responseResult = apiEndpoint.res?.safeParse(valClientResult);
        if (responseResult && !responseResult.success) {
          return {
            status: null,
            json: {
              message:
                "Response could not be validated. This could also be a result of mismatched Val versions.",
              type: "client_side_validation_error",
              details: {
                validationError: fromError(responseResult.error).toString(),
                data: valClientResult,
              },
            },
          } satisfies ClientFetchErrors;
        }
        return {
          status: res.status,
          json,
        };
      });
      return res;
    } catch (e) {
      return {
        status: null,
        json: {
          message: "Failed to fetch data",
          type: "network_error",
          retryable: isRetryable(e),
          details: e instanceof Error ? e.message : JSON.stringify(e),
        },
      } satisfies ClientFetchErrors;
    }
  }) as ValClient;
};

function isRetryable(error: unknown) {
  if (error instanceof TypeError) {
    // TypeError is usually thrown by fetch when the network request fails.
    return true;
  }
  if (error instanceof Error && "code" in error) {
    const errorCode = (error as { code: string }).code;

    // Network-specific errors (Node.js specific)
    const retryableErrorCodes = [
      "ECONNRESET",
      "ETIMEDOUT",
      "ENOTFOUND",
      "EAI_AGAIN",
    ];
    return retryableErrorCodes.includes(errorCode);
  }
  return false;
}
