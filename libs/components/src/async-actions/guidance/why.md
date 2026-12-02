## Why

### Input syntax instead of `(click)`

The directive needs the function itself, not the result of calling it, so it can run it, track
whether it's still running and catch its errors.

### Errors are shown for you

The directives log the error and pass it to `ValidationService.showError`.
[confirm: reason not written down. Likely: so every failed action reports errors the same way.
Raise it when an action needs its own error message, such as an inline form error.]
