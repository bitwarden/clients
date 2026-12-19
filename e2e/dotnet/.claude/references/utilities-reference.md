# Utilities Reference

Common utilities for the .NET end-to-end suite.

## Test Data Generation

| Utility                                        | Usage                 | Output                      |
| ---------------------------------------------- | --------------------- | --------------------------- |
| `PlusAddressEmailGenerator.EmailWithId.Get()`  | Unique email per test | `base+id@domain.com`        |
| `TotpGenerator.Generate(secret)`               | TOTP codes            | 6-digit code                |
| `RandomGenerator.GenerateRandomString(length)` | Random strings        | Alphanumeric                |
| `TestObjectNameGenerator.Generate(prefix)`     | Test object names     | `automated_{prefix}_{guid}` |

## File Operations

```csharp
// Generate test files
var (filePath, fileName) = FileGenerator.GenerateRandomTextFile();
var (filePath, fileName) = FileGenerator.GenerateRandomImageFile();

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
