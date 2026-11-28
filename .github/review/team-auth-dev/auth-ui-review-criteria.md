---
# Identity logic, such as login strategies, two-step login, SSO, and token handling, isn't listed
# here, so every change to it needs Auth's review.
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

Decide whether Auth must review this change to auth UI.

required:

- it alters how a user proves identity, such as login, two-step login, SSO, passkeys, or login with
  device
- it changes how tokens or sessions are issued, stored, refreshed, or cleared
- it introduces a new pattern instead of following an existing one

not_required:

- it only changes copy, translations, or styling
- it only adds or changes tests
- it fixes a bug by following a pattern already used in the same area
- it adopts a shared component or API from another team
