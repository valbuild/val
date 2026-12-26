import { Internal, Json, SerializedSchema, SourcePath } from "@valbuild/core";
import { ShowInComponentsButton } from "./componentsView/openInComponents";
import { Label } from "./Label";
import { AccessLock, lockedBy } from "./access/AccessLock";
import { fromCamelToTitleCase } from "../utils/prettifyText";
import { isNullToggleRefused } from "../utils/isNullToggleRefused";
import classNames from "classnames";
import { ChevronDown, ChevronsDown, Plus, Sparkles } from "lucide-react";
import { Checkbox } from "./designSystem/checkbox";
import { JSONValue } from "@valbuild/core/patch";
import { ArrayAndRecordTools } from "./ArrayAndRecordTools";

import { EmbeddedBooleanField } from "./fields/BooleanField";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
} from "./designSystem/accordion";
import { FieldValidationError } from "./FieldValidationError";
import { FieldErrorsOwned } from "./FieldErrorsOwner";
import { ListedField } from "./ListedField";
import { CommentPin, commentTargetAttributes } from "./comments/CommentPin";
import type { CommentTarget } from "./comments/assistantComments";
import { FieldPatchAuthorsSection } from "./FieldPatchAuthorsSection";
import { ShallowSource, useGetNavPath } from "./ValFieldProvider";
import { useAIChatActions, useInsertFieldRef } from "./AIChatActionsContext";
import { useFieldState } from "./useFieldState";
import { useNavigation } from "./ValRouter";
import { useEmptyOf } from "../hooks/useEmptyOf";
import { RestoreChrome } from "../history/RestoreChrome";
import { ContentViewsBadge } from "../analytics/ContentViewsBadge";

export function Field({
  label,
  description,
  children,
  path,
  transparent,
  type,
  readonly,
  compact,
  foldLevel = "1",
  source: sourceProp,
  schema: schemaProp,
  initialExpanded,
  errorDisplay = "default",
}: {
  label?: string | React.ReactNode;
  description?: string;
  children: React.ReactNode;
  path: SourcePath;
  transparent?: boolean;
  type: SerializedSchema["type"];
  readonly?: boolean;
  compact?: boolean;
  foldLevel?: "2" | "1";
  source?: Json | null;
  schema?: SerializedSchema;
  initialExpanded?: boolean;
  errorDisplay?: "default" | "compact" | "none";
}) {
  if ((sourceProp !== undefined) !== (schemaProp !== undefined)) {
    throw new Error(
      "Field: source and schema must both be provided or both omitted",
    );
  }
  const overrides =
    sourceProp !== undefined && schemaProp !== undefined
      ? { source: sourceProp, schema: schemaProp }
      : undefined;
  const hasOverrides = overrides !== undefined;
  const {
    loadingStatus,
    validationErrors,
    patchPath,
    addPatch,
    isExpanded,
    setIsExpanded,
    showEmptyFileOrImage,
    setShowEmptyFileOrImage,
    source,
    schema,
    isBoolean,
    isNullable,
  } = useFieldState(path, type, overrides, initialExpanded);
  // The field's own read-only too, not only its container's: the header's
  // controls (a boolean's checkbox, a nullable's toggle) are drawn here, not
  // by `AnyField`, and a caller that passed only its own flag left them live.
  const effectiveReadonly =
    readonly === true || hasOverrides || schema?.readonly === true;
  const { navigate } = useNavigation();
  const emptyOf = useEmptyOf();
  const getNavPath = useGetNavPath();
  /**
   * Not merely enabled — see `canMentionField`. The mention opens the assistant
   * and drops this field into its composer, so it is only worth offering where
   * both of those can actually happen.
   */
  const { canMentionField } = useAIChatActions();
  const insertFieldRef = useInsertFieldRef();
  const handleLabelNavigate = () => {
    const navPath = getNavPath(path);
    const target = navPath ?? path;
    navigate(target, {
      scrollToPath: target !== path ? path : undefined,
    });
  };
  const labelClickable = errorDisplay === "compact";
  // The schema when this field draws the create/clear toggle, else undefined:
  // one value that both says so and narrows, rather than a flag beside it.
  const nullToggleSchema =
    !hasOverrides && !isBoolean && (isNullable || source === null)
      ? schema
      : undefined;
  const hasLeadingCheckbox = isBoolean || nullToggleSchema !== undefined;
  /*
   * Restore mode, if one is running around this subtree.
   *
   * Here rather than in each field component: `Field` is the one wrapper every
   * object child renders through, so adding the chrome once reaches every field
   * on both panes — and no field component has to learn that history exists,
   * which is the same rule the history pane's second store system follows.
   *
   * `RestoreChrome` reads the mode itself and mounts its hooks only when one is
   * running, so with history closed this line costs a context read and nothing
   * else. It must stay that way: this component is mounted once per field, so a
   * hook added here is a subscription added project-wide.
   */
  /*
   * What a comment on this field is on (`docs/plans/assistant-comments.md`):
   * its path and its label, and nothing that moves when it is written to --
   * the excerpt of its value is read once, when the comment is made.
   */
  const commentTarget: CommentTarget = {
    kind: "field",
    path,
    label:
      typeof label === "string"
        ? fromCamelToTitleCase(label)
        : lastSegmentOf(path),
    excerpt: null,
  };
  return (
    <ListedField>
      <RestoreChrome path={path} schema={schema}>
        <div
          data-val-studio-path={path}
          {...commentTargetAttributes(commentTarget)}
          className={classNames("border", {
            "px-4 pt-6 pb-4 rounded-lg": !compact,
            "px-3 pt-2 pb-2 rounded-md": compact,
            "bg-bg-tertiary": !transparent && !compact,
            "border-bg-warning-secondary":
              !hasOverrides &&
              errorDisplay === "default" &&
              validationErrors.length > 0,
          })}
        >
          <div
            className={classNames(
              "flex flex-wrap sm:flex-nowrap justify-between items-center gap-x-2",
              {
                "pb-2": !compact,
                "pb-1.5": compact,
              },
            )}
          >
            <div
              className={classNames("flex flex-1 min-w-0 items-center", {
                "gap-4": !compact,
                "gap-3": compact,
                "pt-2": compact && isBoolean,
              })}
            >
              {nullToggleSchema && (
                <Checkbox
                  disabled={
                    effectiveReadonly ||
                    loadingStatus === "loading" ||
                    isNullToggleRefused(schema, source, emptyOf)
                  }
                  checked={source !== null || showEmptyFileOrImage}
                  onCheckedChange={() => {
                    if (effectiveReadonly) return;
                    /*
                     * Which way this click goes is decided by what the box
                     * SHOWS, not by the source alone.
                     *
                     * A media field has a third state: source `null` with the
                     * field shown, which is what "on" means before anything has
                     * been uploaded. Branching on `source === null` conflated
                     * that with "off", so a media field turned on and then off
                     * again re-ran the turn-on branch: the box stayed ticked,
                     * the empty field stayed open, and a nullable image could
                     * not be cleared at all once it had been added.
                     */
                    const isMedia =
                      nullToggleSchema.type === "image" ||
                      nullToggleSchema.type === "file" ||
                      nullToggleSchema.type === "video";
                    const isChecked = source !== null || showEmptyFileOrImage;
                    if (!isChecked) {
                      if (isMedia) {
                        // There is no empty media value to write — a media
                        // source without a file is not valid — so turning it on
                        // opens the field, and the upload writes the patch.
                        setShowEmptyFileOrImage(true);
                      } else {
                        addPatch(
                          [
                            {
                              op: "replace",
                              path: patchPath,
                              value: emptyOf({
                                ...nullToggleSchema,
                                opt: false,
                              }) as JSONValue,
                            },
                          ],
                          nullToggleSchema.type,
                        );
                      }
                      return;
                    }
                    if (isMedia) {
                      setShowEmptyFileOrImage(false);
                    }
                    if (source !== null) {
                      addPatch(
                        [
                          {
                            op: "replace",
                            path: patchPath,
                            value: null,
                          },
                        ],
                        nullToggleSchema.type,
                      );
                    }
                  }}
                />
              )}
              {isBoolean && (
                <EmbeddedBooleanField
                  path={path}
                  isNullable={isNullable}
                  loadingStatus={effectiveReadonly ? "loading" : loadingStatus}
                  source={
                    source as
                      | ShallowSource[keyof ShallowSource]
                      | undefined
                      | null
                  }
                />
              )}
              <div className="flex flex-col gap-1 min-w-0">
                {typeof label === "string" &&
                  (labelClickable ? (
                    <button
                      onClick={handleLabelNavigate}
                      className="font-mono text-sm px-2 py-0.5 rounded bg-bg-secondary text-fg-primary truncate cursor-pointer hover:bg-bg-tertiary transition-colors min-w-0 block"
                    >
                      {fromCamelToTitleCase(label)}
                    </button>
                  ) : (
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Label>{label}</Label>
                      {schema !== undefined && (
                        <AccessLock schema={schema} path={path} />
                      )}
                      {/*
                       * Said, not only dimmed: a read-only input is drawn at
                       * 70% (`ReadonlyGuard`), which on a dark theme reads as
                       * an ordinary field. A field locked by a permission has
                       * the lock instead, which says why as well.
                       */}
                      {readonly &&
                        !compact &&
                        (schema === undefined || lockedBy(schema) === null) && (
                          <span className="text-xs text-fg-tertiary">
                            Read-only
                          </span>
                        )}
                    </span>
                  ))}
                {label && typeof label !== "string" && label}
                {description && (
                  <div className="text-sm text-fg-tertiary">{description}</div>
                )}
              </div>
            </div>
            {/*
             * Who changed this field, and when. Beside the tools on a wide
             * screen; on a phone it moves to a line of its own under the label,
             * because as a column it took a third of the row and wrapped the
             * label (most visibly a boolean's, which shares the row with its
             * checkbox). One mount either way, moved by `order` alone: it holds
             * a store subscription, and this component is mounted per field.
             */}
            {!hasOverrides && !compact && (
              <div
                className={classNames(
                  "order-last basis-full empty:hidden sm:order-none sm:basis-auto sm:ml-0 sm:pl-0",
                  {
                    // Lines the history icon up with the label text: past
                    // the checkbox and its gap, less the button's own padding.
                    "pl-6": hasLeadingCheckbox,
                    "-ml-2": !hasLeadingCheckbox,
                  },
                )}
              >
                <FieldPatchAuthorsSection path={path} />
              </div>
            )}
            <div
              className={classNames("flex items-center", {
                "gap-2 min-h-8": !compact,
                "gap-1.5": compact,
              })}
            >
              <CommentPin target={commentTarget} size={compact ? "sm" : "md"} />
              {!hasOverrides && !compact && <ContentViewsBadge path={path} />}
              {!hasOverrides && schema !== undefined && (
                <ShowInComponentsButton
                  path={path}
                  schema={schema}
                  compact={compact}
                />
              )}
              {!hasOverrides && canMentionField && (
                <button
                  type="button"
                  onClick={() => insertFieldRef(path)}
                  title="Mention this field in AI chat"
                  aria-label="Mention this field in AI chat"
                  className={classNames(
                    "flex items-center justify-center rounded text-fg-secondary hover:text-fg-primary hover:bg-bg-secondary",
                    {
                      "size-6": !compact,
                      "size-5": compact,
                      invisible: effectiveReadonly,
                    },
                  )}
                >
                  <Sparkles size={compact ? 9 : 10} />
                  <Plus size={compact ? 7 : 8} className="-ml-0.5" />
                </button>
              )}
              {!hasOverrides && source !== null && (
                <div className={classNames({ invisible: effectiveReadonly })}>
                  <ArrayAndRecordTools path={path} variant={"field"} />
                </div>
              )}
              {source !== null && !isBoolean && (
                <button
                  onClick={() => setIsExpanded((prev) => !prev)}
                  className={classNames(
                    "transform transition-transform flex items-center justify-center",
                    {
                      "size-6 m-[1px]": !compact,
                      "size-5": compact,
                      "rotate-180": isExpanded,
                    },
                  )}
                >
                  {foldLevel === "1" && (
                    <ChevronDown size={compact ? 14 : 16} />
                  )}
                  {foldLevel === "2" && (
                    <ChevronsDown size={compact ? 14 : 16} />
                  )}
                </button>
              )}
            </div>
          </div>
          {!isBoolean && (
            <Accordion
              type="single"
              collapsible
              value={
                isExpanded && (source !== null || showEmptyFileOrImage)
                  ? "open"
                  : "closed"
              }
            >
              <AccordionItem value={"open"} className="w-full border-b-0">
                <AccordionContent>
                  <FieldErrorsOwned>{children}</FieldErrorsOwned>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
          {!hasOverrides &&
            errorDisplay === "default" &&
            validationErrors.length > 0 && (
              <div className={compact ? "pb-0" : "pb-2"}>
                <FieldValidationError validationErrors={validationErrors} />
              </div>
            )}
        </div>
      </RestoreChrome>
    </ListedField>
  );
}

/** A field's own name, from its path, for a field with no label. */
function lastSegmentOf(path: SourcePath): string {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  if (modulePath === "") return moduleFilePath;
  return Internal.splitModulePath(modulePath).pop() ?? modulePath;
}
