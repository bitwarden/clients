---
paths:
  - "libs/auth/src/angular/**"
  - "libs/angular/src/auth/**"
  - "apps/browser/src/auth/**"
  - "apps/desktop/src/auth/**"
  - "apps/web/src/app/auth/**"
  - "bitwarden_license/bit-web/src/app/auth/**"
  - "libs/common/src/auth/account-switcher/**"
  - "libs/common/src/auth/account-deletion/**"
---

# Auth review criteria

The Auth team decides which changes to these files need its review. Before you change them, read
the `auth-ui` rule in `.github/review/team-auth-dev.yml`.

- Prefer a change that follows a pattern already used in the same area.
- If your change fits the rule's `required` items, it needs Auth's review. Say so in the pull
  request description.
