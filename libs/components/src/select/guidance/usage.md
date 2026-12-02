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
