using System;
using System.Collections.Generic;
using Bitwarden.Core.Enums;

namespace Bitwarden.Core
{
    internal static class EnvironmentProfiles
    {
        private static readonly IReadOnlyDictionary<Environments, EnvironmentProfile> _profiles =
            new Dictionary<Environments, EnvironmentProfile>
            {
                [Environments.QA_AUTOMATION] = new(
                    null,
                    new TargetCapabilities(InstallType.SelfHost, Region.US, HasSso: true, SuppressesOnboardingInterstitials: true),
                    new Guid("a639cec4-52a5-41ae-856b-b4c9000c662a")),
            };

        public static EnvironmentProfile For(Environments environment) =>
            _profiles.TryGetValue(environment, out var profile)
                ? profile
                : throw new InvalidOperationException($"No profile defined for environment '{environment}'.");
    }
}
