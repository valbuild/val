---
"@valbuild/core": patch
---

Fix: a `.validate(...)` declared before `.nullable()` is no longer called with `null`. Its argument is typed as non-null, so a validator that was correct according to TypeScript failed with "Error in custom validate function: Cannot read properties of null" when the field was empty:

```ts
s.string()
  .validate((url) => (url.startsWith("https://") ? false : "Must be https"))
  .nullable(); // null is now fine
```

The order decides who is asked about `null`: a validator declared before `.nullable()` is skipped when the value is `null`, and one declared after it is called with `null`, as before.

**If you have a validator before `.nullable()` that rejects `null` on purpose, move it after `.nullable()`.** It no longer runs for `null` where it is:

```ts
s.string()
  .nullable()
  .validate((val) => (val === null ? "Please fill this in" : false));
```
