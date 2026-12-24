using System;
using System.Linq;
using Bitwarden.Core.Constants;
using Bitwarden.Core.Enums;

namespace Bitwarden.Core
{
    public static class RunEnvironment
    {
        private const string BaseUrlSecretKey = "BASE_URL";
        private const string SeederUrlSecretKey = "SEEDER_URL";

        private static readonly EnvironmentProfile _profile;
        private static readonly Lazy<Target> _target;

        public static TargetCapabilities Capabilities { get; }

        public static Target Target => _target.Value;

        static RunEnvironment()
        {
            var environment = ResolveEnvironment();
            _profile = environment.HasValue ? EnvironmentProfiles.For(environment.Value) : null;
            Capabilities = _profile?.Capabilities ?? ResolveCustomCapabilities();
            _target = new Lazy<Target>(() => new Target(ResolveBaseUrl(), Capabilities));
        }

        internal static Guid? SecretsProjectId => _profile?.SecretsProjectId;

        internal static string SeederUrl =>
            _profile?.SeederUrlFromSecrets == true ? RequireSecret(SeederUrlSecretKey) : Target.Seeder;

        private static Environments? ResolveEnvironment()
        {
            var targetEnvironment = Environment.GetEnvironmentVariable(RunInputs.TargetEnvironment);
            var targetBaseUrl = Environment.GetEnvironmentVariable(RunInputs.TargetBaseUrl);

            var hasNamedEnvironment = !string.IsNullOrWhiteSpace(targetEnvironment);
            var hasCustomBaseUrl = !string.IsNullOrWhiteSpace(targetBaseUrl);

            if (hasNamedEnvironment == hasCustomBaseUrl)
            {
                throw new InvalidOperationException(
                    $"Provide exactly one target: '{RunInputs.TargetEnvironment}' (a named environment) or '{RunInputs.TargetBaseUrl}' (a custom target) — not both, and not neither.");
            }

            if (hasCustomBaseUrl)
            {
                return null;
            }

            if (!Enum.TryParse<Environments>(targetEnvironment.Trim(), ignoreCase: true, out var environment))
            {
                throw new InvalidOperationException(
                    $"'{targetEnvironment}' is not a known environment. Valid values: {string.Join(", ", Enum.GetNames<Environments>())}.");
            }

            return environment;
        }

        private static string ResolveBaseUrl()
        {
            if (_profile is null)
            {
                return Environment.GetEnvironmentVariable(RunInputs.TargetBaseUrl);
            }

            if (!string.IsNullOrWhiteSpace(_profile.BaseUrl))
            {
                return _profile.BaseUrl;
            }

            return RequireSecret(BaseUrlSecretKey);
        }

        private static string RequireSecret(string key)
        {
            var value = ConfigurationService.GetValue(key);
            if (string.IsNullOrWhiteSpace(value))
            {
                throw new InvalidOperationException(
                    $"Expected a '{key}' secret in the active environment's Secrets Manager project.");
            }

            return value;
        }

        private static TargetCapabilities ResolveCustomCapabilities()
        {
            if (!Enum.TryParse<InstallType>(Environment.GetEnvironmentVariable(RunInputs.TargetInstallType), ignoreCase: true, out var installType))
            {
                throw new InvalidOperationException(
                    $"Custom target requires '{RunInputs.TargetInstallType}'. Valid values: {string.Join(", ", Enum.GetNames<InstallType>())}.");
            }

            var regionValue = Environment.GetEnvironmentVariable(RunInputs.TargetRegion);
            var region = string.IsNullOrWhiteSpace(regionValue)
                ? Region.US
                : Enum.Parse<Region>(regionValue.Trim(), ignoreCase: true);

            var dependencies = (Environment.GetEnvironmentVariable(RunInputs.TargetCapabilities) ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(token => Enum.Parse<ExternalDependency>(token, ignoreCase: true))
                .ToHashSet();

            return new TargetCapabilities(
                installType,
                region,
                HasSso: dependencies.Contains(ExternalDependency.Sso),
                HasBilling: dependencies.Contains(ExternalDependency.Billing));
        }
    }
}
