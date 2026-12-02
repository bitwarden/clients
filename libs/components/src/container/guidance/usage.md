## Usage

Use `bit-container` to cap content at a max width of 56rem (`tw-max-w-4xl`). It adds no other
styling: it doesn't center the content or add padding.

Wrap page content in it when the page has no tables or wide data layouts, such as settings pages.
Leave pages with tables or other wide content unwrapped so they use the full width. [confirm: don't
use it inside dialogs, which set their own widths.]

Design specifies three web and desktop containers: default (centered, 56px horizontal padding), full
width (no max width, for tables and wide content) and narrow (centered, max 800px, for pages without
tables). At 1024px and below, padding drops to 40px. The component doesn't do this yet; it has one
max width, and page padding comes from `bit-layout`.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002257-59285)
