import type { EditorTheme, ValEditorVariable } from "@valbuild/core";
import { FONTS_URL } from "../Fonts";

/**
 * Which of the Studio's own tokens (`index.css`) each variable an editor
 * component is given is. The left side is what apps write in their CSS, so it
 * stays; the right side follows the Studio.
 */
const TOKENS: Record<Exclude<ValEditorVariable, "--val-font">, string> = {
  "--val-background": "--bg-primary",
  "--val-background-raised": "--bg-tertiary",
  "--val-foreground": "--fg-primary",
  "--val-foreground-muted": "--fg-secondary-alt",
  "--val-border": "--border-primary",
  "--val-accent": "--bg-brand-primary",
  "--val-accent-foreground": "--fg-brand-primary",
  "--val-focus": "--border-focus",
  "--val-error-background": "--bg-error-primary",
  "--val-error-foreground": "--fg-error-primary",
  "--val-radius": "--radius",
};

/**
 * The Studio's look where `element` is. Computed there rather than looked up:
 * the mode and the project's own accent and radius are set on elements above.
 */
export function editorThemeAt(element: Element): EditorTheme {
  const style = getComputedStyle(element);
  const read = (variable: keyof typeof TOKENS) =>
    style.getPropertyValue(TOKENS[variable]).trim();
  return {
    variables: {
      "--val-background": read("--val-background"),
      "--val-background-raised": read("--val-background-raised"),
      "--val-foreground": read("--val-foreground"),
      "--val-foreground-muted": read("--val-foreground-muted"),
      "--val-border": read("--val-border"),
      "--val-accent": read("--val-accent"),
      "--val-accent-foreground": read("--val-accent-foreground"),
      "--val-focus": read("--val-focus"),
      "--val-error-background": read("--val-error-background"),
      "--val-error-foreground": read("--val-error-foreground"),
      "--val-radius": read("--val-radius"),
      "--val-font": style.fontFamily,
    },
    fontsUrl: FONTS_URL,
  };
}
