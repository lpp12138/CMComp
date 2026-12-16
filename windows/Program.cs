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

    LinkWindow? reader;
    async void OpenLink(string link)
    {
        if (!Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")) return;
        // Keep account setup and downloads in the existing browser session.
        if (new[] { "circle.ms", "google.com", "sheets.new", "github.com" }
            .Any(domain => uri.Host == domain || uri.Host.EndsWith("." + domain, StringComparison.OrdinalIgnoreCase)))
        {
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception ex) { MessageBox.Show(this, ex.Message, "CMComp"); }
            return;
        }
        await Task.Yield();
        if (IsDisposed) return;
        if (reader == null || reader.IsDisposed) reader = new LinkWindow(this, environment);
        reader.Open(uri);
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
            if (request == null || request.slot is not ("list" or "work" or "companies")) return;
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
        {
            try { client.CoreWebView2.PostWebMessageAsJson(response); }
            catch (Exception ex) { Debug.WriteLine(ex); }
        }
    }
}

internal sealed record Call(string id, string slot, string? url, bool show, JsonElement input);

// Dedicated WebView2, with no CMComp host mapping or app message handler.
internal sealed class LinkWindow : Form
{
    readonly WebView2 page = new() { Dock = DockStyle.Fill };
    readonly CoreWebView2Environment environment;
    readonly ToolStrip tools = new() { GripStyle = ToolStripGripStyle.Hidden };
    readonly ToolStripButton back = new("←") { Enabled = false };
    readonly ToolStripButton forward = new("→") { Enabled = false };
    bool initializing;
    Uri? latest;

    public LinkWindow(Form owner, CoreWebView2Environment environment)
    {
        this.environment = environment;
        Owner = owner;
        Icon = owner.Icon;
        StartPosition = FormStartPosition.CenterParent;
        ClientSize = new Size(860, 800);
        MinimumSize = new Size(380, 440);
        back.Click += (_, _) => page.GoBack();
        forward.Click += (_, _) => page.GoForward();
        tools.Items.Add(back);
        tools.Items.Add(forward);
        tools.Items.Add("↻", null, (_, _) => page.CoreWebView2?.Reload());
        tools.Items.Add("⧉", null, (_, _) => {
            if (page.Source != null) Clipboard.SetText(page.Source.AbsoluteUri);
        });
        Controls.Add(page);
        Controls.Add(tools);
    }

    public async void Open(Uri uri)
    {
        latest = uri;
        Text = uri.Host + " · CMComp";
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        if (initializing) return;
        try
        {
            if (page.CoreWebView2 == null)
            {
                initializing = true;
                await page.EnsureCoreWebView2Async(environment);
                if (IsDisposed || page.CoreWebView2 is not { } core) return;
                core.HistoryChanged += (_, _) => {
                    back.Enabled = core.CanGoBack;
                    forward.Enabled = core.CanGoForward;
                };
                core.SourceChanged += (_, _) => {
                    if (Uri.TryCreate(core.Source, UriKind.Absolute, out var source))
                        Text = source.Host + " · CMComp";
                };
                core.NewWindowRequested += (_, e) => {
                    e.Handled = true;
                    if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var next) && next.Scheme is "https" or "http")
                        core.Navigate(next.AbsoluteUri);
                };
            }
            page.CoreWebView2?.Navigate(latest.AbsoluteUri);
        }
        catch (Exception ex)
        {
            if (!IsDisposed) MessageBox.Show(this, ex.Message, "CMComp · WebView2");
        }
        finally { initializing = false; }
    }
}
