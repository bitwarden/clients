# Common Patterns Reference

## CRITICAL: Search First

See `e2e/dotnet/.claude/rules/e2e-dotnet-03-search-first.md`. Search for existing patterns before writing ANY code.

## Wait Strategies

### ❌ NEVER USE - Will cause test flakiness, unnecessary slowness

```csharp
Thread.Sleep(500);        // FORBIDDEN
Task.Delay(500).Wait();   // FORBIDDEN
```

### ✅ ALWAYS USE - Required Pattern

```csharp
// Wait for element
Browser.Wait.Until(WaitConditions.ElementIsVisible(By.CssSelector(".selector")));
Browser.Wait.Until(WaitConditions.ElementToBeClickable(element.FoundBy));

// Wait for page load
Browser.Wait.Until(WaitConditions.PageIsLoaded());

// Custom condition with timeout
Browser.Wait.For(30).Until(driver => condition);
```

Use `Wait.Until` to wait before acting. To assert an async value, use a polling constraint, e.g. `Assert.That(() => page.Table.RowExists(name), Is.True.After(10000, 250))` (rule 09). Asserting on a `Wait.Until` result can't fail.

## File Download Pattern

### Search Command (Run This First!)

```
Grep pattern: "WaitForFile|DirectoryHelper\.DownloadsDirectory"
```

### ✅ Correct Pattern - Found in Codebase

**Location**: `e2e/dotnet/Bitwarden.Web.Tests/EnterpriseOrg/CollectionPermissions/ItemAccess/LimitItemDeletion/UserEditItemsDeleteRestrictedTests.cs` (its `WaitForFile` call)

```csharp
attachment.DownloadAttachment();

// WaitForFile polls until the file lands and fails the test if it never does. No Thread.Sleep().
var filePath = DirectoryHelper.DownloadsDirectory.SubDirectory().WaitForFile(attachmentFileName);
```

Give each test's download a unique file name so a file from another test can't satisfy the wait.

### Pattern Explanation

1. Click download button/link
2. Call `DirectoryHelper.DownloadsDirectory.SubDirectory().WaitForFile(fileName)`, which returns the file path and fails the test if the file never arrives

**Never**:

- Use `Thread.Sleep()` to wait for download
- Implement custom polling loops
- Use `File.Exists()` directly

## File Upload Pattern

### Web/Extension

```csharp
var file = FileGenerator.GenerateRandomTextFile(1); // size in KB
FileInput.SendKeys(file.FullName);
```

### Platform Notes

- **Web/Extension**: Handle new tabs with `Browser.View.SwitchToNext()`

## Search Commands for Pattern Discovery

`{Platform}` is the project suffix: `Web`, `Extension`, `Desktop`, or `CommandLine` for CLI. So `Bitwarden.{Platform}` is e.g. `Bitwarden.Desktop` and `Bitwarden.{Platform}.Tests` is `Bitwarden.Desktop.Tests`. CLI has no page objects.

### Find file downloads

```
Grep pattern: "DownloadButton|Download.*Button|\.Download\(\)"
Grep pattern: "WaitForFile\("
```

### Find waits

```
Grep pattern: "Browser\.Wait\.Until|WaitConditions\."
```

### Find similar page objects

```
Glob pattern: "**/Bitwarden.{Platform}/PageObjects/**/*.cs"
```

### Find similar tests

```
Glob pattern: "**/Bitwarden.{Platform}.Tests/**/*Tests.cs"
```

## Anti-Patterns to Avoid

1. ❌ Using `Thread.Sleep()` anywhere
2. ❌ Custom polling loops when explicit waits exist
3. ❌ Not searching for existing utilities (DirectoryHelper, FileGenerator, etc.)
4. ❌ Hand-rolled polling loops instead of `Wait.Until` or a polling constraint
5. ❌ Polling for a download with `File.Exists()` or `FileExists()` instead of `DirectoryHelper.DownloadsDirectory.SubDirectory().WaitForFile()`
6. ❌ Implementing features found in existing page objects
