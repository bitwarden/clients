## Why

### A tile on every option, or none

A partial set leaves the labels ragged. The tile is decorative; the option label carries the
meaning.

### An icon on every multi-select chip

When the toolbar collapses, each selection of a multi-select becomes its own dismissible chip named
for the option alone ("Login", not "Type: Login"). The icon is what ties those chips back to their
filter. Screen readers get the filter's name from each chip's dismiss button, so the icon stays
decorative. [confirm: raise it when a filter has no fitting icon.]

### No `ngModel`

[confirm: reason not written down. Likely: the chip is the single owner of its selection so a host
like `bit-table-v2` can read every chip's value by `key`. Raise it if a filter must sync with state
outside the chip row, such as a URL parameter.]
