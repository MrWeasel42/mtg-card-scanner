using System.Text;
using CardScanner.Core.Catalog;
using Microsoft.Data.Sqlite;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>The card database the web app's pages search inside the app.</summary>
public class CatalogQueryTests
{
    private static string Make(params string[] names)
    {
        var path = Path.Combine(Path.GetTempPath(), $"pages_{Guid.NewGuid():N}.sqlite");
        using var con = new SqliteConnection($"Data Source={path};Pooling=False");
        con.Open();
        using var cmd = con.CreateCommand();
        cmd.CommandText = "CREATE TABLE cards (name, cmc, price_usd, reserved);" + string.Concat(names.Select(n => $"INSERT INTO cards VALUES ('{n}', 5.0, NULL, 0);"));
        cmd.ExecuteNonQuery();
        return path;
    }

    private static string Text(byte[]? b) => b is null ? "null" : Encoding.UTF8.GetString(b);

    [Fact]
    public void Answers_like_the_phone_app()
    {
        var path = Make("Street Wraith", "Badlands");
        using (var q = new CatalogQuery(path))
        {
            var ask = """{"q":"SELECT *, '?' AS mark FROM cards WHERE name LIKE ? AND cmc = ? LIMIT ?","args":"[\"%wraith%\",5,10]"}""";
            Assert.Equal("""[{"name":"Street Wraith","cmc":5,"price_usd":null,"reserved":0,"mark":"?"}]""", Text(q.Answer(new MemoryStream(Encoding.UTF8.GetBytes(ask)))));
            Assert.Equal("[]", Text(q.Query("SELECT name FROM cards WHERE name = ?", """["Nope"]""")));
        }
        File.Delete(path);
    }

    [Fact]
    public void Only_reads_the_card_database()
    {
        var path = Make("Badlands");
        using (var q = new CatalogQuery(path))
        {
            foreach (var bad in new[] { "DELETE FROM cards", "ATTACH 'x' AS y", "SELECT 1; DELETE FROM cards", "PRAGMA user_version", "WITH a AS (SELECT 1) DELETE FROM cards" })
                Assert.Throws<ArgumentException>(() => q.Query(bad));
            Assert.Equal("""[{"n":1}]""", Text(q.Query("SELECT COUNT(*) AS n FROM cards")));
        }
        File.Delete(path);
    }

    [Fact]
    public async Task An_update_can_swap_the_file_while_a_search_waits()
    {
        string path = Make("Old"), next = Make("New");
        using (var q = new CatalogQuery(path))
        {
            Assert.Contains("Old", Text(q.Query("SELECT name FROM cards")));
            q.Pause();
            var waiting = Task.Run(() => q.Query("SELECT name FROM cards"));
            File.Move(next, path, overwrite: true);
            Assert.False(waiting.IsCompleted);
            q.Resume();
            Assert.Contains("New", Text(await waiting));
        }
        using (var none = new CatalogQuery(path + ".missing")) Assert.Null(none.Query("SELECT 1"));
        File.Delete(path);
    }
}
