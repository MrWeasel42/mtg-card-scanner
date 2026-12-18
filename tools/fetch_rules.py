"""Find Wizards' current Comprehensive Rules TXT and save it to app/rules/ (served by the website), so the phone app
downloads the rules from schmidt-tcg.vercel.app instead of scraping magic.wizards.com itself.
The file name has a space in it ("MagicCompRules 20261106.txt"). If the rules page doesn't show the link in its HTML,
the dated file names are tried day by day, going back from today."""
import datetime, json, os, re, sys, urllib.request

UA = {"User-Agent": "Mozilla/5.0 (SchmidtTCG rules fetcher; github.com/MrWeasel42/mtg-card-scanner)"}
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "rules")


def get(url, method="GET"):
    req = urllib.request.Request(url.replace(" ", "%20"), headers=UA, method=method)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read() if method == "GET" else r.status


def from_page():
    found = []
    for page in ("https://magic.wizards.com/en/rules", "https://magic.wizards.com/en/game-info/gameplay/rules-and-formats/rules"):
        try:
            html = get(page).decode("utf-8", "replace")
        except Exception as e:
            print("page failed:", page, e); continue
        h = html.replace("\\/", "/").replace("\\u0020", " ").replace("&#32;", " ").replace("&#x20;", " ").replace("%20", " ")
        links = re.findall(r"https?://media\.wizards\.com/[^\"'<>\\]*?MagicCompRules[^\"'<>\\]*?\.txt", h, re.I)
        print(page, "->", len(html), "bytes,", len(links), "TXT links", sorted(set(links))[:5])
        found += links
    return max(found, key=lambda l: (re.search(r"\d{8}", l) or [""])[0]) if found else None


def by_date(days=500):
    today = datetime.date.today()
    for k in range(days):
        d = today - datetime.timedelta(days=k)
        for year in {d.year, d.year - 1} if d.month == 1 else {d.year}:
            url = f"https://media.wizards.com/{year}/downloads/MagicCompRules {d:%Y%m%d}.txt"
            try:
                if get(url, "HEAD") == 200:
                    print("found by date:", url); return url
            except Exception:
                pass
    return None


def main():
    url = from_page() or by_date()
    if not url:
        print("Couldn't find the rules file."); sys.exit(1)
    raw = get(url)
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", "replace")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if "100.1" not in text:
        print("That doesn't look like the rules:", url); sys.exit(1)
    m = re.search(r"(\d{4})(\d{2})(\d{2})", url)
    date = f"{m.group(2)}/{m.group(3)}/{m.group(1)}" if m else ""
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "rules.txt"), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    with open(os.path.join(OUT, "rules.json"), "w") as f:
        json.dump({"date": date, "source": url.replace(" ", "%20"), "size": len(text)}, f)
    print("saved", len(text), "chars, effective", date)


main()
