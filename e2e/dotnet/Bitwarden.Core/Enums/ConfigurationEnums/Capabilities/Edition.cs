using System;
using System.Collections.Generic;
using System.Text;

namespace Bitwarden.Core.Enums
{
    /// <summary>
    /// The product edition a target runs. Commercial is the default; FedRamp is the regulated
    /// (FIPS/GovCloud) deployment, which lacks features present in the commercial product.
    /// </summary>
    public enum Edition
    {
        Commercial,
        FedRamp
    }
}
