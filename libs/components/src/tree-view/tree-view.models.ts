import { BitwardenIcon } from "../shared/icon";

export interface TreeViewNode<T = unknown> {
  /** Unique across the whole tree. Used for selection, expansion and tracking. */
  id: string;
  label: string;
  /** Full accessible name when it differs from `label`, e.g. "Acme, 4 items". Defaults to `label`. */
  accessibleName?: string;
  /** Subtree total. Not rendered by the tree; hosts fold it into `accessibleName`. */
  count?: number;
  icon?: BitwardenIcon;
  /** Default true. When false, activating the row toggles it instead of emitting. */
  selectable?: boolean;
  disabled?: boolean;
  /** Absent or empty means a leaf. */
  children?: TreeViewNode<T>[];
  /** Opaque payload handed back on `nodeActivated`. */
  data?: T;
}
