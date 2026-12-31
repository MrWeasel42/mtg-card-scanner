using System.IO.Compression;
using System.Security.Cryptography;

namespace CardScanner.Core.Catalog;

public sealed record DownloadProgress(string Step, long BytesDone, long BytesTotal)
{
    public double Fraction => BytesTotal > 0 ? Math.Clamp((double)BytesDone / BytesTotal, 0, 1) : 0;
}

/// <summary>
/// Downloads the card catalog and AI model from the project's GitHub releases.
/// Only files that changed are downloaded, every file is checked against its SHA-256,
/// and nothing replaces the working catalog until it has been fully verified.
/// </summary>
public sealed class CatalogUpdater
{
    public const string ReleaseBase = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download";
    public static string CatalogUrl(string file) => $"{ReleaseBase}/catalog-latest/{file}";
    public static string ModelUrl(string modelVersionTag, string file) => $"{ReleaseBase}/{modelVersionTag}/{file}";

    /// <summary>Release tag that holds each model version.</summary>
    public static string ModelTag(string modelVersion) => modelVersion switch
    {
        "dinov2s-224x308-v1" => "model-v1",
        _ => throw new NotSupportedException($"This app version doesn't know model '{modelVersion}'. Please update the app."),
    };

    private readonly AppPaths _paths;
    private readonly HttpClient _http;

    public CatalogUpdater(AppPaths paths, HttpClient? http = null)
    {
        _paths = paths;
        _http = http ?? CreateHttpClient();
    }

    public static HttpClient CreateHttpClient()
    {
        var http = new HttpClient { Timeout = TimeSpan.FromMinutes(30) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("MTGCardScanner/0.1 (+https://github.com/MrWeasel42/mtg-card-scanner)");
        return http;
    }

    public bool HasCatalog => CatalogManifest.TryLoad(_paths.Manifest) is { } m
        && File.Exists(_paths.Model) && m.Files.Keys.All(f => File.Exists(_paths.CatalogFile(f)));

    public CatalogManifest? LocalManifest => CatalogManifest.TryLoad(_paths.Manifest);

    public async Task<CatalogManifest> FetchRemoteManifestAsync(CancellationToken ct = default)
    {
        var json = await _http.GetStringAsync(CatalogUrl("manifest.json"), ct);
        return CatalogManifest.Parse(json);
    }

    /// <summary>True if the published catalog is newer than the one on disk.</summary>
    public async Task<bool> IsUpdateAvailableAsync(CancellationToken ct = default)
    {
        var remote = await FetchRemoteManifestAsync(ct);
        return LocalManifest?.CatalogVersion != remote.CatalogVersion || !HasCatalog;
    }

    /// <summary>Downloads whatever is missing or out of date. Safe to call anytime.</summary>
    /// <param name="beforeSwap">Called after everything downloaded and checked out, right before the new files
    /// replace the old ones: close anything that has the catalog open (Windows won't replace an open file).</param>
    public async Task<CatalogManifest> UpdateAsync(IProgress<DownloadProgress>? progress = null, CancellationToken ct = default,
        Func<Task>? beforeSwap = null)
    {
        var remote = await FetchRemoteManifestAsync(ct);
        var staging = Path.Combine(_paths.CatalogDir, "staging");
        Directory.CreateDirectory(staging);

        // Work out what needs downloading.
        var jobs = new List<(string Name, string Url, string Sha, long Size)>();
        if (!await HashMatchesAsync(_paths.Model, remote.Model.Sha256, ct))
            jobs.Add((remote.Model.File, ModelUrl(ModelTag(remote.Model.Version), remote.Model.File), remote.Model.Sha256, remote.Model.Size));
        foreach (var (name, info) in remote.Files)
            if (!await HashMatchesAsync(_paths.CatalogFile(name), info.Sha256, ct))
                jobs.Add(info.GzSize > 0 ? (name, CatalogUrl(name + ".gz"), info.Sha256, info.GzSize) : (name, CatalogUrl(name), info.Sha256, info.Size));

        long total = jobs.Sum(j => j.Size), done = 0;
        foreach (var job in jobs)
        {
            var tmp = Path.Combine(staging, job.Name);
            var before = done;
            await DownloadAsync(job.Url, tmp, new Progress<long>(b =>
                progress?.Report(new DownloadProgress($"Downloading {Friendly(job.Name)}", before + b, total))), ct);
            if (!string.Equals(await Sha256Async(tmp, ct), job.Sha, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException($"{job.Name} was corrupted during download. Please try again.");
            done += job.Size;
        }

        // Everything verified: swap the new files in.
        if (jobs.Count > 0 && beforeSwap is not null) await beforeSwap();
        foreach (var job in jobs)
            await MoveWithRetryAsync(Path.Combine(staging, job.Name), _paths.CatalogFile(job.Name), ct);
        await File.WriteAllTextAsync(_paths.Manifest, System.Text.Json.JsonSerializer.Serialize(remote), ct);
        progress?.Report(new DownloadProgress("Catalog ready", total, total));
        return remote;
    }

    /// <summary>Antivirus and Windows search briefly lock freshly written files; give them a moment.</summary>
    private static async Task MoveWithRetryAsync(string from, string to, CancellationToken ct)
    {
        for (int attempt = 1; ; attempt++)
        {
            try { File.Move(from, to, overwrite: true); return; }
            catch (Exception ex) when (attempt < 10 && ex is IOException or UnauthorizedAccessException)
            {
                GC.Collect(); GC.WaitForPendingFinalizers();   // let go of any handles still being finalized
                await Task.Delay(500, ct);
            }
        }
    }

    private static string Friendly(string file) => file switch
    {
        "model.onnx" => "AI model",
        "catalog.sqlite" => "card database",
        "fingerprints.bin" or "fingerprint_ids.txt" => "card fingerprints",
        _ => file,
    };

    private async Task DownloadAsync(string url, string dest, IProgress<long> progress, CancellationToken ct)
    {
        for (int attempt = 1; ; attempt++)
        {
            try
            {
                using var resp = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
                resp.EnsureSuccessStatusCode();
                await using var down = new Counted(await resp.Content.ReadAsStreamAsync(ct), progress);
                await using var src = url.EndsWith(".gz") ? new GZipStream(down, CompressionMode.Decompress) : (Stream)down;
                await using var dst = File.Create(dest);
                await src.CopyToAsync(dst, 1 << 20, ct);
                return;
            }
            catch (HttpRequestException) when (attempt < 3)
            {
                await Task.Delay(TimeSpan.FromSeconds(3 * attempt), ct);
            }
        }
    }

    /// <summary>A download that reports how much has come in, also when it's unpacked on the way to disk.</summary>
    private sealed class Counted(Stream from, IProgress<long> progress) : Stream
    {
        private long _got, _said;

        public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
        {
            int n = await from.ReadAsync(buffer, ct);
            _got += n;
            if (n == 0 || _got - _said >= 1 << 18) progress.Report(_said = _got);
            return n;
        }

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct) => ReadAsync(buffer.AsMemory(offset, count), ct).AsTask();
        public override int Read(byte[] buffer, int offset, int count) => from.Read(buffer, offset, count);
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => _got; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        protected override void Dispose(bool disposing) { if (disposing) from.Dispose(); base.Dispose(disposing); }
    }

    private static async Task<bool> HashMatchesAsync(string path, string sha, CancellationToken ct) =>
        File.Exists(path) && string.Equals(await Sha256Async(path, ct), sha, StringComparison.OrdinalIgnoreCase);

    public static async Task<string> Sha256Async(string path, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(path);
        var hash = await SHA256.HashDataAsync(fs, ct);
        return Convert.ToHexStringLower(hash);
    }
}
