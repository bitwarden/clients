# Test Examples by Platform

Complete test examples for each platform in the .NET end-to-end suite.

## Capability gating (optional)

`[RequiresCapability(X)]` skips the test unless the target provides `X` (gate on an `InstallType`, `Region`, `Edition`, or `ExternalDependency` value). A target has one `InstallType`, one `Region`, and one `Edition`, so gating on two of any of those (e.g. `Cloud` **and** `SelfHost`) can never match and always ignores the test. `ExternalDependency` flags stack freely.

A **class-level** gate applies to every test in the fixture. Before adding a test to an **existing** class, check the fixture's class-level gate (own or inherited from a base fixture). If the new test doesn't need that gate, or needs a different `InstallType`/`Region`/`Edition`, the test would be silently `Ignored` on non-matching targets (`ExternalDependency` gates stack and never conflict). It needs a different class, but don't create one on your own: stop and report the conflict so the user can approve the new target class.

```csharp
[RequiresCapability(InstallType.SelfHost)]        // one InstallType
[RequiresCapability(Region.EU)]                   // one Region
[RequiresCapability(Edition.FedRamp)]             // one Edition
[RequiresCapability(ExternalDependency.Sso)]      // stack any that apply
[RequiresCapability(ExternalDependency.Billing)]
```

Members: `e2e/dotnet/Bitwarden.Core/Enums/ConfigurationEnums/Capabilities/{InstallType,Region,Edition,ExternalDependency}.cs`.

## Web

```csharp
[TestFixture]
[Category("FreeAccount")]
public class Search : TestBase
{
    [Test, Description("19756"), Category("Regression"), Team(Team.UIFoundations)]
    public void Search_Item_Using_Entire_Name()
    {
        // Arrange
        var itemName = TestObjectNameGenerator.Cipher.AndRandomString(8).Name;
        var otherItemName = TestObjectNameGenerator.Cipher.AndRandomString(8).Name;
        var account = SeededAccount.CreateFreeUser();
        account.AddLoginCipher(new LoginCipherOptions { Name = itemName });
        account.AddLoginCipher(new LoginCipherOptions { Name = otherItemName });
        var vaultPage = Browser.GoToPage<LoginPage>().LogIn(account);
        // The non-matching item must be listed first, or its absence after the search proves nothing
        Browser.Wait.Until(_ => vaultPage.Table.RowExists(otherItemName));

        // Act
        vaultPage.SearchVaultFor(itemName);

        // Assert
        // Is.X.After polls, so each check can fail (asserting on Wait.Until's result can't)
        Assert.Multiple(() =>
        {
            // Absence first: it proves the filter applied, so the presence check then proves the match survived it
            Assert.That(() => vaultPage.Table.RowExists(otherItemName), Is.False.After(10000, 250), "Non-matching item should be filtered out");
            Assert.That(() => vaultPage.Table.RowExists(itemName), Is.True.After(10000, 250), "Matching item should be shown");
        });
    }
}
```

**Navigation**: `Browser.GoToPage<T>()`, `Browser.GoToOrgPage<T>(orgId)`, `Browser.GoToProviderPage<T>(providerId)`

## Desktop

Based on `Bitwarden.Desktop.Tests/FreeAccount/VaultTests/KeyboardShortcuts.cs`:

```csharp
[TestFixture]
[Category("FreeAccount")]
public class KeyboardShortcuts : TestBase
{
    private SeededAccount _account;

    [SetUp]
    public void SeedAccount() => _account = SeededAccount.CreateFreeUser();

    [Test, Description("8648656")]
    [Category("Regression")]
    [Team(Team.UIFoundations)]
    public void Search_keyboard_shortcut_focuses_the_search_field()
    {
        // Arrange
        Login();
        var vaultPage = Desktop.GetPage<VaultPage>();
        // The field must start unfocused, or the focus check below can pass without the shortcut
        Desktop.Wait.Until(_ => !vaultPage.Toolbar.SearchField.IsFocused);

        // Act
        Desktop.Menu.View.SearchVault();

        // Assert
        Assert.That(() => vaultPage.Toolbar.SearchField.IsFocused, Is.True.After(5000, 250), "Search field should receive focus after the search shortcut.");
    }

    private void Login()
    {
        var loginPage = Desktop.GetPage<DesktopLoginPage>();
        loginPage
            .SetEnvironment()
            .SetEnvironmentUrl(DesktopSettings.EnvironmentUrl)
            .Save();
        loginPage
            .ValidateEmail(_account.Email)
            .LogIn(_account.Password);
    }
}
```

**Navigation**: `Desktop.GetPage<T>()` (no URL navigation, app-based)

## Extension

Based on `Bitwarden.Extension.Tests/FreeAccount/Common/MyVaultTests/Search.cs`:

```csharp
[Category("FreeAccount")]
public class Search : TestBase
{
    private SeededAccount _account;

    [SetUp]
    public void SetUp()
    {
        Browser = BrowserFactory.CreateBrowser(DirectoryHelper.BuildsDirectory.GetFilePath(_extensionFileName));

        Browser
            .GoToPage<ExtensionLoginPage>()
            .SelectEnvironment()
            .SetEnvironmentUrl(BrowserSettings.EnvironmentUrl)
            .Save();

        _account = SeededAccount.CreateFreeUser();
    }

    [Test, Description("17507")]
    [Category("Regression")]
    [Team(Team.Vault)]
    public void Search_By_Text_Of_Secure_Note()
    {
        // Arrange
        var searchText = TestObjectNameGenerator.Cipher.AndRandomString(8).Name;
        var note = new SecureNoteCipherOptions { Name = TestObjectNameGenerator.Cipher.AndRandomString(8).Name, Notes = searchText };
        _account.AddSecureNoteCipher(note);
        var otherNote = new SecureNoteCipherOptions { Name = TestObjectNameGenerator.Cipher.AndRandomString(8).Name };
        _account.AddSecureNoteCipher(otherNote);
        Login();
        var vaultPage = Browser.GoToPage<VaultPage>();
        Browser.Wait.Until(_ => vaultPage.ItemExists(otherNote.Name));

        // Act
        vaultPage.VaultSearch(searchText);

        // Assert
        Assert.Multiple(() =>
        {
            Assert.That(() => vaultPage.ItemExists(otherNote.Name), Is.False.After(10000, 250), "Non-matching note should be filtered out");
            Assert.That(() => vaultPage.ItemExists(note.Name), Is.True.After(10000, 250), "Matching note should be shown");
        });
    }

    private void Login() =>
        Browser
            .GoToPage<ExtensionLoginPage>()
            .ValidateEmail(_account.Email)
            .LogIn(_account.Password);
}
```

**Navigation**: `Browser.GoToPage<T>()` on the extension pages

## CLI

Based on `Bitwarden.CommandLine.Tests/FreeAccount/CRUD.cs`. `FreeAccount_TestBase` seeds `_account` with `SeededAccount.CreateFreeUser()` and logs the CLI in during `[SetUp]`.

```csharp
[TestFixture]
[Category("FreeAccount")]
public class CRUD : FreeAccount_TestBase
{
    [Test, Description("17901")]
    [Category("Smoke")]
    [Team(Team.Vault)]
    public async Task Create_Login_Item_Async()
    {
        // Arrange
        var item = new ItemTemplate
        {
            Type = 1,
            Name = TestObjectNameGenerator.Cipher.Name,
            Login = new LoginTemplate { Username = "test user", Password = "super-secret-password" }
        };

        // Act
        var response = await _baseCommand.CreateItemAsync(item);

        // Assert
        Assert.Multiple(() =>
        {
            Assert.That(response.Result.ExitCode, Is.EqualTo(0));
            Assert.That(response.Object, Is.Not.Null);
            Assert.That(response.Object.Type, Is.EqualTo(1));
        });
    }
}
```

**Pattern**: Async tests with `Task` return type, `Assert.Multiple()` for grouped validation
