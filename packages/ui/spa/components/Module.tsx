import { CommentPin, commentTargetAttributes } from "./comments/CommentPin";
import { HiddenFieldErrors } from "./access/HiddenFieldErrors";
import { useLockAlong } from "../hooks/useLockAlong";
import type { CommentTarget } from "./comments/assistantComments";
import {
  Internal,
  isPageRouter,
  ModuleFilePath,
  SourcePath,
} from "@valbuild/core";
import { ShowInComponentsButton } from "./componentsView/openInComponents";
import { useGetNavPath, useSchemaAtPath } from "./ValFieldProvider";
import { useValidationErrors } from "./ValErrorProvider";
import { useValPortal } from "./ValPortalProvider";
import { FieldSchemaError } from "./FieldSchemaError";
import { FieldLoading } from "./FieldLoading";
import { FieldNotFound } from "./FieldNotFound";
import { AnyField } from "./AnyField";
import { useLocaleAccessAt } from "./access/useLocaleAccessAt";
import { LocaleAccessNote } from "./access/LocaleAccessNote";
import { PageAccessNote } from "./access/PageAccessNote";
import { Fragment, useMemo } from "react";
import { FieldPatchAuthors } from "./FieldPatchAuthors";
import {
  ArrayAndRecordTools,
  splitIntoInitAndLastParts,
} from "./ArrayAndRecordTools";
import { isParentRecord, useParent } from "../hooks/useParent";
import { FieldValidationError } from "./FieldValidationError";
import { cn } from "./designSystem/cn";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
} from "./designSystem/breadcrumb";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "./designSystem/hover-card";
import { Globe } from "lucide-react";
import { Search } from "./Search";
import {
  usePendingPatches,
  useProfilesByAuthorId,
  PendingPatch,
} from "./ValProvider";
import { ModuleGallery } from "./fields/ModuleGallery";
import {
  BackLink,
  parentDestination,
  scopePartsBelowPageRouter,
} from "./ModuleScope";
import { useHeadingTools } from "./shell/headingTools";
import { PathHeading } from "./PathHeading";
import { useEditorDensity } from "./EditorDensity";
import { useDescription } from "./useDescription";
import { ContentViewsSummary } from "../analytics/ContentViewsSummary";

export function Module({
  path,
  showModuleGalleryChild,
}: {
  path: SourcePath;
  showModuleGalleryChild: SourcePath | null;
}) {
  const schemaAtPath = useSchemaAtPath(path);
  // Read-only, or not shown, outside the languages this person works in.
  const localeAccess = useLocaleAccessAt(path);
  // A record's entry or a list's item opened on its own page: what the
  // container above says counts here too (`lockAlong`).
  const lockAbove = useLockAlong(path);
  const { path: maybeParentPath, schema: parentSchema } = useParent(path);
  const validationErrors = useValidationErrors(path);
  const pendingPatchesRes = usePendingPatches(path);
  const hasPendingPatches = pendingPatchesRes
    ? pendingPatchesRes.length > 0
    : false;
  const profilesByAuthorIds = useProfilesByAuthorId();
  // Whatever the shell puts beside the heading: the phone's locale filter.
  const headingTools = useHeadingTools();
  const patchesByAuthorIds = useMemo((): Record<string, PendingPatch[]> => {
    const byAuthors: Record<string, PendingPatch[]> = {};
    for (const patch of pendingPatchesRes || []) {
      const author = patch.authorId ?? "unknown";
      if (!byAuthors[author]) {
        byAuthors[author] = [];
      }
      byAuthors[author].push(patch);
    }
    return byAuthors;
  }, [pendingPatchesRes]);
  const portalContainer = useValPortal();
  const getNavPath = useGetNavPath();
  const description = useDescription(path);
  /** How much room the heading may spend. See {@link EditorDensity}. */
  const density = useEditorDensity();
  const isCompact = density === "compact";
  /*
   * The MODULE's schema, not this path's — needed to answer "is this a page".
   */
  const [ownModuleFilePath] = Internal.splitModuleFilePathAndModulePath(path);
  const moduleSchemaAtPath = useSchemaAtPath(
    ownModuleFilePath as unknown as SourcePath,
  );
  const parent = useParent(path);
  const isParentGallery = useMemo(() => {
    if (
      parent.path !== path &&
      parent.schema?.type === "record" &&
      parent.schema.mediaType
    ) {
      return true;
    }
    return false;
  }, [path, parent]);

  if (isParentGallery) {
    return (
      <Module key={path} path={parent.path} showModuleGalleryChild={path} />
    );
  }
  if (schemaAtPath.status === "error") {
    return (
      <FieldSchemaError path={path} error={schemaAtPath.error} type="module" />
    );
  }
  if (schemaAtPath.status === "loading") {
    return <FieldLoading path={path} type="module" />;
  }
  if ((path?.length || 0) === 0) {
    return <Home />;
  }
  if (schemaAtPath.status === "not-found") {
    return <FieldNotFound path={path} type="module" />;
  }

  const schema = schemaAtPath.data;
  const parts = splitIntoInitAndLastParts(path);
  const last = parts[parts.length - 1];

  /* See `scopePartsBelowPageRouter`. */
  const [, ownModulePath] = Internal.splitModuleFilePathAndModulePath(path);
  const moduleSchema =
    "data" in moduleSchemaAtPath ? moduleSchemaAtPath.data : undefined;
  const isInsidePageRouter =
    ownModulePath !== "" &&
    moduleSchema?.type === "record" &&
    typeof moduleSchema.router === "string" &&
    isPageRouter(moduleSchema.router);
  const init = scopePartsBelowPageRouter(
    parts.slice(0, -1),
    ownModuleFilePath,
    isInsidePageRouter,
  );
  /* See `BackLink`: the line under the heading is the way back, by name. */
  const backTo = parentDestination(init, path, getNavPath);
  const isKey = isParentRecord(path, maybeParentPath, parentSchema);
  const keyErrors = validationErrors.filter((error) => !!error.keyError);
  const nonKeyErrors = validationErrors.filter((error) => !error.keyError);

  // Check if the parent is a router record - only then should we display as URL path
  // Note: We check maybeParentPath !== path to ensure we're not at the root of the module
  const isParentRouter =
    maybeParentPath !== path &&
    parentSchema?.type === "record" &&
    Boolean(parentSchema?.router);

  // Check if the current schema is a router record
  const isCurrentRouter = schema.type === "record" && Boolean(schema.router);
  const isMediaGallery = schema.type === "record" && Boolean(schema.mediaType);
  /*
   * The parent record's `key.description` is NOT shown here, and that is the
   * rule rather than an omission.
   *
   * A description is INPUT HELP: it belongs where the thing it describes is
   * being ENTERED. Nothing about this key can be typed from the heading — it
   * is the name of what you already opened — so a sentence like "The URL of
   * this blog post. Lower case, no spaces." read as a caption of the title
   * instead of as guidance, and once the title is a `.preview(...)` name
   * rather than the key it is a caption of the wrong thing entirely.
   *
   * It is not lost: every form that ASKS for a key shows it — the rename form
   * in `ChangeRecordPopover`, reachable from the tools on this very row, plus
   * `AddRecordPopover`, `DuplicateRecordPopover`, `NewPageForm` and
   * `KeySelector`. See the rule at the top of `core/src/preview.ts`.
   */

  /** A comment on the heading is on what is open: see `assistant-comments.md`. */
  const headingTarget: CommentTarget = {
    kind: "heading",
    path,
    title: description.title,
  };

  /*
   * Inside an external record that is `.readonly()`: its entries are the app's to
   * write, and the server refuses an edit to one.
   */
  const inReadonlyRecord =
    moduleSchema?.type === "record" &&
    moduleSchema.external !== undefined &&
    moduleSchema.readonly === true;
  const cannotWrite = localeAccess.level !== "write" || inReadonlyRecord;

  /** The record tools, beside the title. */
  const tools = !isMediaGallery && (
    <div className="shrink-0 flex gap-2 items-center">
      <CommentPin target={headingTarget} />
      {headingTools}
      <ShowInComponentsButton path={path} schema={schema} />
      {hasPendingPatches && (
        <FieldPatchAuthors
          patchesByAuthorIds={patchesByAuthorIds}
          profilesByAuthorIds={profilesByAuthorIds}
          sourcePath={path}
        />
      )}
      <ArrayAndRecordTools
        path={path}
        variant={"module"}
        // Read-only by its schema, a permission or its language: the page
        // shows it, and its heading offers no way to change it either.
        readonly={schema.readonly === true || cannotWrite}
      />
    </div>
  );

  /*
   * What this module is called comes from `describePath` — the same answer the
   * nav, search and every reference give it, and the reason a developer's
   * `.preview(...)` can now change it. Only two renderings are richer than the
   * string it returns, and only those are overridden:
   *
   * - A PAGE nobody named: the title has already fallen back to the route, and
   *   a route reads better segmented, with the full URL on hover. Once a
   *   preview names the page the breadcrumb would be naming something else, so
   *   it goes and the route moves to the scope line (see `PageUrlStyle`).
   * - The PAGE LIST: "Pages" is a place, not a value, and the globe is how the
   *   nav marks it. The label still comes from the description, so a router
   *   record with a `.preview(...)` names itself.
   *
   * `#3`, a record key and a module's file name are all plain text, and all
   * three are `describePath` fallbacks now.
   */
  const titleNode =
    isParentRouter && description.origin.title === "fallback" ? (
      <UrlPathBreadcrumb path={last.text} portalContainer={portalContainer} />
    ) : isCurrentRouter ? (
      <span className="inline-flex min-w-0 items-center gap-2">
        <Globe size={20} className="text-fg-tertiary shrink-0" />
        <span className="truncate">{description.title}</span>
      </span>
    ) : undefined;

  const isMediaCollection =
    schema.type === "record" && schema.mediaType !== undefined;
  return (
    /*
     * The gap above and below the heading follows the heading's own size.
     *
     * Beside the canvas the editor is one of three panes that start on the same
     * line, and the other two are using their space by then — the preview's
     * address bar is a control, the On page header is a count and a filter. 16px
     * of padding over a 52px title block over a 24px gap is 124px spent before
     * the first field, to say one short name. See {@link EditorDensity}.
     */
    <div
      className={cn(
        "flex flex-col",
        // A gallery fills the height that is left and scrolls inside itself
        // (`MediaGallery`'s `fillContainer`), so the room left under the last
        // field for the page to scroll into would only make the page scroll.
        isMediaCollection ? "pb-0" : "pb-40",
        isCompact ? "gap-4 pt-0" : "gap-6 pt-4",
      )}
    >
      <div className="flex flex-col gap-2 text-left overflow-hidden">
        <div
          {...commentTargetAttributes(headingTarget)}
          className={cn({
            "border rounded-lg border-bg-warning-secondary p-4":
              keyErrors.length > 0,
          })}
        >
          {/*
           * Title first, scope beneath.
           *
           * The name of the thing being edited leads, at a size that can lead;
           * the path is provenance and sits under it as links. The other way
           * round — a line of grey crumbs above a smaller title — spent the top
           * of the column on the part that does not change.
           *
           * `PathHeading` owns the layout so that every heading is the same
           * height whatever a developer wrote: see the note on `TITLE_BLOCK`.
           */}
          <PathHeading
            description={description}
            title={titleNode}
            density={density}
            tools={tools}
            scope={backTo !== null ? <ParentLink to={backTo} /> : undefined}
            below={
              <>
                <ContentViewsSummary path={path} />
                {keyErrors.length > 0 && (
                  <FieldValidationError validationErrors={keyErrors} />
                )}
                {/*
                 * The field's own `.describe()` — INPUT HELP for the editor
                 * filling in what is rendered below, not a caption of the
                 * title. See the rule at the top of `core/src/preview.ts`.
                 */}
                {schema.description && (
                  <div className="text-sm text-fg-tertiary">
                    {schema.description}
                  </div>
                )}
              </>
            }
          />
        </div>
      </div>
      <div>
        {isKey && nonKeyErrors.length > 0 && (
          <FieldValidationError validationErrors={validationErrors} />
        )}
        <div
          className={cn({
            "border rounded-lg border-bg-warning-secondary p-4 mt-4":
              nonKeyErrors.length > 0,
          })}
        >
          {showModuleGalleryChild ? (
            <ModuleGallery
              key={path}
              path={path}
              showChildPath={showModuleGalleryChild}
              // A readonly gallery module offered upload, delete and alt text
              // regardless, and every one of them wrote a patch.
              readonly={schema.readonly}
            />
          ) : (
            // `ignoreHidden`: this IS the thing being looked at, so a hidden
            // schema here would blank the page rather than hide a row. A
            // module hidden from the nav is still reached — from an `s.view()`
            // row, from search, from a validation error — and renders in full
            // once reached.
            <>
              <PageAccessNote schema={schema} />
              <HiddenFieldErrors path={path} />
              <LocaleAccessNote {...localeAccess} />
              {localeAccess.level !== null && (
                <AnyField
                  key={path}
                  path={path}
                  schema={schema}
                  ignoreHidden
                  readonly={cannotWrite || lockAbove.readonly}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** {@link BackLink}, named the way every reference to `to` is named. */
function ParentLink({ to }: { to: SourcePath | ModuleFilePath }) {
  // A module file path is a source path with no module path; `getNavPath`
  // answers with one whenever the parent is a module root.
  const description = useDescription(to as unknown as SourcePath);
  return <BackLink to={to} name={description.title} />;
}

function Home() {
  return (
    <div className="flex flex-col min-h-[calc(100vh-100px)] items-center grow">
      <div className="flex flex-col pt-20 gap-2 w-full max-w-md text-center">
        <div className="w-full">
          <Search />
        </div>
        <p className="text-sm text-fg-tertiary">
          Search or use the menu on the left to find and edit your content.
        </p>
      </div>
    </div>
  );
}

// Max visible URL segments before showing ellipsis
const MAX_URL_SEGMENTS = 4;

function UrlPathBreadcrumb({
  path,
  portalContainer,
}: {
  path: string;
  portalContainer: HTMLElement | null;
}) {
  const { segments, isFullUrl, protocol, host } = useMemo(() => {
    // Parse the URL path
    const isFullUrl = path.startsWith("http://") || path.startsWith("https://");
    let pathPart = path;
    let protocol = "";
    let host = "";

    if (isFullUrl) {
      try {
        const url = new URL(path);
        protocol = url.protocol;
        host = url.host;
        pathPart = url.pathname;
      } catch {
        // If URL parsing fails, just use the original path
      }
    }

    // Split path into segments, filtering out empty strings
    const segments = pathPart.split("/").filter(Boolean);

    return { segments, isFullUrl, protocol, host };
  }, [path]);

  // Handle external URLs with no path segments (e.g., "https://www.google.com")
  if (segments.length === 0 && isFullUrl) {
    return (
      <HoverCard openDelay={200}>
        <HoverCardTrigger asChild>
          <div className="cursor-default">
            <Breadcrumb>
              <BreadcrumbList className="flex-nowrap font-normal">
                <BreadcrumbItem className="shrink-0">
                  <span className="text-fg-tertiary">{protocol}//</span>
                  <span>{host}</span>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </HoverCardTrigger>
        <HoverCardContent
          className="w-auto max-w-[400px] break-all"
          container={portalContainer}
          side="bottom"
          align="start"
        >
          <p className="font-mono text-sm">{path}</p>
        </HoverCardContent>
      </HoverCard>
    );
  }

  if (segments.length === 0) {
    return <span className="text-fg-secondary">/</span>;
  }

  const shouldCollapse = segments.length > MAX_URL_SEGMENTS;
  const visibleStart = shouldCollapse ? segments.slice(0, 1) : segments;
  const visibleEnd = shouldCollapse ? segments.slice(-2) : [];

  const breadcrumbContent = (
    <Breadcrumb>
      <BreadcrumbList className="flex-nowrap font-normal">
        {/* Show protocol and host for full URLs */}
        {isFullUrl && (
          <>
            <BreadcrumbItem className="shrink-0">
              <span className="text-fg-tertiary">{protocol}//</span>
              <span>{host}</span>
            </BreadcrumbItem>
          </>
        )}

        {/* Leading slash */}
        <BreadcrumbItem className="shrink-0">
          <span className="text-fg-tertiary">/</span>
        </BreadcrumbItem>

        {visibleStart.map((segment, i) => (
          <Fragment key={`start-${i}`}>
            <BreadcrumbItem
              className={cn("shrink-0", {
                "max-w-[120px]": i < visibleStart.length - 1,
              })}
            >
              <BreadcrumbPage className="truncate block">
                {segment}
              </BreadcrumbPage>
            </BreadcrumbItem>
            {(i < visibleStart.length - 1 ||
              shouldCollapse ||
              (!shouldCollapse && i < segments.length - 1)) && (
              <BreadcrumbSeparator className="shrink-0">
                <span className="text-fg-tertiary">/</span>
              </BreadcrumbSeparator>
            )}
          </Fragment>
        ))}

        {shouldCollapse && (
          <>
            <BreadcrumbItem>
              <BreadcrumbEllipsis className="h-4 w-4" />
            </BreadcrumbItem>
            <BreadcrumbSeparator className="shrink-0">
              <span className="text-fg-tertiary">/</span>
            </BreadcrumbSeparator>
          </>
        )}

        {visibleEnd.map((segment, i) => (
          <Fragment key={`end-${i}`}>
            <BreadcrumbItem className="shrink-0 max-w-[120px]">
              <BreadcrumbPage className="truncate block">
                {segment}
              </BreadcrumbPage>
            </BreadcrumbItem>
            {i < visibleEnd.length - 1 && (
              <BreadcrumbSeparator className="shrink-0">
                <span className="text-fg-tertiary">/</span>
              </BreadcrumbSeparator>
            )}
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );

  return (
    <HoverCard openDelay={200}>
      <HoverCardTrigger asChild>
        <div className="cursor-default">{breadcrumbContent}</div>
      </HoverCardTrigger>
      <HoverCardContent
        className="w-auto max-w-[400px] break-all"
        container={portalContainer}
        side="bottom"
        align="start"
      >
        <p className="font-mono text-sm">{path}</p>
      </HoverCardContent>
    </HoverCard>
  );
}
