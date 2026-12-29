using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CMComp;

// One persistent directory and one background reader share the same profile.
// Only an explicit sign-in can raise a window. Closing it cancels the watch.
internal sealed class CatalogWindow : Form
{
    const string Origin = "https://webcatalog.circle.ms";
    static string? readerSource;
    readonly WebView2 view = new() { Dock = DockStyle.Fill };
    readonly CoreWebView2Environment environment;
    TaskCompletionSource<JsonElement>? pending;
    Call? request;
    ulong? navigation;
    bool loading;
    bool evaluating;

    public CatalogWindow(Form owner, CoreWebView2Environment environment)
    {
        this.environment = environment;
        Owner = owner;
        Icon = owner.Icon;
        Text = "Circle.ms · CMComp";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1024, 760);
        Controls.Add(view);
        // The background controller needs a real HWND and viewport too.
        _ = Handle;
        _ = view.Handle;
        FormClosed += (_, _) => Status("idle");
    }

    static bool Official(string url) => url.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase);
    void Status(string status) => pending?.TrySetResult(JsonSerializer.SerializeToElement(new { status }));

    async Task Initialize()
    {
        await view.EnsureCoreWebView2Async(environment);
        var core = view.CoreWebView2;
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            if (!Visible || !e.IsUserInitiated || !Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri)
                || uri.Scheme != Uri.UriSchemeHttps) return;
            // Leave the WebView2 callback before creating another controller.
            BeginInvoke(() =>
            {
                if (IsDisposed || !Visible) return;
                var window = new Form
                {
                    Text = "CMComp",
                    Icon = Icon,
                    StartPosition = FormStartPosition.CenterParent,
                    ClientSize = ClientSize
                };
                var reader = new LinkPanel(environment, window.Close);
                window.Controls.Add(reader);
                window.Show(this);
                reader.Open(uri);
            });
        };
        core.NavigationStarting += (_, e) =>
        {
            if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var target) || target.Scheme is not ("https" or "http"))
            {
                e.Cancel = true;
                return;
            }
            navigation = e.NavigationId;
            loading = true;
            // A login redirect may interrupt a watch. Never replay an edit.
            if (evaluating) Status("login");
        };
        core.NavigationCompleted += (_, e) =>
        {
            if (navigation != e.NavigationId) return;
            loading = false;
            if (e.HttpStatusCode == 429) Status("limited");
            else if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) Status("login");
            else if (!e.IsSuccess) pending?.TrySetException(new Exception(e.WebErrorStatus.ToString()));
            else Evaluate();
        };
        core.WebMessageReceived += (_, e) =>
        {
            if (!Official(e.Source) || !evaluating || pending == null) return;
            try
            {
                using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                var data = doc.RootElement;
                if (data.ValueKind == JsonValueKind.Object && data.TryGetProperty("id", out var id)
                    && id.ValueKind == JsonValueKind.String && id.GetString() == request?.id
                    && data.TryGetProperty("result", out var value))
                    pending.TrySetResult(value.Clone());
            }
            catch (JsonException) { /* Unrelated site message. */ }
        };
    }

    async void Evaluate()
    {
        var task = pending;
        if (task == null || task.Task.IsCompleted || evaluating || request == null) return;
        var core = view.CoreWebView2;
        if (!Official(core.Source)) { Status("login"); return; }
        evaluating = true;
        try
        {
            var id = JsonSerializer.Serialize(request.id);
            readerSource ??= File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "wwwroot", "catalog-reader.js"));
            var code = $$"""
                (() => {
                  if (location.origin !== '{{Origin}}') return false;
                  const send = result => window.chrome.webview.postMessage({id:{{id}}, result});
                  (async () => {
                    const input = {{JsonSerializer.Serialize(request.input)}};
                    {{readerSource}}
                  })().then(send, error => send({error:String(error?.message || error)}));
                  return true;
                })()
                """;
            if (await core.ExecuteScriptAsync(code) != "true")
                task.TrySetException(new Exception("无法读取官网，请确认目录已加载"));
        }
        catch (Exception ex) { task.TrySetException(ex); }
    }

    public void Cancel(string id)
    {
        if (Visible || request == null || request.id != id) return;
        bool work = request.slot is "work" or "detail" or "artwork";
        if (work && (!request.input.TryGetProperty("action", out var action)
            || action.GetString() is not ("mapCuts" or "tiles"))) return;
        Status("idle");
        if (work || loading) Close();
    }

    public async Task<JsonElement> Read(Call call)
    {
        if (pending != null) throw new InvalidOperationException("正在读取网页，请稍后再试");
        if (call.url != null && !Official(call.url)) throw new ArgumentException("Circle.ms URL");
        int seconds = call.input.TryGetProperty("connectionSeconds", out var duration)
            && duration.ValueKind == JsonValueKind.Number && duration.TryGetInt32(out var requested)
            ? Math.Clamp(requested, 5, 120) : 60;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
        pending = new(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            request = call;
            if (view.CoreWebView2 == null) await Initialize().WaitAsync(timeout.Token);
            if (pending.Task.IsCompleted) return await pending.Task;
            if (call.url != null)
            {
                navigation = null;
                view.CoreWebView2!.Navigate(call.url);
            }
            else if (loading) Status("login");
            else Evaluate();
            var result = await pending.Task.WaitAsync(timeout.Token);
            if (IsDisposed || result.ValueKind != JsonValueKind.Object || !result.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.String) return result;
            if (status.GetString() == "login" && call.show && !Visible)
            {
                Show();
                view.Focus();
            }
            else if (status.GetString() == "ready" && Visible) Hide();
            return result;
        }
        catch (OperationCanceledException)
        {
            Close();
            throw new TimeoutException("官网加载超时，请在目录窗口查看");
        }
        finally
        {
            request = null;
            pending = null;
            evaluating = false;
        }
    }
}
