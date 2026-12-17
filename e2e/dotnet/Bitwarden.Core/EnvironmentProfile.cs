using System;

namespace Bitwarden.Core
{
    internal sealed record EnvironmentProfile(
        string BaseUrl,
        TargetCapabilities Capabilities,
        Guid SecretsProjectId,
        bool SeederUrlFromSecrets = false);
}
