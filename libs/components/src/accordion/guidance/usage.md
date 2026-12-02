## Usage

Use an accordion to progressively disclose sections of related content, such as FAQs, settings
panels and filters, when users are unlikely to need every section at once. If users likely need all
sections, use a flat layout instead so nothing important is hidden.

### Variants

- **`default`**: header on a secondary background. Use when the accordion sits on `bg-primary`.
- **`subtle`**: header on a primary background, with a border between header and panel. Use when
  the accordion sits on `bg-secondary` or `bg-tertiary`.

### Sizes

- **`default`**: prefer this size. It's the only size that shows the subtitle.
- **`sm`**: less padding, no subtitle. Use when vertical space is tight or many accordions sit in a
  dense list. If you need a subtitle, use the default size.

### Height

Panels have a maximum height and scroll when content overflows. With `height="auto"` the panel
sizes to its content and doesn't scroll, so a parent that limits the accordion's height clips the
content instead of showing a scrollbar.

### Header content

Use `startIcon` to show an icon tile before the title. Project extra elements, such as a badge, at
the end of the header row with `slot="end"`.

```html
<bit-accordion title="Advanced settings">
  <bit-badge variant="primary" slot="end">1 of 3 complete</bit-badge>
  <!-- panel content -->
</bit-accordion>
```

### Groups

Wrap related accordions in `bit-accordion-group` so they read as one unit; the group joins their
borders and corners. Rows open independently by default.

Add `singleSelect` to the group to keep only one row open at a time. Never use `singleSelect` on a
group that contains forms.

```html
<bit-accordion-group singleSelect>
  <bit-accordion title="First item">...</bit-accordion>
  <bit-accordion title="Second item">...</bit-accordion>
</bit-accordion-group>
```

### Don't

- Nest an accordion inside another accordion.
- Leave an open panel empty, unless it shows an intentional empty state.
- Mix slot content types inconsistently within one group.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40000655-24727)
