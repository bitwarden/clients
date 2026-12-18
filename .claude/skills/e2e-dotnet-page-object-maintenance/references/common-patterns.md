# Common Patterns Reference

## CRITICAL: Search First

See `.claude/rules/e2e-dotnet-03-search-first.md`. Search for existing patterns before writing ANY code.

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

## File Download Pattern

### Search Command (Run This First!)

```
Grep pattern: "Browser\.Wait.*FileExists|DirectoryHelper\.DownloadsDirectory"
```

### ✅ Correct Pattern - Found in Codebase

**Location**: `e2e/dotnet/Bitwarden.Web.Tests/PremiumAccount/SendTests/Sends.cs:72`

```csharp
// In page object method
public string DownloadFile()
{
    DownloadButton.Click();

    // Use explicit wait - NOT Thread.Sleep()
    Browser.Wait.Until(_ => DirectoryHelper.DownloadsDirectory.FileExists(fileName));

    return DirectoryHelper.DownloadsDirectory.GetFilePath(fileName);
}
```

**Also see**:

- `e2e/dotnet/Bitwarden.Extension.Tests/PremiumAccount/SendTests/Send.cs:123`

### Pattern Explanation

1. Click download button/link
2. Use `Browser.Wait.Until()` with lambda checking `DirectoryHelper.DownloadsDirectory.FileExists()`
3. Return file path using `DirectoryHelper.DownloadsDirectory.GetFilePath()`

**Never**:

- Use `Thread.Sleep()` to wait for download
- Implement custom polling loops
- Use `File.Exists()` directly

## File Upload Pattern

### Web/Extension

```csharp
var (filePath, fileName) = FileGenerator.GenerateRandomTextFile();
FileInput.SendKeys(filePath);
```

### Platform Notes

- **Web/Extension**: Handle new tabs with `Browser.View.SwitchToNext()`

## Search Commands for Pattern Discovery

`{Platform}` is the project name: Web is `Bitwarden.Web`, Extension is `Bitwarden.Extension`, Desktop is `Bitwarden.Desktop`, CLI is `Bitwarden.CommandLine`. CLI has no page objects.

### Find file downloads

```
Grep pattern: "DownloadButton|Download.*Button|\.Download\(\)"
Grep pattern: "Browser\.Wait.*FileExists"
```

### Find waits

```
Grep pattern: "Browser\.Wait\.Until|WaitConditions\."
```

### Find similar page objects

```
Glob pattern: "e2e/dotnet/Bitwarden.{Platform}/PageObjects/**/*.cs"
```

### Find similar tests

```
Glob pattern: "e2e/dotnet/Bitwarden.{Platform}.Tests/**/*Tests.cs"
```

## Anti-Patterns to Avoid

1. ❌ Using `Thread.Sleep()` anywhere
2. ❌ Custom polling loops when explicit waits exist
3. ❌ Not searching for existing utilities (DirectoryHelper, FileGenerator, etc.)
4. ❌ Writing custom wait logic instead of using `Browser.Wait.Until()`
5. ❌ Using `File.Exists()` directly instead of `DirectoryHelper.DownloadsDirectory.FileExists()`
6. ❌ Implementing features found in existing page objects
