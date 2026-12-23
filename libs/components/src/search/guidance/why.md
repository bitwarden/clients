## Why

### Shortcuts override the browser's Find

With `useKeyShortcuts`, ⌘F or Ctrl+F focuses the search instead of opening the browser's Find. The
browser can only find what's rendered, so on a virtualized list it misses rows the search can reach.
It assumes the data is in the list, not in surrounding text; raise it for pages where users need the
browser's Find, such as long text.
