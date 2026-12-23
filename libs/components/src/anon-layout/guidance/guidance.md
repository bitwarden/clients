## Usage

Use the anon layout for unauthenticated pages, where we don't know who the user is. Exceptions: the
Unlock and View Send pages also use it.

Design marks this layout (called "Auth layouts" in Figma) as to be deprecated. No replacement exists
in code yet, so keep using it for these pages.

Authenticated pages use the client's app layout instead: `WebLayoutComponent` in web and
`DesktopLayoutComponent` in desktop, both built on `bit-layout`, and the popup page components in
the browser extension.

### Set it up in the router

Don't put `<auth-anon-layout>` in a component's template. Add `AnonLayoutWrapperComponent` to your
client's routing module and render your page as a child route. The wrapper embeds the layout and its
router outlets.

```html
<!-- Don't -->
<auth-anon-layout>
  <div>Example component content</div>
</auth-anon-layout>
```

```typescript
// File: oss-routing.module.ts
import { LockIcon } from "@bitwarden/assets/svg";
import { AnonLayoutWrapperComponent, AnonLayoutWrapperData } from "@bitwarden/components";

{
  path: "",
  component: AnonLayoutWrapperComponent,
  children: [
    {
      path: "sample-route", // replace with your route
      children: [
        {
          path: "",
          component: MyPrimaryComponent, // replace with your component
        },
        {
          path: "",
          component: MySecondaryComponent, // optional
          outlet: "secondary",
        },
      ],
      data: {
        pageTitle: "logIn", // translation key from messages.json
        pageSubtitle: "loginWithMasterPassword",
        pageIcon: LockIcon,
      } satisfies AnonLayoutWrapperData,
    },
  ],
},
```

If your client's routing module already uses the wrapper, add your page as another child route.

### Route data

Configure the page through the route's `data`, typed as `AnonLayoutWrapperData`. Every property is
optional; see the interface for the full list.

- `pageTitle` and `pageSubtitle`: a translation key from `messages.json`.
- `pageIcon`: import an SVG icon into the routing file and pass it directly.
- `showReadonlyHostname`: `true` shows the hostname in the footer, such as "Accessing
  bitwarden.com".

### Outlets

- **Primary** (unnamed): the page content.
- **`secondary`**: content below the main card, or in the footer with
  `secondaryContentLocation: "footer"`.
- **`environment-selector`**: the environment selector in the footer. Use the Web or Libs
  environment selector component, depending on your client.
- **`header-actions`**: controls at the end of the header, beside the logo. Desktop uses it for the
  account switcher.

```typescript
{
  path: "",
  component: EnvironmentSelectorComponent, // Web or Libs version, depending on your client
  outlet: "environment-selector",
},
```

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002689-52753)

## Why

### Router only, not in templates

Composing the layout through routes gives each page nested routes and named outlets, and keeps the
layout in one place per client. The wrapper stays mounted while the user moves between its child
routes, and updates the title, subtitle and icon from each route's data. Raise it if a page can't be expressed as a child route.
