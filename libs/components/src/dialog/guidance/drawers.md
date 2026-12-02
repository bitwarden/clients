## Drawers

Open a dialog component as a drawer with `dialogService.openDrawer`. It resolves to `undefined` if
an open drawer refused to close.

### Closing drawers on navigation

To close the drawer when the user navigates to another page, set `closeOnNavigation`.

```ts
await this.dialogService.openDrawer(MyDialogComponent, { closeOnNavigation: true });
```

For more control, such as keeping the drawer open across some nested routes but not others, keep
the reference and close it in `ngOnDestroy`.

```ts
export class MyComponent implements OnDestroy {
  private drawerRef?: DrawerRef;

  async openDrawer() {
    this.drawerRef = await this.dialogService.openDrawer(MyDialogComponent);
  }

  ngOnDestroy() {
    void this.drawerRef?.close();
  }
}
```

[confirm: these examples used `dialogService.open`; updated to `openDrawer`, which now opens
drawers. A `DrawerRef` only closes when it's the top of the stack, so this doesn't close a drawer
that has stacked children.]
