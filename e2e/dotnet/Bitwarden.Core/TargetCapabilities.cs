using Bitwarden.Core.Enums;

namespace Bitwarden.Core
{
    public sealed record TargetCapabilities(
        InstallType InstallType,
        Region Region,
        Edition Edition = Edition.Commercial,
        bool HasSso = false,
        bool HasBilling = false,
        bool IsProd = false,
        bool SuppressesOnboardingInterstitials = false,
        bool RequiresSignupEmailVerification = false);
}
