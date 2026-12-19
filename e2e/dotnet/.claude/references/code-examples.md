# Code Examples Reference

Platform-specific code patterns for the .NET end-to-end suite.

## Page Object Model

### Web/Extension

```csharp
public class LoginPage : Page
{
    public LoginPage(Browser browser) : base(browser) { }
    protected override string Endpoint => "login";

    public Field EmailAddress => Browser.GetElement<Field>(By.CssSelector("[data-testid='login-email-input']"));
    public Button Continue_Button => Browser.GetElement<Button>(By.CssSelector("[data-testid='login-continue-button']"));
}
```

## Browser Navigation

```csharp
Browser.GoToPage<VaultPage>()
Browser.GoToOrgPage<CollectionsPage>(orgId)
Browser.GoToProviderPage<ProviderMembersPage>(providerId)
Browser.GetPage<T>()  // Instance without navigation
```

## Component Model

Reusable components inherit `Component` with `WrappedElement` for scoping:

```csharp
public class BitCallout : Component
{
    public Link CalloutLink => Browser.GetElement<Link>(By.CssSelector("a"), WrappedElement);
    public Button DismissButton => Browser.GetElement<Button>(By.CssSelector("button[aria-label='Close']"), WrappedElement);
}
```

## Configuration System

Configuration sources:

- **Secrets** (passwords, API keys, tokens): fetched in-process from **Secrets Manager**. Requires a `BWS_ACCESS_TOKEN` env var (no `.env` file for the suite).
- **Committed knobs**: each project's `Configurations/ConfigurationSettings.json` plus the shared `Bitwarden.Core/Configurations/ConfigurationSettings.Base.json`.
- **Run targeting**: env vars. Exactly one of `TARGET_ENVIRONMENT` (named env) or `TARGET_BASE_URL` (custom, also set `TARGET_INSTALL_TYPE`). Full contract (optional `TARGET_REGION`/`TARGET_CAPABILITIES`, fail-explicit rules): `e2e/dotnet/.claude/references/configuration-decision-rule.md`.

## API Integration

Seed first, then use an API controller only for state the seeder can't produce (rule 07, Tier 2). Seeded data is cleaned up by play id, so there are no teardown deletes. Based on `Bitwarden.Web.Tests/EnterpriseOrg/Policies/AdminAccountRecovery.cs`:

```csharp
[SetUp]
public void SeedOrganization()
{
    Organization = SeededOrganization.CreateEnterpriseOrganization(seats: 10, name: "Policies Organization");
    publicRepository = new(Organization.ClientId, Organization.ApiKey);
    Member = Organization.AddMember(new() { Type = OrganizationUserType.User });
}

// In the test's Arrange
publicRepository.PolicyController.UpdatePolicy(new PolicyUpdateRequest { Enabled = true }, PolicyType.SingleOrg);
Browser.GoToPage<LoginPage>().LogIn(Member);
```

## Wait Strategies

See `e2e/dotnet/.claude/skills/e2e-dotnet-page-object-maintenance/references/common-patterns.md` for wait strategy patterns and anti-patterns.

## Fluent Interface Pattern

Return `this` or next page object for chaining:

```csharp
public LoginPage SubmitEmailForm(string email)
{
    EmailAddress.EnterText(email);
    Continue_Button.Click();
    return this;
}

public VaultPage Login(string email, string password)
{
    // ... login logic
    return Browser.GetPage<VaultPage>();
}
```
