## Usage

Use a card to group related content and actions into a self-contained unit users can scan. Cards
work well in grid and list layouts where several items sit at the same level, such as data entries,
settings panels or summaries. A card is often an entry point to more detail.

### Which card to use

- **`bit-card`**: one block of content, with standard padding.
- **`bit-card-segmented`**: two or more distinct groups of information in one card, separated by
  full-width dividers. Wrap each group in `bit-card-content` for standard padding, and make each
  one a direct child of the card; a wrapper element removes the dividers.
- **`bit-base-card`**: content that needs its own padding. See
  [Base Card](?path=/docs/component-library-cards-basecard--docs).

Don't nest cards inside other cards. Use other layout patterns to show hierarchy.

Design also has an example card with set slots for an image, heading, body text and buttons. It's
designed, not built yet.

### Actions

- **Wide cards:** align the buttons to the start, with the primary action in the last (right-most)
  slot. This differs from the primary-first order used in page content.
- **Narrow cards:** make actions span the content width with `bit-button-group fullWidth`. For
  several actions, stack them with `orientation="vertical"`.

### Responsive

Card padding shrinks below 768px; this is handled by the component. Design also scales the card's
heading text down at that width, so use a smaller heading style on small screens.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001972-57260)
