using System;
using Bitwarden.Core.Enums;

namespace Bitwarden.Core
{
    public sealed class Target
    {
        private readonly string _base;
        private readonly string _host;
        private readonly string _domain;

        public Target(string baseUrl, TargetCapabilities capabilities)
        {
            var uri = new Uri(baseUrl.Trim());
            _base = uri.GetLeftPart(UriPartial.Authority);
            _host = uri.Host;
            _domain = _host.StartsWith("vault.", StringComparison.OrdinalIgnoreCase) ? _host["vault.".Length..] : _host;
            Capabilities = capabilities;
        }

        public TargetCapabilities Capabilities { get; }
        public bool IsSelfHost => Capabilities.InstallType == InstallType.SelfHost;
        public bool IsProd => Capabilities.IsProd;
        public string RegionName => Capabilities.Region.ToString();

        public string Vault => _base;
        public string VaultHost => _host;
        public string Api => PathUrl("api");
        public string Identity => PathUrl("identity");
        public string Sso => IsSelfHost ? PathUrl("sso") : $"https://sso.{_domain}";
        public string Seeder => IsSelfHost ? PathUrl("seeder") : $"https://seederapi.{_domain}";
        public string Admin => CloudSubdomain("admin");
        public string Billing => CloudSubdomain("billing");
        public string Notifications => CloudSubdomain("notifications");

        private string PathUrl(string segment) => $"{_base}/{segment}";
        private string CloudSubdomain(string subdomain) => $"https://{subdomain}.{_domain}/";
    }
}
