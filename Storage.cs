using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Songjian;

internal sealed class Storage
{
    private const int MaxBytes = 16 * 1024 * 1024;
    private const string Conflict = "文件已在外部更改，请重新载入或将当前内容另存为副本。";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    private static readonly Encoding Utf16 = new UnicodeEncoding(false, true, true);
    private static readonly Encoding Utf8Bom = new UTF8Encoding(true, true);
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    private static readonly Regex ReservedName = new(
        @"^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³]|CONIN\$|CONOUT\$) *(\.|$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private readonly string desktop;
    private readonly string records;
    private readonly object gate = new();

    private sealed record Note(string Id, string Title, string Body, string Encoding,
        long Updated, bool Starred, bool Trashed, string Version, string FileName,
        bool Missing = false, string Issue = "");

    public Storage(string desktop, string dataDir)
    {
        this.desktop = Directory.CreateDirectory(desktop).FullName;
        records = Directory.CreateDirectory(Path.Combine(dataDir, "notes")).FullName;
    }

    public object Handle(string op, JsonElement args)
    {
        lock (gate)
        {
            try
            {
                if (op == "list")
                {
                    return Directory.EnumerateFiles(records, "*.json")
                        .Select(path => Path.GetFileNameWithoutExtension(path))
                        .Where(ValidId).Select(ListEntry)
                        .OrderByDescending(n => n.Updated).ToArray();
                }
                var id = Required(args, "id");
                if (!ValidId(id)) throw new InvalidOperationException("笔记编号无效。");
                if (op == "save") return Save(id, args);
                var note = Load(id);
                switch (op)
                {
                    case "star":
                        if (note.Trashed) throw new InvalidOperationException("请先还原笔记。");
                        var starred = note with { Starred = Flag(args, "starred", note.Starred) };
                        Persist(starred);
                        return starred;
                    case "trash":
                        return Trash(CheckedVersion(note, args));
                    case "restore" when note.Trashed:
                        return CreateFile(note, Encode(note.Body, note.Encoding));
                    case "purge" when note.Trashed:
                        File.Delete(RecordPath(id));
                        return true;
                    default:
                        throw new InvalidOperationException("当前笔记无法执行这项操作，请刷新列表。");
                }
            }
            catch (UnauthorizedAccessException ex)
            {
                throw new InvalidOperationException("无法访问笔记文件，请检查桌面和本地数据目录的读写权限。", ex);
            }
            catch (IOException ex)
            {
                throw new InvalidOperationException("无法读写笔记，请检查文件占用、磁盘空间和路径，再重试。", ex);
            }
            catch (EncoderFallbackException ex)
            {
                throw new InvalidOperationException("文本含有不完整的 Unicode 字符，请检查最近的输入。", ex);
            }
        }
    }

    public string GetPath(string id)
    {
        lock (gate)
        {
            if (!ValidId(id)) throw new InvalidOperationException("笔记编号无效。");
            var note = Load(id);
            var path = TxtPath(note);
            if (note.Trashed || !File.Exists(path))
                throw new InvalidOperationException("桌面上找不到这份笔记。");
            return path;
        }
    }

    private static bool ValidId(string id) =>
        Guid.TryParseExact(id, "D", out var parsed) && parsed.ToString("D") == id;

    private static string Required(JsonElement args, string key) =>
        args.ValueKind == JsonValueKind.Object && args.TryGetProperty(key, out var value)
            && value.ValueKind == JsonValueKind.String ? value.GetString()!
            : throw new InvalidOperationException("笔记数据不完整，请重试。");

    private static bool Flag(JsonElement args, string key, bool fallback) =>
        args.TryGetProperty(key, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean() : fallback;

    private string RecordPath(string id) => Path.Combine(records, id + ".json");
    private string TxtPath(Note note) => Path.Combine(desktop, note.FileName);
    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private static string Lf(string s) => s.Replace("\r\n", "\n").Replace('\r', '\n');

    private static string Stem(string title)
    {
        var name = title.Trim().TrimEnd(' ', '.');
        if (name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase))
            name = name[..^4].TrimEnd(' ', '.');
        foreach (var c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
        if (string.IsNullOrWhiteSpace(name)) name = "未命名笔记";
        return ReservedName.IsMatch(name) ? "_" + name : name;
    }

    private Note Load(string id)
    {
        try
        {
            var n = JsonSerializer.Deserialize<Note>(File.ReadAllBytes(RecordPath(id)), Json);
            if (n == null || n.Id != id || n.Body == null || n.Title == null ||
                string.IsNullOrEmpty(n.FileName) || n.FileName != Path.GetFileName(n.FileName) ||
                n.FileName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                !n.FileName.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) ||
                ReservedName.IsMatch(n.FileName) || string.IsNullOrEmpty(n.Version) ||
                n.Encoding is not ("utf16le" or "utf8" or "utf8bom"))
                throw new JsonException();
            return n;
        }
        catch (FileNotFoundException)
        {
            throw new InvalidOperationException("笔记已移除，请刷新列表。");
        }
        catch (JsonException ex)
        {
            throw new InvalidOperationException("这份笔记的本地记录已损坏，请从桌面 TXT 导入副本。", ex);
        }
    }

    private void Persist(Note note) =>
        AtomicWrite(RecordPath(note.Id), JsonSerializer.SerializeToUtf8Bytes(note, Json), true);

    private Note ListEntry(string id)
    {
        try
        {
            var stored = Load(id);
            if (stored.Trashed) return stored;
            var actual = Inspect(stored);
            if (actual.Version != stored.Version && !actual.Missing && actual.Issue.Length == 0)
                Persist(actual);
            return actual;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return new Note(id, "无法读取的笔记", "", "utf16le", 0, false, false, "", "",
                Issue: "本地记录无法读取，请检查桌面 TXT 和数据目录。");
        }
    }

    private static string Fingerprint(Note note, byte[] bytes)
    {
        using var digest = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        digest.AppendData(Utf8.GetBytes(note.Id + "\0" + note.Title + "\0" + note.FileName + "\0"));
        digest.AppendData(bytes);
        return Convert.ToHexString(digest.GetHashAndReset());
    }

    private Note Inspect(Note stored)
    {
        var path = TxtPath(stored);
        try
        {
            if ((File.GetAttributes(path) & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != 0)
                return stored with { Issue = "原文件已变成链接或文件夹，仅显示最近保存的副本。" };
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            if (stream.Length > MaxBytes)
                return stored with { Issue = "桌面 TXT 超过 16 MiB，仅显示最近保存的副本。" };
            var bytes = new byte[stream.Length];
            stream.ReadExactly(bytes);
            var version = Fingerprint(stored, bytes);
            if (version == stored.Version) return stored;
            var (body, encoding) = Decode(bytes);
            return stored with
            {
                Body = body, Encoding = encoding, Version = version,
                Updated = new DateTimeOffset(File.GetLastWriteTimeUtc(path)).ToUnixTimeMilliseconds()
            };
        }
        catch (FileNotFoundException)
        {
            return stored with { Missing = true, Version = "missing-" + stored.Version };
        }
        catch (DecoderFallbackException)
        {
            return stored with { Issue = "桌面 TXT 编码不受支持，仅显示最近保存的副本。" };
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return stored with { Issue = "桌面 TXT 无法读取，仅显示最近保存的副本。" };
        }
    }

    private Note CheckedVersion(Note stored, JsonElement args)
    {
        if (stored.Trashed) throw new InvalidOperationException("笔记在最近删除中，请先还原。");
        var current = Inspect(stored);
        if (current.Issue.Length > 0) throw new InvalidOperationException(current.Issue);
        if (current.Version != Required(args, "version")) throw new InvalidOperationException(Conflict);
        return current;
    }

    private Note Save(string id, JsonElement args)
    {
        var title = Required(args, "title").Trim();
        if (title.Length == 0) title = "未命名笔记";
        if (title.Length > 120) throw new InvalidOperationException("笔记标题最多可输入 120 个字符。");
        var body = Lf(Required(args, "body"));
        var old = File.Exists(RecordPath(id)) ? CheckedVersion(Load(id), args) : null;
        if (old == null && Required(args, "version").Length != 0)
            throw new InvalidOperationException(Conflict);
        var encoding = args.TryGetProperty("encoding", out var enc) && enc.ValueKind == JsonValueKind.String
            ? enc.GetString()! : old?.Encoding ?? "utf16le";
        var next = new Note(id, title, body, encoding, Now(), Flag(args, "starred", old?.Starred ?? false),
            false, "", old?.FileName ?? "");
        var bytes = Encode(body, encoding);
        if (old == null || old.Missing) return CreateFile(next, bytes);
        if (Stem(title) != Stem(old.Title) &&
            !string.Equals(Stem(title) + ".txt", old.FileName, StringComparison.OrdinalIgnoreCase))
        {
            var renamed = CreateFile(next, bytes);
            try { RemoveOriginal(old); }
            catch
            {
                Persist(old);
                RemoveOriginal(renamed);
                throw;
            }
            return renamed;
        }
        next = next with { Version = Fingerprint(next, bytes) };
        AtomicWrite(TxtPath(old), bytes, true, () => EnsureUnchanged(old));
        Persist(next);
        return next;
    }

    private Note CreateFile(Note input, byte[] bytes)
    {
        var stem = Stem(input.Title);
        for (var number = 1; number <= 10000; number++)
        {
            string fileName = number == 1 ? stem + ".txt" : $"{stem} ({number}).txt";
            var note = input with
            {
                FileName = fileName, Missing = false, Trashed = false, Updated = Now(), Issue = ""
            };
            var path = TxtPath(note);
            if (Path.Exists(path)) continue;
            note = note with { Version = Fingerprint(note, bytes) };
            try { AtomicWrite(path, bytes, false); }
            catch (IOException) when (Path.Exists(path)) { continue; }
            try { Persist(note); }
            catch
            {
                RemoveOriginal(note);
                throw;
            }
            return note;
        }
        throw new InvalidOperationException("桌面上同名文件过多，请换一个标题。");
    }

    private Note Trash(Note old)
    {
        var trashed = old with { Trashed = true, Missing = false, Updated = Now() };
        Persist(trashed);
        if (!old.Missing)
        {
            try { RemoveOriginal(old); }
            catch
            {
                Persist(old);
                throw;
            }
        }
        return trashed;
    }

    private void EnsureUnchanged(Note note)
    {
        var current = Inspect(note);
        if (current.Issue.Length != 0 || current.Version != note.Version)
            throw new InvalidOperationException(Conflict);
    }

    private void RemoveOriginal(Note note)
    {
        EnsureUnchanged(note);
        File.Delete(TxtPath(note));
    }

    private static byte[] Encode(string body, string encoding)
    {
        var codec = encoding switch
        {
            "utf16le" => Utf16, "utf8" => Utf8, "utf8bom" => Utf8Bom,
            _ => throw new InvalidOperationException("请选择受支持的 Unicode 编码。")
        };
        var text = body.Replace("\n", "\r\n");
        var length = codec.GetByteCount(text) + codec.Preamble.Length;
        if (length > MaxBytes) throw new InvalidOperationException("单份 TXT 不能超过 16 MiB，请分篇保存。");
        var bytes = new byte[length];
        codec.Preamble.CopyTo(bytes);
        codec.GetBytes(text.AsSpan(), bytes.AsSpan(codec.Preamble.Length));
        return bytes;
    }

    private static (string Body, string Encoding) Decode(byte[] bytes)
    {
        if (bytes.AsSpan().StartsWith(Encoding.UTF32.Preamble)) throw new DecoderFallbackException();
        if (bytes.AsSpan().StartsWith(Utf16.Preamble))
            return (Lf(Utf16.GetString(bytes, 2, bytes.Length - 2)), "utf16le");
        if (bytes.AsSpan().StartsWith(Utf8Bom.Preamble))
            return (Lf(Utf8.GetString(bytes, 3, bytes.Length - 3)), "utf8bom");
        if (Array.IndexOf(bytes, (byte)0) >= 0) throw new DecoderFallbackException();
        return (Lf(Utf8.GetString(bytes)), "utf8");
    }

    private static void AtomicWrite(string path, byte[] data, bool replace, Action? beforeCommit = null)
    {
        var temp = Path.Combine(Path.GetDirectoryName(path)!, $".songjian-{Guid.NewGuid():N}.tmp");
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                stream.Write(data);
                stream.Flush(flushToDisk: true);
            }
            beforeCommit?.Invoke();
            File.Move(temp, path, replace);
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
    }
}
