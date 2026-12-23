## Usage

`<bit-item>` is a horizontal card with one or more interactive actions. Use items for browsable sets
where users scan, identify and act on individual items, especially with quick actions such as copy,
open or launch. Use them for standalone content, as an alternative to a table, or to list
navigation links. [confirm: when not to use.
Likely: use `bit-table` when users compare values across several columns.]

### Content types

`bit-item-content` holds the primary content. It can be a button, an anchor, or a static container:

```html
<bit-item>
  <a bit-item-content routerLink="...">Hi, I am a link.</a>
</bit-item>

<bit-item>
  <button bit-item-content (click)="...">And I am a button.</button>
</bit-item>

<bit-item>
  <bit-item-content>I'm static.</bit-item-content>
</bit-item>
```

### Content slots

| Slot                      | Description                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------- |
| default                   | primary text or arbitrary content                                                      |
| `slot="secondary"`        | supporting text; under the default slot                                                |
| `slot="start"`            | commonly an icon or avatar; before the default slot                                    |
| `slot="default-trailing"` | commonly a badge; content that shouldn't truncate, placed right after the default slot |
| `slot="end"`              | commonly an icon; placed at the far end after the default slot                         |

`bit-item` has its own `end` slot too. Put interactive secondary actions there (see
[Secondary actions](#secondary-actions)), and non-interactive content such as icons in
`bit-item-content`.

```html
<bit-item>
  <button bit-item-content type="button">
    <bit-avatar slot="start" text="Foo"></bit-avatar>
    foo&#64;bitwarden.com
    <span bitBadge variant="primary" slot="default-trailing">Auto-fill</span>
    <ng-container slot="secondary">
      <div>Bitwarden.com</div>
      <div><em>locked</em></div>
    </ng-container>
    <i slot="end" class="bwi bwi-lock" aria-hidden="true"></i>
  </button>
</bit-item>
```

### Sizes

`size` sets the item's padding. Use `base` (default) in most lists, and `lg` for lower-density lists
where the item is the main focus of the page. Compact mode applies its own tighter padding, so
`size` has no effect there.

```html
<bit-item size="lg">
  <button type="button" bit-item-content>Large</button>
</bit-item>
```

### Secondary actions

Put secondary actions, commonly icon buttons or badge buttons, in `bit-item`'s `end` slot, outside
`bit-item-content`. Wrap each one in `<bit-item-action>`.

- Use at most four icon buttons.
- Keep them to the most common operations for that item type, such as copy username, copy password,
  open in browser or autofill. Put rarely used actions in a menu or the detail view.
- Only use the elements the design allows in the `end` slot: text, a link, a berry, a badge,
  buttons, icon buttons and a trailing chevron.

```html
<bit-item>
  <button bit-item-content>...</button>

  <ng-container slot="end">
    <bit-item-action>
      <button type="button" bit-chip-action variant="primary" label="Auto-fill"></button>
    </bit-item-action>
    <bit-item-action>
      <button type="button" bitIconButton="bwi-clone" label="Copy"></button>
    </bit-item-action>
    <bit-item-action>
      <button type="button" bitIconButton="bwi-ellipsis-v" label="Options"></button>
    </bit-item-action>
  </ng-container>
</bit-item>
```

### End slot spacing

Spacing in the `end` slot is set from each child's type. Don't add your own margins or wrapper
padding to tune it; spacing a wrapper applies to its own contents is ignored there.

| Content               | Margin on each side |
| --------------------- | ------------------- |
| Plain text            | 8px                 |
| Link                  | 8px                 |
| Button / badge / chip | 4px                 |
| Icon button           | 0px                 |
| Anything unrecognized | 8px                 |

Margins add up: a badge beside plain text gets 12px between them, two badges get 8px. The first and
last children don't get outer margins; the item's gap and trailing padding own those edges. Content
is measured by what it contains, however deeply wrapped, so an icon button inside
`<bit-item-action>` still counts as an icon button.

### Text overflow

Long text truncates by default. To wrap it instead, pass `[truncate]="false"` to
`bit-item-content`.

```html
<bit-item>
  <bit-item-content [truncate]="false">
    Long text goes here!
    <ng-container slot="secondary">This could also be very long text</ng-container>
  </bit-item-content>
</bit-item>
```

### Item groups

Wrap related items in `<bit-item-group>`. Group items when they're logically clustered, such as
vault items by type or folder. Section headers that expand and collapse are designed, not built
yet.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002009-7068)

## Content

- Make the primary text identify the item: the item name, site name or account label.
- Use `slot="secondary"` for supporting detail, such as a username, URL or email address.
- Use icons for item metadata, such as favorite, organization, family or attachment, not for
  decoration.
- Keep section headers short and descriptive, in sentence case. Include a count when the number of
  items is useful context.

## Accessibility

`bit-item-group` is a list and each `bit-item` in it a list item. What you're responsible for:

- **Name the group** with `aria-label` or `aria-labelledby`.

  ```html
  <bit-item-group aria-label="My items">
    <bit-item>...</bit-item>
  </bit-item-group>
  ```

- **Use the right element for the content**: an anchor to navigate, a button to act, a static
  container when there's no main action.
- **Label icon-only actions** in the `end` slot.

## Why

### Actions outside `bit-item-content`

[confirm: reason not written down. Likely: when `bit-item-content` is a button or anchor, a control
inside it would be an interactive element nested in another, which is invalid HTML and breaks
keyboard and screen reader use.]

### No custom spacing in the end slot

The slot sets spacing from each child's type so every item lines up the same way. [confirm: raise it
when a design needs a gap the table doesn't cover.]
