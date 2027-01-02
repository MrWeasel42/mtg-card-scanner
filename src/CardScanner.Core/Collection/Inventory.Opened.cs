using System.Text.Json.Nodes;

namespace CardScanner.Core.Collection;

/// <summary>A pack or booster box you opened, from the web app's "Opened packs and boxes" page. Day: yyyy-MM-dd.</summary>
public sealed record OpenedBox(string Id, string Name, string Day, decimal Price);

/// <summary>
/// The packs and boxes still being filled, as the cloud sync last saw them, so a session's cards can go into one. This app
/// only says which one a card came out of, and what it was worth; the web app's page splits the price over the cards
/// (openedSplit in app/js/opened.js). The same as opened() in machine/sorter/inventory.py: change them together.
/// </summary>
public sealed partial class Inventory
{
    internal void SaveOpened(IEnumerable<JsonObject> rows)
    {
        using var tx = _con.BeginTransaction();
        foreach (var o in rows)
        {
            if ((string?)o["kind"] == "basicsrule") { Run("INSERT OR REPLACE INTO cloud_state VALUES ('basics', $1)", [(((bool?)o["deleted"] ?? false) ? BasicRule.Usual : BasicRule.From(o["data"] as JsonObject)).Save()], tx); continue; }
            var id = (string)o["id"]!;
            if (((bool?)o["deleted"] ?? false) || o["data"] is not JsonObject d) { Run("DELETE FROM cloud_opened WHERE id = $1", [id], tx); continue; }
            Run("INSERT OR REPLACE INTO cloud_opened VALUES ($1, $2, $3, $4, $5)",
                [id, (string?)d["name"] ?? "", (string?)o["day"] ?? "", d["price"] is { } p ? double.Parse(p.ToJsonString().Trim('"'), System.Globalization.CultureInfo.InvariantCulture) : 0.0, ((bool?)d["done"] ?? false) ? 1 : 0], tx);
        }
        tx.Commit();
    }

    /// <summary>Not marked "That's all of it" yet, newest first.</summary>
    public List<OpenedBox> Opened()
    {
        using var c = Command("SELECT id, name, day, price FROM cloud_opened WHERE done = 0 ORDER BY day DESC, name COLLATE NOCASE", []);
        using var r = c.ExecuteReader();
        var list = new List<OpenedBox>();
        while (r.Read()) list.Add(new OpenedBox(r.GetString(0), Str(r, 1), Str(r, 2), Dec(r, 3) ?? 0));
        return list;
    }
}
