# Utilities Reference

Common utilities for the .NET end-to-end suite.

## Test Data Generation

| Utility                                                                          | Usage                    | Output                       |
| -------------------------------------------------------------------------------- | ------------------------ | ---------------------------- |
| `PlusAddressEmailGenerator.EmailWithId.Get()`                                    | Unique email per test    | `base+id@domain.com`         |
| `new TotpGenerator().GenerateTotp(secretKey)`                                    | TOTP codes               | 6-digit code                 |
| `RandomGenerator.CreateString(length)`                                           | Random strings           | Letters only                 |
| `TestObjectNameGenerator.Cipher.Name` (also `Folder`, `Send`, `Collection`, ...) | Test object names        | `Cipher-{testmoId}`          |
| `TestObjectNameGenerator.Cipher.AndRandomString(n).Name`                         | Unique test object names | `Cipher-{testmoId}-{random}` |

`TestObjectNameGenerator` names repeat within a test unless you add `.AndRandomString(n)`, so use it whenever a test creates more than one object of a type.

## File Operations

```csharp
// Generate a test file (returns a FileInfo)
var file = FileGenerator.GenerateRandomTextFile(1); // size in KB

// Directory helpers
DirectoryHelper.DownloadsDirectory.Get()
DirectoryHelper.DownloadsDirectory.GetFilePath(fileName)
DirectoryHelper.DownloadsDirectory.SubDirectory().WaitForFile(fileName) // waits for a download; don't poll FileExists
DirectoryHelper.BuildsDirectory.GetFilePath(fileName)
DirectoryHelper.OutputDirectory.Get()
```

## Screen Recording

- **Web**: Automatic via `ScreenRecorder` in TestBase (saves on failure)

## Email Providers

Configure in settings, use `EmailService`:

- **Local**: MailCatcher, MailDev
- **Cloud**: Mailosaur

## Platform-Specific Notes

### Web/Extension

- Handle new tabs with `Browser.View.SwitchToNext()`
