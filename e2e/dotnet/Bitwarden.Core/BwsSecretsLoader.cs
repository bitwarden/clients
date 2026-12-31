using System;
using Bitwarden.Core.Constants;
using Bitwarden.Sdk;

namespace Bitwarden.Core
{
    internal static class BwsSecretsLoader
    {
        private static readonly Guid _organizationId = new("47b5f807-ff84-4d98-addd-afdb012d7592");
        private static readonly Guid _canonicalProjectId = new("eda8ec7e-b6f5-4019-acbe-b4c900e9f68b");

        internal static void Load(Guid? environmentProjectId)
        {
            var accessToken = Environment.GetEnvironmentVariable(RunInputs.AccessToken);
            if (string.IsNullOrWhiteSpace(accessToken))
            {
                throw new InvalidOperationException(
                    $"{RunInputs.AccessToken} is not set. Secrets are sourced from Secrets Manager — set a BWS access token to run.");
            }

            using var client = new BitwardenClient(new BitwardenSettings());
            client.Auth.LoginAccessToken(accessToken, null);

            var response = client.Secrets.Sync(_organizationId, null);
            if (response?.Secrets is null)
            {
                throw new InvalidOperationException("Secrets Manager returned no secrets for this access token.");
            }

            void Bind(Guid projectId)
            {
                foreach (var secret in response.Secrets)
                {
                    if (secret.ProjectId != projectId)
                    {
                        continue;
                    }

                    if (!string.IsNullOrWhiteSpace(secret.Value) && string.IsNullOrEmpty(Environment.GetEnvironmentVariable(secret.Key)))
                    {
                        Environment.SetEnvironmentVariable(secret.Key, secret.Value);
                    }
                }
            }

            // Environment-specific values are bound first so they shadow the canonical defaults (set-if-unset).
            if (environmentProjectId.HasValue)
            {
                Bind(environmentProjectId.Value);
            }

            Bind(_canonicalProjectId);
        }
    }
}
