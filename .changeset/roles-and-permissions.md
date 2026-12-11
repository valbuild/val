---
"@valbuild/core": minor
"@valbuild/shared": minor
"@valbuild/ui": minor
---

Roles and permissions: decide in the settings module who may do what in the Studio.

```ts
export default c.define("/settings.val.ts", s.settings(), {
  access: {
    roles: {
      editor: ["val:main:write"],
      admin: ["val:settings:read", "val:settings:write"],
    },
    members: {
      "ola@company.com": {
        roles: ["editor"],
        locales: { "en-US": "read", "nb-NO": "write" },
      },
    },
    default: ["editor"],
  },
});
```

- `roles` are sets of permissions. Val's own are `val:main:write`,
  `val:proposal:write`, `val:proposal:merge`, `val:publish`,
  `val:assistant:use`, `val:assistant:code-mode`, `val:settings:read` and
  `val:settings:write`. A project can add its own.
- `members` are keyed by profile id or email, and can be limited to reading or
  writing some languages.
- `default` is given to everyone, on top of their own roles.
- `.hidden({ unless: "permission" })` and `.readonly({ unless: "permission" })`
  work on every schema, so a field can be shown or editable only to some
  people.

In the Studio, what someone may not change is read-only, with a lock that says
why and who can change it. Settings has an **Access** tab for managing roles
and members. In a project on Val Build, anyone who lacks something can
**Request access** from the people who can give it to them. The request is
emailed, and the people asked see it in their Studio, where they can open
Access on that person or decline. The person who asked is told when it is
granted or declined.

Access is checked in the Studio only. It decides what the Studio offers, not
what the server accepts.
