## Why

### Anchors come from component APIs, not the DOM

A selector or `data-*` attribute couples feature code to another component's markup, which can
change at any time with nothing to warn you. It also needs timing guesses, because the element may
not be rendered yet. An exposed signal is typed, follows the element as it appears and disappears,
and `PopoverService` already waits for it. Raise it if exposing the element would put
feature-specific details in a library component.
