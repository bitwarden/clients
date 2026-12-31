using System;
using Bitwarden.Core.Enums;
using NUnit.Framework;

namespace Bitwarden.Core.Attributes
{
    [AttributeUsage(AttributeTargets.Method, AllowMultiple = true, Inherited = true)]
    public class TeamAttribute : CategoryAttribute
    {
        public TeamAttribute(Team team)
            : base(team.ToString())
        {
        }
    }
}
