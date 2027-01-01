#!/usr/bin/env python3
"""Mirror the live Patente IT build (the deployed web app) into a local folder.

File names come from the public GitHub tree of the repo; the bytes always come from the
live site, because the deployed build can be newer than the last commit.
"""
import json, os, sys, urllib.request, concurrent.futures as cf

REPO = "tetometi064-ship-it/kader-studio"
SITE = "https://tetometi064-ship-it.github.io/kader-studio/patente/"
TREE = "https://api.github.com/repos/%s/git/trees/main?recursive=1" % REPO

def get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "patente-apk-builder"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "webroot"
    os.makedirs(out, exist_ok=True)
    tree = json.loads(get(TREE))
    paths = [n["path"] for n in tree.get("tree", [])
             if n.get("type") == "blob" and n["path"].startswith("patente/")]
    if not paths:
        sys.exit("no patente files in repo tree")
    names = [p[len("patente/"):] for p in paths]
    # the deployed index.html is the build; keep it even if the repo tree lags
    if "index.html" not in names:
        names.append("index.html")
    ok, bad = [], []

    def fetch(name):
        url = SITE + urllib.parse.quote(name)
        try:
            data = get(url)
        except Exception as e:
            bad.append((name, str(e)))
            return
        dest = os.path.join(out, name)
        os.makedirs(os.path.dirname(dest) or out, exist_ok=True)
        with open(dest, "wb") as f:
            f.write(data)
        ok.append((name, len(data)))

    with cf.ThreadPoolExecutor(max_workers=16) as ex:
        list(ex.map(fetch, names))

    total = sum(s for _, s in ok)
    print("mirrored %d files, %.1f MB, %d failed" % (len(ok), total / 1e6, len(bad)))
    for n, e in bad[:10]:
        print("  FAILED", n, e)
    if bad:
        sys.exit(1)

if __name__ == "__main__":
    main()
