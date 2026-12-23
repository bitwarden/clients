## Usage

Use the async action directives on buttons that start a long-running task, such as a server call.
While the task runs, the button shows a spinner and the related buttons and form are disabled. If the
task fails, the error is logged and shown to the user through `ValidationService`, so you don't need
to catch it just to show a message.

They replace the older `appApiAction` directive; use them for new code.

- **Standalone buttons**, such as Refresh: `bitAction`. See
  [Standalone Async Actions](?path=/docs/component-library-async-actions-standalone--docs).
- **Form submit buttons**: `bitSubmit` on the form and `bitFormButton` on the button. See
  [Async Actions In Forms](?path=/docs/component-library-async-actions-in-forms-documentation--docs).
- **Other buttons inside a form**, such as Delete: `bitAction` plus `bitFormButton`. Also in Async
  Actions In Forms.

### Handlers

A handler is a function that returns a promise, an observable, or nothing. Return early to abort.

- Define it as an arrow function assigned to a property, so `this` still points to your component.
- Pass the function itself with input syntax, `[bitAction]="handler"`, not `(click)="handler()"`.
  Don't use `(click)` or `(ngSubmit)` on the same element.
- Don't guard against double clicks. The directives ignore new clicks until the current task
  finishes.

```ts
@Component({...})
class ExampleComponent {
  // Promise
  save = async () => {
    await this.apiService.post(/* ... */);
  };

  // Observable
  refresh = () => this.apiService.post$(/* ... */);
}
```

A task that finishes in under 75 ms shows no spinner, to avoid a flicker.

## Why

### Input syntax instead of `(click)`

The directive needs the function itself, not the result of calling it, so it can run it, track
whether it's still running and catch its errors.

### Errors are shown for you

The directives log the error and pass it to `ValidationService.showError`.
[confirm: reason not written down. Likely: so every failed action reports errors the same way.
Raise it when an action needs its own error message, such as an inline form error.]
