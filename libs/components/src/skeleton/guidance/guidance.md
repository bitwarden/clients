## Usage

Use skeletons instead of a spinner when the shape of the loading content is known. They mimic the
content, such as text, images or video, and can stand in for layout components. Don't use them for
interactive elements such as form controls or buttons. For a short wait or unknown layout, use a
[spinner](?path=/docs/component-library-spinner--docs). [confirm: the spinner condition]

For a full-page example, see the
[Popup Layout Skeleton Loading story](?path=/docs/browser-popup-layout--skeleton-loading).

### Skeleton

`bit-skeleton` stands in for non-text shapes. Set its size with Tailwind classes such as
`tw-h-3 tw-w-12`, and its corners with `edgeShape`.

### Skeleton text

`bit-skeleton-text` stands in for lines of text. Set the number of lines with `lines`, and the width
with a class such as `tw-w-1/2`.

### Skeleton group

`bit-skeleton-group` arranges skeletons in a row that mimics the table and item components. Put
`bit-skeleton` and `bit-skeleton-text` elements in its slots.

| Slot           | Description                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `slot="start"` | content that should appear horizontally before the default content; will not grow to fill space |
| default        | main content area; grows to fill the horizontal space                                           |
| `slot="end"`   | content that should appear horizontally after the default content; will not grow to fill space  |

### Display timing

- Wait 1 second after loading starts, by page load or user action, before showing the skeleton.
- Ideally the skeleton is gone within 10 seconds. There's no enforced maximum; add one at your
  discretion.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002242-37084).
Design is still working out how to structure the component.

## Accessibility

The skeleton components are hidden from screen readers, so a page full of them doesn't announce the
same thing many times. What you're responsible for:

- **Announce loading once for the page.** Announce that content is loading when the skeletons
  appear, and that it has loaded when they're gone. Use the
  [Angular CDK LiveAnnouncer](https://material.angular.dev/cdk/a11y/overview#liveannouncer) with
  `polite` politeness, or your own `role="status"` or `aria-live` region. Localize both messages.

## Why

### Wait 1 second before showing

Pages that load quickly would otherwise flash the skeleton in and out. [confirm: why 1 second
specifically. Raise it when loading is known to take longer, so the skeleton could show right
away.]
