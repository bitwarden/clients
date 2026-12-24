using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Bitwarden.Core.Enums
{
    /// <summary>
    /// Team enum for test categorization.
    /// NOTE: Team_Billing and Team_SecretsManager use the "Team_" prefix specifically
    /// to avoid clashes with VMs in CI. Dropping "Team_" causes naming conflicts.
    /// </summary>
    public enum Team
    {
        AdminConsole,
        Auth,
        AutoFill,
        Team_Billing,
        DesktopNative,
        Dirt,
        KeyManagement,
        Mobile,
        PAM,
        Platform,
        Team_SecretsManager,
        Tools,
        UIFoundations,
        Vault
    }
}
