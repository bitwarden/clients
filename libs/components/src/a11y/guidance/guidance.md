## Usage

In the web app, after each router navigation, focus moves to the `main` element (see
`router-focus-manager.service.ts`). The first page load is left alone. The browser extension and
desktop app don't do this yet.

To change or skip this, pass `focusAfterNav` in the navigation's
[`state`](https://angular.dev/api/router/RouterLink). State survives the browser's back and forward
buttons.

### Change the focus target

Pass any `querySelector` selector:

```html
<a [routerLink]="route()" [state]="{ focusAfterNav: '#selector' }"></a>
```

```ts
this.router.navigate([], { state: { focusAfterNav: "#selector" } });
```

If nothing matches, focus doesn't move; it doesn't fall back to `main`. Change the target when:

- The navigation is a full page change where the user should start at the top, such as going from
  Password Manager to Secrets Manager.
- A routed dialog needs to say where focus returns when it closes.

### Opt out

```html
<a [routerLink]="route()" [state]="{ focusAfterNav: false }"></a>
```

```ts
this.router.navigate([], { state: { focusAfterNav: false } });
```

Opt out when another component already handles focus, such as tabs that change the route.

### With autofocus

If the new page has an element with the
[autofocus directive](?path=/docs/component-library-form-autofocus-directive--docs), it takes
precedence and the router leaves focus alone.

## Why

### Move focus after navigation

In a single-page app, a route change doesn't reload the page, so focus stays on the link the user
activated, and screen reader users get no sign that the page changed. Moving focus to `main` mimics a
full page load.

### No fallback to `main` when the target is missing

If a custom target isn't found, the right next element is unknown, and `main` isn't assumed to be it.
Raise it if missing targets turn out to be common, such as a target rendered after the navigation
ends.
