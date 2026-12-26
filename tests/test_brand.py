"""The Terminal logo (26 Dec 2026): the home screen icon is always the light one; inside the app the bars follow light or dark mode."""
import json, pathlib, re, struct

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"
HTML = (WEB / "index.html").read_text(encoding="utf-8")


def png_size(path):
    head = path.read_bytes()[:24]
    assert head[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">II", head[16:24])


def test_every_icon_exists_in_its_size():
    man = json.loads((WEB / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert man["name"] == man["short_name"] == "Terminal"
    for ic in man["icons"]:
        assert "%dx%d" % png_size(WEB / ic["src"].lstrip("/")) == ic["sizes"]
    touch = re.search(r'rel="apple-touch-icon" sizes="180x180" href="/(.+?)"', HTML).group(1)
    assert png_size(WEB / touch) == (180, 180)
    for p in re.findall(r'"/(icons/.+?)"', (WEB / "sw.js").read_text(encoding="utf-8")):
        assert (WEB / p).exists()


def test_logo_follows_the_theme():
    light = re.search(r":root,:root\[data-theme=light\]\{--tm1:(#\w+);--tm2:(#\w+);--tm3:(#\w+)\}", HTML).groups()
    dark = re.search(r":root\[data-theme=dark\]\{--tm1:(#\w+);--tm2:(#\w+);--tm3:(#\w+)\}", HTML).groups()
    assert not set(light) & set(dark)
    mark = re.search(r'<svg class="mark".*?</svg>', HTML, re.S).group(0)
    assert [n for n in re.findall(r'fill="var\(--tm(\d)\)"', mark)] == ["1", "2", "3"]


def test_icons_sit_in_the_head():
    """Safari only reads icon and manifest links that are direct children of the head; lower down it draws its own letter icon."""
    head = HTML[:HTML.index("</head>")]
    for tag in ('rel="apple-touch-icon"', 'rel="manifest"', 'rel="icon"', 'name="apple-mobile-web-app-title"', 'name="robots"'):
        assert head.count(tag) == 1 and HTML.count("<link " + tag) + HTML.count("<meta " + tag) == 1, tag
    for f in ("apple-touch-icon.png", "apple-touch-icon-precomposed.png"):   # where iPhones look by default
        assert png_size(WEB / f) == (180, 180)


def test_every_landscape_has_edge_colours():
    """iPhones copy the browser bars' colour from the strips at the screen's edges; each landscape needs its own colours for them."""
    js = (WEB / "px-standalone.js").read_text(encoding="utf-8")
    ramps = dict(re.findall(r'"(pl-\w+)": "([0-9a-f ]+)"', js))
    assert set(ramps) == set(re.findall(r'class="pl-hr" id="(pl-\w+)"', js))
    assert all(len(v.split()) == 13 for v in ramps.values())
