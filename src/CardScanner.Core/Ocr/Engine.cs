using Microsoft.ML.OnnxRuntime;

namespace CardScanner.Core.Ocr;

/// <summary>How the AI models run: quick on a good PC, and light enough for a basic laptop.</summary>
internal static class Engine
{
    /// <summary>Half of what Windows counts as processors, because most PCs count each core twice. Basic laptops have 2 to 4 plain
    /// cores: using half of those left the rest idle while a card took twice as long.</summary>
    internal static int Threads(int processors) => processors <= 4 ? Math.Max(1, processors) : Math.Max(4, processors / 2);

    /// <summary>Room for a picture on its way into a model. Dispose it to hand it to the next one.</summary>
    internal static System.Buffers.IMemoryOwner<float> Rent(int size) => System.Buffers.MemoryPool<float>.Shared.Rent(size);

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
