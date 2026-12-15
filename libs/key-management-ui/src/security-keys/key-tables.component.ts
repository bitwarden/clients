import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { TableModule, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { KeyTables } from "./keys-info.service";

/**
 * A table of keys of one type: its title, its description and the property holding its rows.
 */
interface KeyTypeTable {
  title: string;
  description: string;
  keys: keyof KeyTables;
}

const KEY_TYPES: KeyTypeTable[] = [
  { title: "signatureKeys", description: "signatureKeysDesc", keys: "signature" },
  {
    title: "publicKeyEncryptionKeys",
    description: "publicKeyEncryptionKeysDesc",
    keys: "publicKeyEncryption",
  },
  { title: "symmetricKeys", description: "symmetricKeysDesc", keys: "symmetric" },
];

/**
 * The Keys section: one table per key type, listing each key's name, algorithm and key ID.
 */
@Component({
  selector: "key-management-key-tables",
  templateUrl: "key-tables.component.html",
  imports: [I18nPipe, TableModule, TypographyModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyTablesComponent {
  /** The keys to list. */
  readonly keys = input.required<KeyTables>();
  /** The i18n key of the section's description. */
  readonly description = input.required<string>();

  protected readonly keyTypes = KEY_TYPES;
}
