import { needsModuleLoader, storedSource } from "./buildArtifacts";

/**
 * What `val publish` stores as the project's source, which the Studio's
 * builds and Val Build start from. With its stylesheets, those builds compile
 * the CSS from the code they build; without them, they ship the live site's,
 * which has no rule for a class a change adds (studioStyles.test.ts).
 */
const code = {
  "src/routes/__root.tsx": `import "../styles.css";\n`,
  "src/routes/index.tsx": `export const x = 1;\n`,
};

test("keeps the stylesheets a build in the tab can compile", () => {
  const sources = {
    ...code,
    "src/styles.css": `@import "tailwindcss";\n@import "./theme.css";\n`,
    "src/theme.css": `@theme { --color-brand: teal; }\n`,
  };
  expect(storedSource(sources)).toEqual(sources);
});

test("leaves every stylesheet out when one needs a module loader", () => {
  // `@plugin` is resolved and executed while compiling, which the tab
  // cannot. Half a set would compile into a stylesheet missing the rest.
  const stored = storedSource({
    ...code,
    "src/styles.css": `@import "tailwindcss";\n@import "./theme.css";\n`,
    "src/theme.css": `@plugin "@tailwindcss/typography";\n`,
  });
  expect(stored).toEqual(code);
});

test("a JS config is a module too", () => {
  expect(needsModuleLoader(`@config "../tailwind.config.js";`)).toBe(true);
});

test("a directive in a comment is not one", () => {
  expect(needsModuleLoader(`/* @plugin "x"; */\n@import "tailwindcss";`)).toBe(
    false,
  );
});
