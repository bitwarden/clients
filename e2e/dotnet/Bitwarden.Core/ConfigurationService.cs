using System;
using System.IO;
using System.Reflection;
using Microsoft.Extensions.Configuration;

namespace Bitwarden.Core
{
    public sealed class ConfigurationService
    {
        private static readonly IConfigurationRoot _root;

        static ConfigurationService()
        {
            _root = BuildConfiguration(RunEnvironment.SecretsProjectId);
        }

        public static TSection GetSection<TSection>() where TSection : class, new()
        {
            var sectionName = typeof(TSection).Name;
            return _root.GetSection(sectionName).Get<TSection>() ?? new TSection();
        }

        /// <summary>
        /// Gets a configuration value by its full path (e.g., "MobileSettings:ExecutionSettings:RunningOnSimulatedDevice").
        /// </summary>
        /// <param name="key">The configuration key path using colon-separated sections.</param>
        /// <returns>The configuration value as a string, or null if not found.</returns>
        public static string GetValue(string key)
        {
            return _root[key];
        }

        private static IConfigurationRoot BuildConfiguration(Guid? environmentSecretsProjectId)
        {
            var builder = new ConfigurationBuilder();
            var configurationsDirectory = Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location), "Configurations");

            var baseSettingsFile = GetSettingsFromDirectory("ConfigurationSettings.Base.json", configurationsDirectory);
            var projectSettingsFile = GetSettingsFromDirectory("ConfigurationSettings.json", configurationsDirectory);

            BwsSecretsLoader.Load(environmentSecretsProjectId);

            builder.AddJsonFile(baseSettingsFile); // shared defaults
            builder.AddJsonFile(projectSettingsFile); // per-project overlay
            builder.AddEnvironmentVariables(); // environment variables + secrets override
            return builder.Build();
        }

        private static string GetSettingsFromDirectory(string fileName, string directory)
        {
            if (!Directory.Exists(directory))
            {
                throw new DirectoryNotFoundException($"Unable to find {directory} in the bin folder.");
            }

            var path = Path.Combine(directory, fileName);
            if (!File.Exists(path))
            {
                throw new FileNotFoundException($"Unable to find {fileName} in directory: {directory}.");
            }

            return path;
        }
    }
}
