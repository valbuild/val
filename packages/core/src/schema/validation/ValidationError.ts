import { SourcePath } from "../../val";
import { ValidationFix } from "./ValidationFix";

export type ValidationError = {
  message: string;
  value?: unknown;
  typeError?: boolean;
  schemaError?: boolean;
  fixes?: ValidationFix[];
  keyError?: boolean;
  /**
   * The check could not be made, and making it again can help (a store that
   * did not answer): the Studio offers Try again beside the message.
   */
  retryable?: boolean;
};

/**
 * Equals `false` if no validation errors were found.
 * Errors are indexed by the full source path.
 *
 * Global errors have the path `"/"`.
 */
export type ValidationErrors = false | Record<SourcePath, ValidationError[]>;
