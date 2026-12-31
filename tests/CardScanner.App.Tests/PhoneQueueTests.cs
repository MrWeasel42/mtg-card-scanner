using CardScanner.App;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>The phone sends the next picture while the last card is still being read.</summary>
public class PhoneQueueTests
{
    private static PhoneLink.Request Picture(string id) => new("POST", "/api/scan", new Dictionary<string, string>(), [], "phone", $"same=hold&id={id}");

    [Fact]
    public async Task OneAtATimeInTheOrderTheyCame()
    {
        var link = new PhoneLink(); var log = new List<string>(); int busy = 0, most = 0, wait = 60;
        async Task<(int, object)> Read(PhoneLink.Request r)
        {
            most = Math.Max(most, Interlocked.Increment(ref busy));
            await Task.Delay(wait -= 15);                       // later ones are read faster
            lock (log) log.Add(r.Arg("id")); Interlocked.Decrement(ref busy);
            return (200, r.Arg("id"));
        }
        var answers = await Task.WhenAll(new[] { "a", "b", "c" }.Select(i => link.InTurn(Picture(i), Read)));
        Assert.Equal(["a", "b", "c"], log); Assert.Equal(1, most);
        Assert.Equal("b", answers[1].Body);
    }

    [Fact]
    public async Task SentAgainAfterALostAnswerIsListedOnce()
    {
        var link = new PhoneLink(); int read = 0;
        Task<(int, object)> Read(PhoneLink.Request r) { read++; return Task.FromResult((200, (object)read)); }
        await link.InTurn(Picture("a"), Read);
        Assert.Equal(1, (await link.InTurn(Picture("a"), Read)).Body); Assert.Equal(1, read);
    }

    [Fact]
    public async Task RefusedOrFailedOnesAreReadWhenTheyComeAgain()
    {
        var link = new PhoneLink();
        await link.InTurn(Picture("a"), _ => Task.FromResult((409, (object)"paused")));
        await Assert.ThrowsAsync<IOException>(() => link.InTurn(Picture("b"), _ => throw new IOException()));
        Assert.Equal("fine", (await link.InTurn(Picture("a"), _ => Task.FromResult((200, (object)"fine")))).Body);
        Assert.Equal("fine", (await link.InTurn(Picture("b"), _ => Task.FromResult((200, (object)"fine")))).Body);
    }
}
