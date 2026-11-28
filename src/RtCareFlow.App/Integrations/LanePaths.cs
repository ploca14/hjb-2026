namespace RtCareFlow.App.Integrations;

/// <summary>
/// Resolves relative folder/file settings (Intake:Folder, Aria:BatchFolder, Dashboard:PatientActivityPath) against the
/// repository root when running from a checkout (the folder with RtCareFlow.sln), else against the working directory.
/// `dotnet run` uses the project folder as working directory; this keeps ./data and ./07-rt-careflow at the repo root.
/// </summary>
public static class LanePaths
{
    private static readonly Lazy<string> Root = new(() =>
    {
        for (var dir = new DirectoryInfo(Directory.GetCurrentDirectory()); dir is not null; dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "RtCareFlow.sln"))) return dir.FullName;
        }
        return Directory.GetCurrentDirectory();
    });

    public static string Resolve(string path) => Path.IsPathRooted(path) ? path : Path.GetFullPath(Path.Combine(Root.Value, path));
}
