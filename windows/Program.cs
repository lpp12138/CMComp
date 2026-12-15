using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CMComp;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainWindow());
    }
}

internal sealed class MainWindow : Form
{
    const string Host = "cmcomp.local";
    readonly WebView2 client = new() { Dock = DockStyle.Fill };
    readonly Dictionary<string, CatalogWindow> readers = new();
    CoreWebView2Environment environment = null!;

    public MainWindow()
    {
        Text = "CMComp";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize = new Size(1280, 840);
        MinimumSize = new Size(440, 500);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(client);
        Shown += Initialize;
    }

    static bool Local(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == "https" && uri.Host == Host && uri.IsDefaultPort;

    static void OpenLink(string link)
    {
        if (Uri.TryCreate(link, UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http")
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
    }

    async void Initialize(object? sender, EventArgs args)
    {
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "CMComp", "WebView2");
            environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await client.EnsureCoreWebView2Async(environment);
            var core = client.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host, Path.Combine(AppContext.BaseDirectory, "wwwroot"),
                CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, e) =>
            {
                if (Local(e.Uri)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) OpenLink(e.Uri);
            };
            core.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                OpenLink(e.Uri);
            };
            core.WebMessageReceived += Receive;
            core.Navigate($"https://{Host}/index.html");
        }
        catch (Exception ex)
        {
            if (IsDisposed) return;
            var directory = Directory.CreateDirectory(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CMComp"));
            File.WriteAllText(Path.Combine(directory.FullName, "startup.log"), ex.ToString());
            MessageBox.Show(this, ex.Message, "CMComp · WebView2", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    async void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!Local(e.Source)) return;
        string? id = null;
        string response;
        try
        {
            var request = JsonSerializer.Deserialize<Call>(e.WebMessageAsJson);
            if (request == null || request.slot is not ("list" or "work")) return;
            id = request.id;
            // Leave the WebView2 callback before creating a new controller.
            await Task.Yield();
            if (IsDisposed) return;
            if (!readers.TryGetValue(request.slot, out var page) && request.url != null)
            {
                page = new CatalogWindow(this, environment);
                readers.Add(request.slot, page);
                page.FormClosed += (_, _) => readers.Remove(request.slot);
            }
            object result = page == null ? new { status = "idle" } : await page.Read(request);
            response = JsonSerializer.Serialize(new { id, result });
        }
        catch (Exception ex)
        {
            response = JsonSerializer.Serialize(new { id, error = ex.Message });
        }
        if (!IsDisposed && client.CoreWebView2 != null)
            client.CoreWebView2.PostWebMessageAsJson(response);
    }
}

internal sealed record Call(string id, string slot, string? url, bool show, string script);
