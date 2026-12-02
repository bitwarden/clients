## Usage

Use a status lockup to fill a content area when there's important context to communicate about the
current view: empty states, errors, permission restrictions, onboarding prompts and completion
confirmations. For a message that sits alongside other content, use a callout or banner instead.
[confirm]

Make it the only message in its container. Don't place it next to other content that competes for
attention.

### Slots

- `[slot=graphic]`: optional. An illustration or icon, such as a `<bit-svg>` (sized to 80px for
  you) or a `<bit-icon-tile>`. It's decorative; when no illustration fits the state, leave the slot
  out.
- `[slot=title]`: required heading.
- `[slot=description]`: required body text explaining the state and what to do next.
- `[slot=button]`: optional. One or more actions, spaced for you.

```html
<bit-status-lockup>
  <bit-svg slot="graphic" [content]="NoResults"></bit-svg>
  <ng-container slot="title">{{ "noItemsFound" | i18n }}</ng-container>
  <ng-container slot="description">{{ "noItemsFoundDesc" | i18n }}</ng-container>
  <button slot="button" type="button" bitButton buttonType="secondary" startIcon="bwi-plus">
    {{ "newItem" | i18n }}
  </button>
</bit-status-lockup>
```

### Sizes

- `base` (default): full-page layouts and tables, where the lockup has room.
- `small`: smaller title and narrower maximum width, for side panels, drawers and secondary content
  areas.

`base` switches to `small` on its own when its container is narrower than the `md` breakpoint
(768px).
