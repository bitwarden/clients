using System;
using System.IO;
using System.Linq;
using System.Reflection;
using Bitwarden.Core.Enums;
using NUnit.Framework;

namespace Bitwarden.Core.Utilities
{
    public class DirectoryHelper
    {
        private readonly DirectoryInfo _directory;

        private DirectoryHelper(string relativePath)
        {
            _directory = GetDirectory(relativePath);
        }

        private DirectoryHelper(DirectoryInfo directory)
        {
            _directory = directory;
        }

        // Directories for files that are used during runtime
        public static DirectoryHelper SetupDataDirectory => new(Path.Combine("TestData", "SetupData"));
        public static DirectoryHelper ArtifactsDirectory => new(Path.Combine("TestData", "Artifacts"));
        public static DirectoryHelper BuildsDirectory => new("Builds");

        // Directories for files that are produced from code during runtime
        public static DirectoryHelper GeneratedFilesDirectory => new("GeneratedFiles");
        public static DirectoryHelper OutputDirectory => new("Output");
        public static DirectoryHelper DownloadsDirectory => new("Downloads");
        public static DirectoryHelper ScreenRecordingsDirectory => new("ScreenRecordings");
        public static DirectoryHelper StorageDirectory => new("StorageData");

        public DirectoryInfo Get() => _directory;

        public FileInfo[] GetAllFiles() => _directory.GetFiles();

        public string GetFilePath(string fileName)
        {
            if (!_directory.Exists)
            {
                throw new DirectoryNotFoundException($"Directory '{_directory.FullName}' not found.");
            }

            var file = _directory.GetFiles().FirstOrDefault(f => f.Name.Contains(fileName));
            return file?.FullName ?? throw new FileNotFoundException($"File '{fileName}' not found in '{_directory.FullName}'.");
        }

        public bool FileExists(string fileName)
        {
            return _directory.Exists && _directory.GetFiles().Any(f => f.Name.Contains(fileName));
        }

        public string WaitForFile(string fileName, int timeoutSeconds = 30)
        {
            var startTime = DateTime.Now;
            var timeout = TimeSpan.FromSeconds(timeoutSeconds);

            while (DateTime.Now - startTime < timeout)
            {
                if (FileExists(fileName))
                {
                    return GetFilePath(fileName);
                }
                System.Threading.Thread.Sleep(250);
            }

            throw new TimeoutException(
                $"File '{fileName}' did not appear in directory '{_directory.FullName}' within {timeoutSeconds} seconds."
            );
        }

        public void DeleteFile(string fileName)
        {
            try
            {
                var filePath = GetFilePath(fileName);
                File.Delete(filePath);
            }
            catch (FileNotFoundException)
            {
                Console.WriteLine($"File '{fileName}' not found, nothing to delete.");
            }
        }

        public DirectoryHelper SubDirectory()
        {
            var testId = TestContext.CurrentContext.Test.Properties.Get("Description")?.ToString() ?? "unknown";
            var subDirectoryPath = Path.Combine(_directory.FullName, testId);
            Directory.CreateDirectory(subDirectoryPath);
            return new DirectoryHelper(new DirectoryInfo(subDirectoryPath));
        }

        private static DirectoryInfo GetDirectory(string relativePath)
        {
            var basePath = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)
                           ?? throw new InvalidOperationException("Could not determine assembly location.");
            var path = Path.Combine(basePath, relativePath);
            return new DirectoryInfo(path);
        }
    }
}
