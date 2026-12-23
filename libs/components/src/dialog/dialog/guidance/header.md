## Header

The header shows the `title` and an optional `subtitle` on its own line below it. Content marked
`bitDialogTitle` sits next to the title, and content marked `bitDialogHeaderEnd` sits before the
close button. Put status badges in `bitDialogHeaderEnd`, not in the title.

### Icon tile

Add a `bit-icon-tile` with `slot="start"` to show it before the title. Don't set its size; the
dialog sizes and aligns it to match the header.

```html
<bit-icon-tile slot="start" icon="bwi-clock" />
```

### Back button

For a multi-step dialog, add a back icon button with `slot="start"` on every step after the first.
It returns the user to the previous step; the close button still exits the dialog. Stacked drawers
show a back button automatically. With both a back button and an icon tile, put the back button
first.

```html
<button
  slot="start"
  type="button"
  bitIconButton="bwi-angle-left"
  buttonType="primaryGhost"
  [label]="'back' | i18n"
  (click)="previousStep()"
></button>
```

### Image

Use an image header for moments where the visual carries the message, such as onboarding or plan
changes. Don't use it for forms or routine confirmations.

Add an `<img>` or `<bit-svg>` with `bitDialogHeaderImage` set to `short` or `tall`. The header then
shows only the image and the close button, so put the dialog's heading at the top of the content and
mark it with `bitDialogTitleContainer`.

```html
<bit-dialog>
  <img bitDialogHeaderImage="tall" src="upgrade.png" alt="" />
  <div bitDialogContent>
    <h2 bitDialogTitleContainer bitTypography="h3">{{ "upgradeToPremium" | i18n }}</h2>
    …
  </div>
</bit-dialog>
```

Prepare artwork at 752px wide (1504px at 2x) by 144px (`short`) or 256px (`tall`), and keep
important content within the center 364px: the image is cropped evenly from the center at narrower
widths. Run it to the edges with no border or padding; the header adds the inset and rounded
corners. A `bit-svg` illustration is scaled to the header's height, centered if narrower than the
dialog and cropped from the center if wider.

For more than a single image, such as an illustration on a background, put `bitDialogHeaderImage`
on a container. It fills the same frame; lay out its content yourself.

```html
<div
  bitDialogHeaderImage
  class="tw-flex tw-items-center tw-justify-center tw-bg-bg-accent-primary-soft"
>
  <bit-svg [content]="illustration" class="tw-w-24" />
</div>
```
