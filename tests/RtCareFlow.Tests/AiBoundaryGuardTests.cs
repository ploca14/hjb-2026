using System.Diagnostics;

namespace RtCareFlow.Tests;

/// <summary>
/// Runs tools/guards/check-ai-boundary.mjs so `dotnet test` fails when the AI feature leaks into the core
/// (or an API key lands in the repo). Rules: AGENTS.md § "AI features (demo-only, isolated)".
/// Protected file: agents must not edit it; ask a human.
/// </summary>
public class AiBoundaryGuardTests
{
    [Fact]
    public void AiFeatureStaysIsolatedAndNoKeysAreCommitted()
    {
        var root = FindRepoRoot();
        var script = Path.Combine(root, "tools", "guards", "check-ai-boundary.mjs");
        Assert.True(File.Exists(script), $"Guard script missing: {script}");

        var psi = new ProcessStartInfo("node", $"\"{script}\"")
        {
            WorkingDirectory = root,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        using var process = Process.Start(psi)
            ?? throw new InvalidOperationException("Could not start node. Node.js is required to run the AI boundary guard.");
        var output = process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd();
        process.WaitForExit(60_000);

        Assert.True(process.ExitCode == 0, output);
    }

    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "RtCareFlow.sln")))
            dir = dir.Parent;
        return dir?.FullName ?? throw new InvalidOperationException("RtCareFlow.sln not found above the test output folder.");
    }
}
