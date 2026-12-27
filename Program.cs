using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.VisualBasic.ApplicationServices;

namespace Songjian;

internal sealed class Program : WindowsFormsApplicationBase
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        try { new Program().Run(args); }
        catch (Exception ex) { MessageBox.Show(ex.Message, "无法启动松笺", MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }

    Program()
    {
        IsSingleInstance = true;
        StartupNextInstance += (_, e) => {
            e.BringToForeground = true;
            if (MainForm?.WindowState == FormWindowState.Minimized) MainForm.WindowState = FormWindowState.Normal;
        };
    }

    protected override void OnCreateMainForm()
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Songjian");
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
#if DEBUG
        var test = Environment.GetEnvironmentVariable("SONGJIAN_TEST_DIR");
        if (!string.IsNullOrWhiteSpace(test))
        {
            data = Path.Combine(test, "data");
            desktop = Path.Combine(test, "desktop");
        }
#endif
        MainForm = new MainWindow(data, desktop);
    }
}

internal sealed class MainWindow : Form
{
    const string Origin = "https://songjian.invalid/";
    readonly WebView2 view = new() { Dock = DockStyle.Fill, AllowExternalDrop = false, DefaultBackgroundColor = Color.FromArgb(250,250,247) };
    readonly Storage storage;
    readonly string data, desktop;
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    bool ready, closing, safe;
    int posted;
    public MainWindow(string data, string desktop)
    {
        this.desktop = desktop;
        this.data = data;
        storage = new Storage(desktop, data);
        Text = "松笺";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = view.DefaultBackgroundColor;
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        int Dip(int n) => n * DeviceDpi / 96;
        MinimumSize = new Size(Math.Min(area.Width, Dip(735)), Math.Min(area.Height, Dip(515)));
        ClientSize = new Size(Math.Min(Dip(1290), (int)(area.Width * .92)), Math.Min(Dip(840), (int)(area.Height * .86)));
        Controls.Add(view);
        Shown += Loaded;
        FormClosing += OnClosingRequest;
        Deactivate += (_, _) => { if (ready && !closing) Send(new { type = "flush" }); };
        Activated += (_, _) => { if (ready && !closing) Send(new { type = "activated" }); };
    }

    async void Loaded(object? sender, EventArgs e)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data,"WebView"));
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            var settings = core.Settings;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsZoomControlEnabled = false;
            settings.IsPinchZoomEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.AreHostObjectsAllowed = false;
            core.SetVirtualHostNameToFolderMapping("songjian.invalid", Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, args) => args.Cancel = ready || args.Uri != Origin + "index.html";
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, args) => args.Cancel = true;
            core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;
            core.WebMessageReceived += Received;
            core.ProcessFailed += (_, args) =>
            {
                if (args.ProcessFailedKind is CoreWebView2ProcessFailedKind.BrowserProcessExited or CoreWebView2ProcessFailedKind.RenderProcessExited && !safe && !IsDisposed)
                {
                    ready = false;
                    MessageBox.Show(this, "网页进程已退出。请重新打开松笺，检查最近的笔记和本地草稿。", "松笺");
                    Close();
                }
            };
            core.Navigate(Origin + "index.html");
        }
        catch (Exception ex)
        {
            if (!IsDisposed) MessageBox.Show(this, "无法载入编辑器，请检查 WebView2 运行时。\n" + ex.Message, "松笺");
            safe = true;
            Close();
        }
    }

    void Send(object value)
    {
        if (!IsDisposed && !view.IsDisposed && view.CoreWebView2 != null)
            view.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(value, Json));
    }

    async void OnClosingRequest(object? sender, FormClosingEventArgs e)
    {
        if (safe || !ready) return;
        e.Cancel = true;
        if (closing) return;
        closing = true;
        var batch = ++posted;
        try { Send(new {type = "close"}); } catch { }
        await Task.Delay(12000);
        if (!IsDisposed && closing && batch == posted)
        {
            closing = false;
            if (MessageBox.Show(this, "编辑器仍未确认保存。强制关闭可能会丢失最近输入，仍要关闭吗？", "松笺", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
            {
                safe = true;
                Close();
            }
        }
    }

    async void Received(object? sender, CoreWebView2WebMessageReceivedEventArgs ev)
    {
        if (ev.Source != Origin + "index.html") return;
        int seq = 0;
        try
        {
            using var request = JsonDocument.Parse(ev.WebMessageAsJson);
            var root = request.RootElement;
            var op = root.GetProperty("op").GetString()!;
            if (op == "closed" || op == "stay")
            {
                if (op == "closed" && closing) { safe = true; BeginInvoke(Close); }
                closing = false;
                return;
            }
            seq = root.GetProperty("seq").GetInt32();
            var args = root.GetProperty("args");
            object? result;
            switch (op)
            {
                case "ready":
                    ready = true;
                    result = new { desktop };
                    break;
                case "show":
                    var id = args.GetProperty("id").GetString() ?? "";
                    var start = new ProcessStartInfo("explorer.exe") { UseShellExecute = false };
                    start.Arguments = id == "" ? $"\"{desktop}\"" : $"/select,\"{storage.GetPath(id)}\"";
                    Process.Start(start);
                    result = true;
                    break;
                case "import":
                    result = Import();
                    break;
                case "list": case "save": case "star": case "trash": case "restore": case "purge":
                    result = await Task.Run(() => storage.Handle(op, args));
                    break;
                default: throw new InvalidOperationException("未知命令。");
            }
            Send(new { seq, result });
        }
        catch (Exception ex)
        {
            if (!IsDisposed) Send(new { seq, error = ex.Message });
        }
    }

    object? Import()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "以副本导入 TXT 到桌面", Filter = "Unicode 文本文件 (*.txt)|*.txt",
            InitialDirectory = desktop, RestoreDirectory = true, CheckFileExists = true
        };
        if (dialog.ShowDialog(this) != DialogResult.OK) return null;
        if (!string.Equals(Path.GetExtension(dialog.FileName), ".txt", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("请选择 TXT 格式的文本文件。");
        using var file = File.OpenRead(dialog.FileName);
        if (file.Length > 16*1024*1024) throw new InvalidOperationException("请选择 16 MB 以内的 TXT 文件。");
        var bytes = new byte[file.Length];
        file.ReadExactly(bytes);
        try
        {
            ReadOnlySpan<byte> b = bytes;
            string body;
            if (b.StartsWith(new byte[] {0xff,0xfe})) body = new UnicodeEncoding(false,true,true).GetString(b[2..]);
            else if (b.StartsWith(new byte[] {0xfe,0xff})) body = new UnicodeEncoding(true,true,true).GetString(b[2..]);
            else body = new UTF8Encoding(false,true).GetString(b.StartsWith(Encoding.UTF8.Preamble) ? b[3..] : b);
            if (body.Contains('\0')) throw new DecoderFallbackException();
            string title = Path.GetFileNameWithoutExtension(dialog.FileName);
            if (title.Length > 120) title = title[..(char.IsHighSurrogate(title[119]) ? 119 : 120)];
            return new { title, body = body.ReplaceLineEndings("\n") };
        }
        catch (DecoderFallbackException)
        {
            throw new InvalidOperationException("无法识别文本编码。请用 UTF-8 或带 BOM 的 UTF-16 保存 TXT 后再导入。");
        }
    }
}
