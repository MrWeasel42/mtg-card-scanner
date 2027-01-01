using Microsoft.ML.OnnxRuntime;

namespace CardScanner.Core.Ocr;

/// <summary>How the AI models run: quick on a good PC, and light enough for a basic laptop.</summary>
internal static class Engine
{
    /// <summary>Half of what Windows counts as processors, because most PCs count each core twice. Basic laptops have 2 to 4 plain
    /// cores: using half of those left the rest idle while a card took twice as long.</summary>
    internal static int Threads(int processors) => processors <= 4 ? Math.Max(1, processors) : Math.Max(4, processors / 2);

    /// <summary>Room for a picture on its way into a model: up to 16 MB for every strip of every card. Dispose it, and the next one uses it
    /// again. One is kept, no more.</summary>
    internal static Room Rent(int size)
    {
        var had = Interlocked.Exchange(ref _spare, null);
        return new(had is { } h && h.Length >= size ? h : new float[size], size);
    }
    private static float[]? _spare;

    internal readonly struct Room(float[] all, int size) : IDisposable
    {
        internal Memory<float> Memory => all.AsMemory(0, size);
        public void Dispose() { if (_spare is not { } other || other.Length < all.Length) _spare = all; }
    }

    internal static SessionOptions Options()
    {
        var o = new SessionOptions
        {
            GraphOptimizationLevel = GraphOptimizationLevel.ORT_ENABLE_ALL,
            IntraOpNumThreads = Threads(Environment.ProcessorCount),
            EnableCpuMemArena = false,            // every picture is another size: a memory pool only grows, and is never given back
            EnableMemoryPattern = false,
        };
        // Waiting threads sleep instead of running in circles: half the processor use, and cards read no slower (on a few cores even faster)
        o.AddSessionConfigEntry("session.intra_op.allow_spinning", "0");
        return o;
    }
}
