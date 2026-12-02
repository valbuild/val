import { useCallback } from "react";
import type { SourcePath } from "@valbuild/core";
import { useSchemas } from "../ValFieldProvider";
import {
  useCurrentRemoteFileBucket,
  useRemoteFiles,
} from "../ValRemoteProvider";
import { useValSystem } from "../../stores/react/SystemContext";
import type { StudioUploadFix } from "../../utils/uploadLocalMedia";
import {
  uploadDestinationOf,
  uploadLocalMediaFix,
  type UploadLocalMediaResult,
} from "./uploadLocalMediaFix";

export type { UploadLocalMediaResult } from "./uploadLocalMediaFix";

/**
 * {@link uploadLocalMediaFix}, bound to the Studio's stores, schemas and
 * remote settings: the Validate page's **Fix** for `*:upload-remote`.
 */
export function useUploadLocalMedia(): (
  sourcePath: SourcePath,
  fix: StudioUploadFix,
) => Promise<UploadLocalMediaResult> {
  const schemas = useSchemas();
  const val = useValSystem();
  const remoteFiles = useRemoteFiles();
  const bucket = useCurrentRemoteFileBucket();
  return useCallback(
    (sourcePath, fix) =>
      uploadLocalMediaFix(
        {
          system: val?.system ?? null,
          schemas: schemas.status === "success" ? schemas.data : null,
          destination: uploadDestinationOf(remoteFiles, bucket),
        },
        sourcePath,
        fix,
      ),
    [val, schemas, remoteFiles, bucket],
  );
}
