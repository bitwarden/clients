# Data Recovery

The Data Recovery page (`/settings/data-recovery`) diagnoses, repairs, or removes account data that fails to
decrypt. Each check is a `RecoveryStep` in `steps/`. Steps run in order and share a
`RecoveryWorkingData` object, so later steps can use what earlier steps found:

1. `UserInfoStep`: user ID and user key
2. `SyncStep`: fetches items and folders from the server into the working data
3. `PrivateKeyStep`: the account's private key
4. `FolderStep`: folders
5. `CipherStep`: vault items; fills in `decryptedCiphers`, `partlyCorruptedCipherIds` and, during
   repair, `fieldsRemovedCipherIds`
6. `AttachmentStep`: attachments of the items in `decryptedCiphers`

Repair runs each step's `runRecovery` in the same order. After a successful repair, diagnostics
run again.

## Which step owns which failure

| Failure                                                  | Owner            | Repair                                   |
| -------------------------------------------------------- | ---------------- | ---------------------------------------- |
| Some of an item's own fields don't decrypt               | `CipherStep`     | Remove the corrupted fields              |
| None of an item's own data decrypts, or its key doesn't  | `CipherStep`     | Delete                                   |
| An attachment's file name, key or contents don't decrypt | `AttachmentStep` | Rename, upgrade, or delete after confirm |

Each failure has exactly one owner, so a single Repair never acts on the same data twice.
`CipherStep` finds corrupted fields with the SDK's field-level report, which ignores attachments,
and removing fields never touches them.

The two steps can touch the same item. `CipherStep` runs first, and removing fields saves the item
through the SDK, which updates local state. The attachment rename and upgrade read the item
afterwards, so they send its new revision date.

## Why the login popup and this page can disagree

The vault decrypts an item in one of two ways:

- **List decryption** decrypts just enough to show the item in a list, including its attachment
  file names. The vault list and the decryption-failure popup at login use it.
- **Full decryption** decrypts the whole item. Data Recovery uses it. Attachments never make it
  fail: the SDK returns broken attachments separately, flagged with `hasDecryptionError`.

They react differently to a broken attachment. With the strict-decryption flag
(`pm-34500-strict-cipher-decryption`):

| What's broken        | Vault list and popup     | Data Recovery                           |
| -------------------- | ------------------------ | --------------------------------------- |
| Attachment file name | **Item shows as failed** | Item decrypts; `AttachmentStep` renames |
| Attachment key       | Item shows normally      | Item decrypts; `AttachmentStep` deletes |
| Attachment contents  | Item shows normally      | Item decrypts; `AttachmentStep` deletes |

Without the flag, all three show normally in the vault list, and Data Recovery is unchanged.

So with the flag on, an item with a broken attachment file name appears in the popup but not
under `CipherStep`, because the SDK's field report leaves attachments out. That's expected: `AttachmentStep` repairs it, and afterwards the item shows
normally again. The user can't open the item to fix the attachment by hand, so Data Recovery is the
only way to clear it.

The flag also changes full decryption: an item with any broken field of its own (not an
attachment) fails as a whole instead of having that field blanked. `CipherStep` reports those
items either way, because its field report doesn't depend on the flag. `AttachmentStep` only sees
items that fully decrypt, so with the flag on it skips them during diagnostics. Once `CipherStep`
has removed their broken fields, `AttachmentStep` checks their attachments in the same Repair and
renames or upgrades them. An attachment that would need deleting is only reported by the diagnostics
run after Repair, so the user confirms it in the next Repair.
