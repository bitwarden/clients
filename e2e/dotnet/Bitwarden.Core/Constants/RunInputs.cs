namespace Bitwarden.Core.Constants
{
    /// <summary>
    /// The run-owned environment variables that select and authorize a test run. The single place
    /// to see what a run must supply. Required inputs are enforced (fail-explicit) where they are
    /// consumed.
    /// </summary>
    internal static class RunInputs
    {
        //---------------Always required---------------\\

        /// <summary>
        /// Secrets Manager machine-account access token. Always required.
        /// All secrets are sourced from Secrets Manager.
        /// </summary>
        public const string AccessToken = "BWS_ACCESS_TOKEN";

        //---------------Target: provide exactly one---------------\\

        /// <summary>
        /// Named environment (see the <c>Environments</c> enum). Provide this
        /// or <see cref="TargetBaseUrl"/> — not both, and not neither.
        /// </summary>
        public const string TargetEnvironment = "TARGET_ENVIRONMENT";

        /// <summary>
        /// Base URL of a custom (unnamed) target. Provide this
        /// or <see cref="TargetEnvironment"/> — not both, and not neither.
        /// </summary>
        public const string TargetBaseUrl = "TARGET_BASE_URL";

        //---------------Custom target only---------------\\

        /// <summary>
        /// Custom target's install type (<c>SelfHost</c> or <c>Cloud</c>). Required for a
        /// custom run; ignored for a named environment.
        /// </summary>
        public const string TargetInstallType = "TARGET_INSTALL_TYPE";

        /// <summary>
        /// Custom target's region (<c>US</c> or <c>EU</c>). Optional. Defaults to <c>US</c>;
        /// ignored for a named environment.
        /// </summary>
        public const string TargetRegion = "TARGET_REGION";

        /// <summary>
        /// Custom target's external dependencies, comma-separated (e.g. "Sso,Billing").
        /// Valid values: the <c>ExternalDependency</c> enum (Sso, Billing).
        /// Optional; default none. Ignored for a named environment.
        /// </summary>
        public const string TargetCapabilities = "TARGET_CAPABILITIES";
    }
}
