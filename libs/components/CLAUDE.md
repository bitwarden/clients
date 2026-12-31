# libs/components

@./CONTRIBUTING.md
@./CODE_STYLE.md

## Stop and Ask

Before editing, stop and confirm with the user when a change alters default behavior for existing consumers, even if the API is unchanged. Report the affected usage count and a few example files, then wait for a go-ahead. This includes:

- Changing an input's default, a component's default visuals, or its interaction behavior.
- Breaking or renaming public API (inputs, outputs, selectors, slots, exports).
- Switching change detection on a component that hosts consumer content (see [CODE_STYLE.md](./CODE_STYLE.md#angular-style)).
