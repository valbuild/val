/**
 * What to say a call is about, from the arguments the content service has
 * seen so far (`ai_tool_call_progress`): the path of a file, or the files of
 * a `write_files`. Undefined when nothing short says it.
 */
export function toolCallDetail(progress: {
  arguments?: Record<string, string>;
  keys?: Record<string, string[]>;
}): string | undefined {
  const path = progress.arguments?.["path"];
  if (path) return path;
  const files = progress.keys?.["files"] ?? [];
  if (files.length === 0) return undefined;
  return files.length === 1
    ? files[0]
    : `${files[0]} and ${files.length - 1} more`;
}

/**
 * The same, from a call's arguments once it is made: what its row says it is
 * about, live (`ai_tool_call`) and when the chat is opened again (the
 * transcript), so the two say the same.
 */
export function toolCallDetailOfArguments(args: unknown): string | undefined {
  if (typeof args !== "object" || args === null) return undefined;
  const path: unknown = Reflect.get(args, "path");
  if (typeof path === "string" && path !== "") return path;
  const files: unknown = Reflect.get(args, "files");
  if (!Array.isArray(files)) return undefined;
  const paths = files.flatMap((file): string[] => {
    const filePath: unknown =
      typeof file === "object" && file !== null
        ? Reflect.get(file, "path")
        : undefined;
    return typeof filePath === "string" ? [filePath] : [];
  });
  return toolCallDetail({ keys: { files: paths } });
}
