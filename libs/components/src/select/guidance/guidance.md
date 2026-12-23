## Usage

Use `bit-select` inside a `bit-form-field` to pick one value from a list. To pick several, use
`bit-multi-select`. For actions rather than values, use a
[menu](?path=/docs/component-library-menu--docs). [confirm: when to use radio buttons instead, such
as for two to four options that should all stay visible.]

Typing free-form values into a multi-select, such as a list of email addresses, is designed, not
built yet.

Pass options as `bit-option` children or through the `items` input.

### Search

The select filters its options as the user types. Set `disableSearch` for short, fixed lists; typing
then jumps to the first option that starts with the typed characters.

```html
<bit-select disableSearch>...</bit-select>
```

### Leading visuals

`bit-option` takes a plain `icon` or an `iconTile`. `iconTile` takes the inputs of
[`bit-icon-tile`](?path=/docs/component-library-icon-tile--docs) except `size`; the tile is always
`xs`, so options and menu items share the same footprint. If both are set, `iconTile` wins.

```html
<bit-select>
  <bit-option value="login" label="Login" [iconTile]="{ icon: 'bwi-globe', variant: 'brand' }" />
  <bit-option
    value="card"
    label="Card"
    [iconTile]="{ icon: 'bwi-credit-card', color: '#175ddc' }"
  />
</bit-select>
```

- Use a plain `icon` when icons help tell the options apart, and an `iconTile` when the options are
  color-coded.
- Give every option a leading visual, or none of them.
- Don't mix `icon` and `iconTile` in the same select.
- A disabled option's tile turns gray and ignores a custom `color`, so it reads as inactive. A plain
  `icon` follows the option's text color on its own.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001048-4978)

## Content

- Write labels in 1–3 words, in sentence case, with no ending punctuation.
- The placeholder prompts action. The single-select default is "-- Select --". Design specifies
  "Select an option"; the component doesn't use it yet. For a multi-select, make it clear that more
  than one value is allowed, such as "Enter email addresses".
- Keep options concise, clearly distinct and parallel in phrasing: all nouns or all verb phrases,
  not a mix.
- Order options logically: alphabetically, by frequency of use, or in a natural sequence.
- Avoid more than 10–12 options. For a longer list, keep search on or consider a different
  pattern.
- Use `description` for extra detail instead of making the label longer.
- Use a hint only when the choice has non-obvious effects, such as "Use text fields for data like
  security questions", or has formatting requirements.
- Make error messages specific to the interaction.

## Accessibility

The component treats leading tiles as decorative and gives them no accessible name. What you're
responsible for:

- **Label.** Put the select in a `bit-form-field` with a `bit-label`; that label is its accessible
  name.
- **Meaning in the label.** Don't rely on an icon or tile color alone to tell options apart; the
  label must carry the meaning.
