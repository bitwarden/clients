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

## Content

- Keep titles short and descriptive, about two to five words, in sentence case: "Advanced
  settings", "Import your passwords".
- Avoid vague titles like "More options" or "Other". The title should say what's inside.
- Subtitles are optional. Use one only to add context the title can't; don't restate the title.
- In a group, use parallel grammar across titles. Don't mix noun phrases ("Advanced settings") with
  instructions ("Configure your account").
- Keep each panel self-contained; users shouldn't need two panels open to finish a task.
- If a panel has its own heading, describe the panel content rather than repeating the accordion
  title.

## Accessibility

The component sets `aria-expanded`, `aria-controls` and the region's label, and handles
<kbd>Enter</kbd>, <kbd>Space</kbd> and focus styling. What you're responsible for:

- **Title as accessible name.** The title is the trigger's name and the panel's label, so it must
  make sense on its own.
- **End slot.** Content in `slot="end"` renders inside the trigger button. Don't put buttons, links
  or other interactive elements there.
- **Headings.** The title isn't a heading element. [confirm: if the page outline needs the section
  titles as headings, how should consumers handle it?]

## Why

### No single-select with forms

Users may need to refer to several sections at once to complete a form. Closing one panel when
another opens hides what they were working on. Raise it if a form's sections are truly independent
steps.

### No nested accordions

[confirm: reason not written down. Likely: nested disclosure hides content two levels deep and
makes the structure hard to follow. Raise it when content genuinely has two levels of optional
detail.]
