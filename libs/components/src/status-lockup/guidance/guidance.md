## Usage

Use a status lockup to fill a content area when there's important context to communicate about the
current view: empty states, errors, permission restrictions, onboarding prompts and completion
confirmations. For a message that sits alongside other content, use a callout or banner instead.
[confirm]

Make it the only message in its container. Don't place it next to other content that competes for
attention.

### Slots

- `[slot=graphic]`: optional. An illustration or icon, such as a `<bit-svg>` (sized to 80px for
  you) or a `<bit-icon-tile>`, that relates to the state. Choose from the approved illustrations.
  It's decorative; when no illustration fits the state, leave the slot out.
- `[slot=title]`: required heading.
- `[slot=description]`: required body text explaining the state and what to do next.
- `[slot=button]`: optional. One primary button that gives a clear next step to resolve or move
  past the state.

```html
<bit-status-lockup>
  <bit-svg slot="graphic" [content]="NoResults"></bit-svg>
  <ng-container slot="title">{{ "noItemsFound" | i18n }}</ng-container>
  <ng-container slot="description">{{ "noItemsFoundDesc" | i18n }}</ng-container>
  <button slot="button" type="button" bitButton buttonType="primary" startIcon="bwi-plus">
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

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002181-17270)

## Content

The title, description and button label are yours to write, and must be localized. Use sentence
case for all three.

- **Title:** short and specific. Aim for 3 to 6 words that describe the state, not the component:
  "No logins yet", not "Empty state".
- **Description:** 1 or 2 sentences. Explain the situation and, when you can, what the user can do
  about it. Keep the tone helpful and reassuring. Avoid blame and technical language, especially in
  error states.
- **Button:** name the action with a verb phrase: "Add an item", "Try again", "Learn more".
- **Graphic:** pick one that relates to the specific state. Don't reuse the same illustration for
  different states in the same product area.

## Accessibility

The title always renders as an `<h3>`. What you're responsible for:

- **Heading order.** Check that an `<h3>` fits the page's heading hierarchy. If it doesn't, adjust
  the surrounding page structure, not the component.
- **Graphic.** If the graphic is decorative, set `aria-hidden="true"` on it. If it carries meaning,
  give it an accessible label.

## Why

### The only message in its container

The lockup is designed to be the primary focus of the content area it fills, standing alone as the
sole message. Raise it when a state needs to sit beside a related list or form.

### Fixed `<h3>` title

[confirm: reason not written down. Likely: the lockup usually sits under a page `<h1>` and a section
`<h2>`. Raise it when the lockup is the page's main content and there's no `<h2>` above it.]
