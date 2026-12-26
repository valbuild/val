import "server-only";
import { initValRsc } from "@valbuild/next/rsc";
import { config } from "../val.config";
import valModules from "../val.modules";
import { external } from "./external";
import { cookies, draftMode, headers } from "next/headers";

const {
  fetchValStega: fetchVal,
  fetchValKeyStega: fetchValKey,
  fetchValRouteStega: fetchValRoute,
  fetchValRouteUrl,
  fetchValDraft,
} = initValRsc({ ...config, external }, valModules, {
  draftMode,
  headers,
  cookies,
});

export {
  fetchVal,
  fetchValKey,
  fetchValRoute,
  fetchValRouteUrl,
  fetchValDraft,
};
