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
    readonly SplitContainer split = new()
    {
        Dock = DockStyle.Fill, FixedPanel = FixedPanel.Panel2, Panel2Collapsed = true,
        SplitterWidth = 6, TabStop = false
    };
    readonly Dictionary<string, CatalogWindow> readers = new();
    CoreWebView2Environment environment = null!;

    public MainWindow()
    {
        Text = "CMComp";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize = new Size(1280, 840);
        MinimumSize = new Size(440, 500);
        StartPosition = FormStartPosition.CenterScreen;
        split.Panel1.Controls.Add(client);
        Controls.Add(split);
        split.SizeChanged += (_, _) => LayoutReader();
        split.SplitterMoved += (_, _) =>
        {
            if (layingOut || reader == null || split.Panel1Collapsed || split.Panel2Collapsed) return;
            preferredWidth = Math.Max(360, split.Panel2.Width * 96 / DeviceDpi);
            LayoutReader();
        };
        Shown += Initialize;
    }

    static bool Local(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == "https" && uri.Host == Host && uri.IsDefaultPort;

    LinkPanel? reader;
    int preferredWidth = 520;
    bool layingOut;

    void LayoutReader()
    {
        if (reader == null || layingOut) return;
        layingOut = true;
        try
        {
            int available = split.ClientSize.Width - split.SplitterWidth;
            int min = LogicalToDeviceUnits(360);
            bool compact = available < min * 2;
            // Keep both WebViews mounted when the window crosses the breakpoint.
            split.Panel2Collapsed = false;
            split.Panel1Collapsed = compact;
            if (compact) return;
            // PanelMinSize also limits the container itself, preventing compact mode.
            int width = Math.Clamp(LogicalToDeviceUnits(preferredWidth), min, available - min);
            split.SplitterDistance = available - width;
        }
        finally { layingOut = false; }
    }

    void CloseReader()
    {
        if (reader == null) return;
        var closing = reader;
        reader = null;
        split.Panel1Collapsed = false;
        split.Panel2Collapsed = true;
        closing.Dispose();
        client.Focus();
    }

    async void OpenLink(string link)
    {
        if (!Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")) return;
        await Task.Yield();
        if (IsDisposed) return;
        if (reader == null)
        {
            reader = new LinkPanel(environment, CloseReader);
            split.Panel2.Controls.Add(reader);
            LayoutReader();
        }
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
            try
            {
                var directory = Directory.CreateDirectory(Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CMComp"));
                File.WriteAllText(Path.Combine(directory.FullName, "startup.log"), ex.ToString());
            }
            catch (Exception logError) { Debug.WriteLine(logError); }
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
            if (request == null || request.slot is not ("list" or "work" or "detail" or "artwork" or "companies" or "chat")) return;
            id = request.id;
            // Leave the WebView2 callback before creating a new controller.
            await Task.Yield();
            if (IsDisposed) return;
            if ((request.slot is "list" or "work" or "detail" or "artwork") && request.input.TryGetProperty("action", out var action)
                && action.GetString() == "cancel")
            {
                if (readers.TryGetValue(request.slot, out var current)) current.Cancel(request.id);
                return;
            }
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
internal sealed class LinkPanel : Panel
{
    readonly WebView2 page = new() { Dock = DockStyle.Fill };
    readonly CoreWebView2Environment environment;
    readonly ToolStrip tools = new() { GripStyle = ToolStripGripStyle.Hidden };
    readonly ToolStripButton back = new("←") { Enabled = false };
    readonly ToolStripButton forward = new("→") { Enabled = false };
    bool initializing;
    Uri? latest;
    readonly ToolStripLabel host = new() { AutoSize = false, TextAlign = ContentAlignment.MiddleLeft };

    public LinkPanel(CoreWebView2Environment environment, Action close)
    {
        this.environment = environment;
        Dock = DockStyle.Fill;
        back.ToolTipText = "返回";
        forward.ToolTipText = "前进";
        back.Click += (_, _) => page.GoBack();
        forward.Click += (_, _) => page.GoForward();
        tools.Items.Add(back);
        tools.Items.Add(forward);
        tools.Items.Add("↻", null, (_, _) => page.CoreWebView2?.Reload()).ToolTipText = "刷新";
        tools.Items.Add("⧉", null, (_, _) => {
            if (latest != null) Clipboard.SetText(latest.AbsoluteUri);
        }).ToolTipText = "复制链接";
        tools.Items.Add("关闭", null, (_, _) => BeginInvoke(close)).Alignment = ToolStripItemAlignment.Right;
        tools.Items.Add(host);
        tools.SizeChanged += (_, _) => {
            int used = tools.Items.Cast<ToolStripItem>().Where(item => item != host)
                .Sum(item => item.Width + item.Margin.Horizontal);
            host.Width = Math.Max(0, tools.DisplayRectangle.Width - used - host.Margin.Horizontal - 4);
        };
        Controls.Add(page);
        Controls.Add(tools);
    }

    void SetAddress(Uri uri)
    {
        latest = uri;
        host.Text = uri.Host;
        host.ToolTipText = uri.AbsoluteUri;
    }

    public async void Open(Uri uri)
    {
        SetAddress(uri);
        if (initializing) return;
        try
        {
            if (page.CoreWebView2 == null)
            {
                initializing = true;
                await page.EnsureCoreWebView2Async(environment);
                if (IsDisposed || page.CoreWebView2 is not { } core) return;
                core.NavigationStarting += (_, e) => {
                    e.Cancel = !Uri.TryCreate(e.Uri, UriKind.Absolute, out var target)
                        || target.Scheme is not ("https" or "http");
                };
                core.HistoryChanged += (_, _) => {
                    back.Enabled = core.CanGoBack;
                    forward.Enabled = core.CanGoForward;
                };
                core.SourceChanged += (_, _) => {
                    if (Uri.TryCreate(core.Source, UriKind.Absolute, out var source) && source.Scheme is "https" or "http")
                        SetAddress(source);
                };
                core.NewWindowRequested += (_, e) => {
                    e.Handled = true;
                    if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var next) && next.Scheme is "https" or "http")
                        core.Navigate(next.AbsoluteUri);
                };
            }
            page.CoreWebView2?.Navigate(latest!.AbsoluteUri);
        }
        catch (Exception ex)
        {
            if (!IsDisposed) MessageBox.Show(this, ex.Message, "CMComp · WebView2");
        }
        finally { initializing = false; }
    }
}
