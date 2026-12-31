using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using Xunit;

namespace CardScanner.Core.Tests;

public sealed class CatalogDownloadTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("mtg-catalog-test-").FullName;
    public void Dispose() => Directory.Delete(_dir, true);

    private sealed class Release(Dictionary<string, byte[]> files) : HttpMessageHandler
    {
        public List<string> Asked { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var name = req.RequestUri!.Segments[^1];
            Asked.Add(name);
            return Task.FromResult(files.TryGetValue(name, out var b) ? new HttpResponseMessage { Content = new ByteArrayContent(b) } : new HttpResponseMessage(HttpStatusCode.NotFound));
        }
    }

    private static byte[] Pack(byte[] b)
    {
        using var m = new MemoryStream();
        using (var z = new GZipStream(m, CompressionLevel.Fastest)) z.Write(b);
        return m.ToArray();
    }

    [Theory, InlineData(true), InlineData(false)]
    public async Task Packed_copies_are_downloaded_when_there_are_any_and_unpacked(bool packed)
    {
        var cards = Encoding.UTF8.GetBytes(string.Concat(Enumerable.Range(0, 200_000).Select(i => $"card {i % 97}\n")));
        byte[] model = [1, 2, 3], gz = Pack(cards);
        static string Sha(byte[] b) => Convert.ToHexStringLower(SHA256.HashData(b));
        var file = new Dictionary<string, object> { ["size"] = cards.Length, ["sha256"] = Sha(cards) };
        if (packed) file["gz_size"] = gz.Length;
        var manifest = JsonSerializer.SerializeToUtf8Bytes(new
        {
            catalog_version = "1", model = new { version = "dinov2s-224x308-v1", file = "model.onnx", size = 3, sha256 = Sha(model) },
            files = new Dictionary<string, object> { ["catalog.sqlite"] = file },
        });
        var web = new Release(new() { ["manifest.json"] = manifest, ["model.onnx"] = model, ["catalog.sqlite"] = cards, ["catalog.sqlite.gz"] = gz });
        var paths = new AppPaths(_dir);
        var up = new CatalogUpdater(paths, new HttpClient(web));
        await up.UpdateAsync();
        Assert.Equal(cards, await File.ReadAllBytesAsync(paths.CatalogFile("catalog.sqlite")));
        Assert.Equal(["manifest.json", "model.onnx", packed ? "catalog.sqlite.gz" : "catalog.sqlite"], web.Asked);
        Assert.False(await up.IsUpdateAvailableAsync());
    }
}
