using System.Text;
using System.Text.Json;
using Songjian;

var sandbox = Directory.CreateTempSubdirectory("songjian-storage-tests-");
var desktop = Path.Combine(sandbox.FullName, "Desktop");
var data = Path.Combine(sandbox.FullName, "AppData");
var storage = new Storage(desktop, data);
var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
var passed = 0;

JsonElement Call(string op, object args) =>
    JsonSerializer.SerializeToElement(storage.Handle(op, JsonSerializer.SerializeToElement(args)), options);
JsonElement Find(string id) => Call("list", new { }).EnumerateArray().Single(n => n.Str("id") == id);
JsonElement Save(string id, string title, string body, string version = "", string encoding = "utf16le") =>
    Call("save", new { id, title, body, version, encoding });
void Check(bool ok, string name)
{
    if (!ok) throw new Exception(name);
    Console.WriteLine($"ok {++passed}: {name}");
}
void Reject(Action action, string expected)
{
    try { action(); }
    catch (InvalidOperationException e) when (e.Message.Contains(expected))
    {
        Check(true, $"rejected: {expected}");
        return;
    }
    throw new Exception("expected rejection: " + expected);
}

try
{
    string id = Guid.NewGuid().ToString("D");
    var existing = Path.Combine(desktop, "笔记.txt");
    File.WriteAllText(existing, "私人文档");
    Check(Call("list", new { }).GetArrayLength() == 0, "unrelated Desktop files excluded");
    string text = "中文🙂𠮷\r\nA\rB\n\t汉字 é e\u0301  ";
    var n = Call("save", new { id, title = "笔记", body = text, version = "", starred = false });
    var path = storage.GetPath(id);
    var lf = text.Replace("\r\n", "\n").Replace('\r', '\n');
    var crlf = lf.Replace("\n", "\r\n");
    Check(n.Str("fileName") == "笔记 (2).txt" && path == Path.Combine(desktop, n.Str("fileName")), "name collision");
    Check(n.Str("body") == lf && n.Str("encoding") == "utf16le", "LF in JS, UTF-16LE default");
    Check(File.ReadAllBytes(path).SequenceEqual(Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes(crlf))),
        "UTF-16LE BOM and CRLF, no title in body");
    Check(n.GetProperty("updated").GetInt64() > 0 && !n.Bool("missing") && !n.Bool("trashed"), "new note metadata");
    Reject(() => Save(id, "标题", "错误"), "外部更改");
    Reject(() => Call("purge", new { id }), "无法执行");
    Reject(() => Save("../other", "标题", "错误"), "编号无效");
    Reject(() => Save(Guid.NewGuid().ToString(), new string('长', 121), ""), "120");
    Reject(() => Save(Guid.NewGuid().ToString(), "标题", "", "not-a-new-note"), "外部更改");
    n = Save(id, "笔记", text, n.Str("version"), "utf8bom");
    Check(File.ReadAllBytes(path).SequenceEqual(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(crlf))),
        "UTF-8 BOM conversion preserves file name");
    n = Save(id, "笔记", text, n.Str("version"), "utf8");
    Check(File.ReadAllBytes(path).SequenceEqual(Encoding.UTF8.GetBytes(crlf)), "UTF-8 conversion");
    storage = new Storage(desktop, data);
    Check(Find(id).Str("body") == lf && Find(id).Str("version") == n.Str("version"), "restart");
    var previous = n;
    n = Save(id, "CON.txt", "刚刚写下", n.Str("version"));
    Check(!File.Exists(path) && n.Str("fileName") == "_CON.txt", "rename and reserved names");
    Reject(() => Save(id, "旧标题", "错误", previous.Str("version")), "外部更改");
    n = Save(id, "../../../文档:*?|<>", "合法正文", n.Str("version"));
    path = storage.GetPath(id);
    Check(Path.GetDirectoryName(path) == desktop && File.ReadAllText(path) == "合法正文", "safe path");
    File.WriteAllText(path, "外部编辑\n新版本", new UTF8Encoding(false));
    var starred = Call("star", new { id, starred = true });
    Check(starred.Bool("starred") && starred.Str("version") == n.Str("version"), "star preserves version");
    Reject(() => Save(id, "标题", "错误", starred.Str("version")), "外部更改");
    Reject(() => Call("trash", new { id, version = starred.Str("version") }), "外部更改");
    n = Find(id);
    Check(n.Str("body") == "外部编辑\n新版本" && n.Bool("starred") && n.Str("encoding") == "utf8", "external change read");
    File.Delete(path);
    Reject(() => Save(id, "标题", "错误", n.Str("version")), "外部更改");
    n = Find(id);
    Check(n.Bool("missing") && n.Str("body") == "外部编辑\n新版本", "missing file recovers last snapshot");
    n = Save(id, "恢复", n.Str("body"), n.Str("version"));
    path = storage.GetPath(id);
    Check(!n.Bool("missing") && File.ReadAllText(path) == "外部编辑\r\n新版本", "explicitly recreate missing file");
    var valid = File.ReadAllBytes(path);
    File.WriteAllBytes(path, [0xff, 0xff, 0xff]);
    Check(Find(id).Str("issue").Length > 0 && Find(id).Str("body") == n.Str("body"), "bad encoding isolated");
    Reject(() => Save(id, "标题", "错误", n.Str("version")), "编码不受支持");
    Reject(() => Call("trash", new { id, version = n.Str("version") }), "编码不受支持");
    File.WriteAllText(path, "来自其他软件", Encoding.UTF32);
    Check(Find(id).Str("issue").Length > 0, "external UTF-32LE never read as UTF-16LE");
    using (var file = File.OpenWrite(path)) file.SetLength(16 * 1024 * 1024 + 1);
    Check(Find(id).Str("issue").Contains("16 MiB"), "oversized external file isolated");
    File.WriteAllBytes(path, valid);
    using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        Check(Find(id).Str("issue").Length > 0, "locked file isolated");
    n = Call("trash", new { id, version = n.Str("version") });
    Check(!File.Exists(path) && n.Bool("trashed"), "move to private trash");
    Reject(() => storage.GetPath(id), "找不到");
    File.WriteAllText(path, "新同名文件");
    n = Call("restore", new { id });
    Check(!n.Bool("trashed") && n.Str("fileName") == "恢复 (2).txt" && n.Bool("starred"), "restore avoids collisions");
    Check(File.ReadAllBytes(storage.GetPath(id)).SequenceEqual(valid), "restored bytes");
    var restored = storage.GetPath(id);
    File.SetAttributes(restored, FileAttributes.ReadOnly);
    try
    {
        Reject(() => Save(id, "因只读无法重命名", "内容", n.Str("version")), "无法");
        Reject(() => Call("trash", new { id, version = n.Str("version") }), "无法");
        Check(Find(id).Str("version") == n.Str("version") && !Find(id).Bool("trashed")
            && !File.Exists(Path.Combine(desktop, "因只读无法重命名.txt")), "read-only operation rolls back");
    }
    finally { File.SetAttributes(restored, FileAttributes.Normal); }
    Call("trash", new { id, version = n.Str("version") });
    Check(Call("purge", new { id }).GetBoolean() && Call("list", new { }).GetArrayLength() == 0, "permanent purge");
    Check(File.ReadAllText(existing) == "私人文档" && File.ReadAllText(path) == "新同名文件", "unrelated files unchanged");
    var ids = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid().ToString()).ToArray();
    Parallel.ForEach(ids, key => Save(key, "", key));
    Check(ids.All(key => File.ReadAllText(storage.GetPath(key)) == key), "concurrent untitled notes");
    var record = Path.Combine(data, "notes", ids[0] + ".json");
    File.WriteAllText(record, "{bad");
    Check(Find(ids[0]).Str("issue").Length > 0 && Find(ids[1]).Str("body") == ids[1], "broken record isolated");
    Check(!Directory.EnumerateFiles(sandbox.FullName, "*.tmp", SearchOption.AllDirectories).Any(), "no leftover staging files");
    Console.WriteLine($"PASS {passed} checks");
}
finally
{
    sandbox.Delete(recursive: true);
}

static class Fields
{
    internal static string Str(this JsonElement obj, string key) => obj.GetProperty(key).GetString()!;
    internal static bool Bool(this JsonElement obj, string key) => obj.GetProperty(key).GetBoolean();
}
