import { TemplateRef } from "@angular/core";

import { IconTileOptions } from "../icon-tile";
import { MappedDataToSignal } from "../shared/data-to-signal-type";
import { BitwardenIcon } from "../shared/icon";

export interface Option<T> {
  icon?: BitwardenIcon;
  /** Renders an icon tile in place of `icon`; takes precedence when both are set. */
  iconTile?: IconTileOptions;
  value: T | null;
  label?: string;
  description?: string;
  metaData?: string;
  disabled?: boolean;
  /**
   * Content shown right after the option's label in the dropdown (for example a badge). Comes from
   * the content projected into `bit-option`. Not shown for the selected value.
   */
  endContent?: TemplateRef<unknown>;
}

export type MappedOptionComponent<T> = MappedDataToSignal<Option<T>>;
