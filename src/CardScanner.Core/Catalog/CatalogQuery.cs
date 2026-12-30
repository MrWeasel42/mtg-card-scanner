using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Catalog;

/// <summary>
/// Lets the web app's pages inside this app search the card database on this PC (app/js/cards.js, PCCAT), the way the
/// phone app's do: they send a SELECT and get the rows back as JSON. Read only, and nothing but the card database: a
/// second statement or another file is refused.
/// </summary>
public sealed class CatalogQuery(string dbPath) : IDisposable
{
    private const int LimitAttached = 7;                             // SQLITE_LIMIT_ATTACHED
    private readonly Lock _busy = new();
    private readonly ManualResetEventSlim _open = new(true);
    private SqliteConnection? _con;

    /// <summary>How long a search waits for a database update to swap the file.</summary>
    public TimeSpan Patience { get; init; } = TimeSpan.FromSeconds(8);

    /// <summary>{"q": "SELECT ...", "args": "[...]"} -> the rows, or null when there is no database to ask.</summary>
    public byte[]? Answer(Stream request)
    {
        using var body = JsonDocument.Parse(request);
        return Query(body.RootElement.GetProperty("q").GetString() ?? "", body.RootElement.GetProperty("args").GetString() ?? "[]");
    }

    public byte[]? Query(string sql, string argsJson = "[]")
    {
        if (!sql.TrimStart().StartsWith("SELECT", StringComparison.OrdinalIgnoreCase) || sql.Contains(';'))
            throw new ArgumentException("Only a single SELECT can be asked.");
        using var args = JsonDocument.Parse(argsJson);
        if (!_open.Wait(Patience)) return null;
        lock (_busy)
        {
            if (!_open.IsSet || Connect() is not { } con) return null;
            using var cmd = con.CreateCommand();
            // Microsoft.Data.Sqlite has no plain "?": number them
            int n = 0;
            cmd.CommandText = string.Concat(Pieces(sql).Select(p => p == "?" ? "$p" + n++ : p));
            int i = 0;
            foreach (var a in args.RootElement.EnumerateArray())
                cmd.Parameters.AddWithValue("$p" + i++, a.ValueKind switch
                {
                    JsonValueKind.Number => a.TryGetInt64(out var whole) ? whole : a.GetDouble(),
                    JsonValueKind.True => 1L,
                    JsonValueKind.False => 0L,
                    JsonValueKind.Null => DBNull.Value,
                    _ => a.ToString(),
                });
            using var r = cmd.ExecuteReader();
            using var json = new MemoryStream();
            using (var w = new Utf8JsonWriter(json))
            {
                w.WriteStartArray();
                var names = Enumerable.Range(0, r.FieldCount).Select(k => JsonEncodedText.Encode(r.GetName(k))).ToArray();
                while (r.Read())
                {
                    w.WriteStartObject();
                    for (int k = 0; k < names.Length; k++)
                        switch (r.GetValue(k))
                        {
                            case DBNull: w.WriteNull(names[k]); break;
                            case long x: w.WriteNumber(names[k], x); break;
                            case double x: w.WriteNumber(names[k], x); break;
                            case var x: w.WriteString(names[k], x.ToString()); break;
                        }
                    w.WriteEndObject();
                }
                w.WriteEndArray();
            }
            return json.ToArray();
        }
    }

    /// <summary>The query cut at each ? that isn't inside quotes.</summary>
    private static IEnumerable<string> Pieces(string sql)
    {
        int from = 0;
        bool quoted = false;
        for (int i = 0; i < sql.Length; i++)
        {
            if (sql[i] == '\'') quoted = !quoted;
            if (sql[i] != '?' || quoted) continue;
            yield return sql[from..i];
            yield return "?";
            from = i + 1;
        }
        yield return sql[from..];
    }

    private SqliteConnection? Connect()
    {
        if (_con is not null) return _con;
        if (!File.Exists(dbPath)) return null;
        var con = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = dbPath, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        con.Open();
        SQLitePCL.raw.sqlite3_limit(con.Handle, LimitAttached, 0);
        return _con = con;
    }

    /// <summary>Lets go of the file, so a database update can replace it. Searches wait until Resume.</summary>
    public void Pause()
    {
        _open.Reset();
        lock (_busy) { _con?.Dispose(); _con = null; }
    }

    public void Resume() => _open.Set();

    public void Dispose() => Pause();
}
