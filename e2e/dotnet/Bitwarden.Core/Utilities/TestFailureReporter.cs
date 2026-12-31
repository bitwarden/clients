using System;
using System.Globalization;
using System.IO;
using NUnit.Framework;
using NUnit.Framework.Interfaces;

namespace Bitwarden.Core.Utilities
{
    public class TestFailureReporter
    {
        private const int _stalenessThresholdDays = 15;
        private static readonly object _reportLock = new();

        private readonly string _name = "FailureReport.html";
        private readonly string _testName;
        private readonly string _testId;
        private readonly string _knownBug;
        private readonly string _addedDate;
        private readonly bool _hasBadDate;

        private TestFailureReporter()
        {
            var context = TestContext.CurrentContext.Test;
            _testName = context.Name;
            _testId = context.Properties.Get("Description")?.ToString() ?? "-";
            _knownBug = context.Properties.Get("KnownBug")?.ToString() ?? "-";
            _addedDate = context.Properties.Get("AddedDate")?.ToString() ?? "";
            _hasBadDate = !string.IsNullOrEmpty(_addedDate)
                  && !DateTime.TryParseExact(_addedDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
        }

        public static TestFailureReporter Instance => new();

        /// <summary>
        /// Evaluates the current test and writes to the Failure Report.
        /// - Test passed + [KnownBug]: logs "may be fixed" to TestContext.Progress.
        /// - Test passed + no [KnownBug]: no-op.
        /// - Test failed: writes to HTML Failure Report. Stale [KnownBug] entries get red styling
        ///   and a staleness message in TestContext.Progress.
        /// </summary>
        public void Evaluate(string reportLocation)
        {
            if (TestContext.CurrentContext.Result.Outcome.Status == TestStatus.Passed)
            {
                if (_knownBug != "-")
                {
                    TestContext.Progress.WriteLine($"[KnownBug] {_knownBug} may be fixed — this test passed. Verify the fix and remove [KnownBug] if confirmed.");
                }
                return;
            }

            var daysOpen = _knownBug != "-" ? DaysOpen() : 0;
            var isStale = _knownBug != "-" && daysOpen > _stalenessThresholdDays;

            // Output directory may not exist yet on a fresh run or a project's first failure
            Directory.CreateDirectory(reportLocation);

            var fileLocation = Path.Combine(reportLocation, _name);
            lock (_reportLock)
            {
                OpenFile(fileLocation);
                WriteToFile(fileLocation, isStale: isStale, daysOpen: daysOpen, hasBadDate: _hasBadDate);
            }

            if (isStale)
            {
                TestContext.Progress.WriteLine($"[KnownBug] {_knownBug} has been open for {daysOpen} days (threshold: {_stalenessThresholdDays}). Re-evaluate or escalate.");
            }
        }

        private int DaysOpen()
        {
            if (string.IsNullOrEmpty(_addedDate) || !DateTime.TryParseExact(_addedDate, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                return 0;

            return (int)(DateTime.UtcNow.Date - parsed.Date).TotalDays;
        }

        private void OpenFile(string filePath)
        {
            if (!File.Exists(filePath))
            {
                using var writer = new StreamWriter(filePath);
                writer.WriteLine("<!DOCTYPE html>");
                writer.WriteLine("<html>");
                writer.WriteLine("<head>");
                writer.WriteLine("    <meta charset=\"UTF-8\">");
                writer.WriteLine("    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">");
                writer.WriteLine("</head>");
                writer.WriteLine("<body style=\"font-family: Arial, sans-serif; margin: 16px; background-color: #f9f9f9;\">");
                writer.WriteLine("    <h1 style=\"color: #333; font-size: 14px; margin-bottom: 5px;\">❌ Failure Report</h1>");
            }
        }

        private void WriteToFile(string filePath, bool isStale, int daysOpen, bool hasBadDate)
        {
            var bgColor = isStale ? "#fde8e8" : "#fff3cd";
            var borderColor = isStale ? "#dc3545" : "#ffc107";
            var headingColor = isStale ? "#842029" : "#856404";
            var staleLabel = isStale ? $" <span style=\"color:#dc3545;\">({daysOpen} days old — please re-evaluate)</span>" : "";

            using var writer = File.AppendText(filePath);
            writer.WriteLine($"    <div style=\"background-color: {bgColor}; border-left: 4px solid {borderColor}; padding: 10px; margin-bottom: 10px; border-radius: 4px;\">");
            writer.WriteLine($"        <h3 style=\"margin: 0 0 10px 0; color: {headingColor}; font-size: 12px;\">{_testName}</h3>");
            writer.WriteLine($"        <p style=\"margin: 3px 0; font-size: 11px; color: #333;\"><strong>🔢 Test ID:</strong> {_testId}</p>");
            writer.WriteLine($"        <p style=\"margin: 3px 0; font-size: 11px; color: #333;\"><strong>🔗 Test Link:</strong> <a href=\"/repositories/1?case_id={_testId}\" target=\"_blank\" style=\"color: #0066cc; text-decoration: none;\">View in Testmo</a></p>");
            writer.WriteLine($"        <p style=\"margin: 3px 0; font-size: 11px; color: #333;\"><strong>⚠️ Known Bug:</strong> {_knownBug}{staleLabel}</p>");
            if (hasBadDate)
            {
                writer.WriteLine($"        <p style=\"margin: 3px 0; font-size: 11px; color: #dc3545;\"><strong>⚠️ Invalid Date Format:</strong>\"{_addedDate}\" — expected yyyy-MM-dd</p>");
            }
            writer.WriteLine("    </div>");
        }
    }
}
