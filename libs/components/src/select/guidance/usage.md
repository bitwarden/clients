## Usage

Use `bit-select` inside a `bit-form-field` to pick one value from a list. For actions rather than
values, use a [menu](?path=/docs/component-library-menu--docs). [confirm: when to use radio buttons
instead, such as for two to four options that should all stay visible.]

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

- Give every option a leading visual, or none of them.
- Don't mix `icon` and `iconTile` in the same select.
- A disabled option's tile turns gray and ignores a custom `color`, so it reads as inactive. A plain
  `icon` follows the option's text color on its own.
