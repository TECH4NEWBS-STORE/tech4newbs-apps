#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Sanity-checks app/src/main/assets/apps.json, the one file that holds the whole list.

    python3 -I scripts/validate_data.py             # check the list
    python3 -I scripts/validate_data.py --release   # also require the repo URL and cert fingerprint
    python3 -I scripts/validate_data.py --print-cert  # print meta.certSha256 (used by CI)

Standard library only. Exit code 0 = fine, 1 = problems found.
"""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

DATA = Path(__file__).resolve().parent.parent / "app" / "src" / "main" / "assets" / "apps.json"
ICONS = DATA.parent / "www" / "icons"
FDROID_PAGE = re.compile(r"^https://f-droid\.org/packages/[A-Za-z0-9_.]+/$")
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
SOURCE_TYPES = {"fdroid", "github", "fdroid-repo", "apkmirror", "website"}
KINDS = {"app", "setting"}
PLACEHOLDER = "YOUR-GITHUB-USERNAME"


def main(argv):
    release = "--release" in argv
    data = json.loads(DATA.read_text(encoding="utf-8"))
    meta = data.get("meta", {})

    if "--print-cert" in argv:
        print(meta.get("certSha256", ""))
        return 0

    errors, warnings = [], []

    def err(msg):
        errors.append(msg)

    if data.get("schema") != 1:
        err("schema must be 1")

    repo = meta.get("repo", "")
    if not repo.startswith("https://"):
        err("meta.repo must be an https URL")
    elif PLACEHOLDER in repo:
        (errors if release else warnings).append("meta.repo still has the placeholder username")

    cert = meta.get("certSha256", "")
    if cert:
        if not re.fullmatch(r"([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}", cert):
            err("meta.certSha256 must be 32 colon-separated hex bytes")
    else:
        (errors if release else warnings).append("meta.certSha256 is empty (set it before a release)")

    links = meta.get("links", {})
    if not isinstance(links, dict):
        err("meta.links must be an object of key: https URL")
        links = {}
    for key, url in links.items():
        if not SLUG.match(key) or not str(url).startswith("https://"):
            err(f"meta.links.{key}: key must be a slug and the value an https URL")

    def check_link_box(where, box, kind):
        for field in ("link", "title", "text", "button"):
            if not str(box.get(field, "")).strip():
                err(f"{where}: {kind} is missing '{field}'")
        if box.get("link") and box["link"] not in links:
            err(f"{where}: {kind} link '{box.get('link')}' is not in meta.links")

    # The Discounts tab: one card per deal, each opening a key from meta.links.
    deal_ids = set()
    for deal in data.get("deals", []):
        did = deal.get("id", "")
        where = f"deals/{did}"
        if not SLUG.match(did) or did in deal_ids:
            err(f"{where}: id is empty, not a slug or duplicated")
        deal_ids.add(did)
        for field in ("name", "type", "link", "icon", "pitch", "button"):
            if not str(deal.get(field, "")).strip():
                err(f"{where}: missing {field}")
        if deal.get("link") and deal["link"] not in links:
            err(f"{where}: link '{deal['link']}' is not in meta.links")
        if deal.get("icon") and not (ICONS / f"{deal['icon']}.png").is_file():
            err(f"{where}: no icon at www/icons/{deal['icon']}.png")

    seen_ids, total, rankless = set(), 0, 0
    categories = data.get("categories", [])
    if not categories:
        err("no categories")
    seen_cats = set()

    for cat in categories:
        cid = cat.get("id", "")
        if not SLUG.match(cid) or cid in seen_cats:
            err(f"category id {cid!r} is empty, not a slug or duplicated")
        seen_cats.add(cid)
        if not cat.get("title"):
            err(f"category {cid}: missing title")
        if not cat.get("apps"):
            err(f"category {cid}: has no apps")
        for promo in cat.get("promos", []):
            check_link_box(f"category {cid}", promo, "promo")

        for app in cat.get("apps", []):
            total += 1
            aid = app.get("id", "")
            where = f"{cid}/{aid}"
            if not SLUG.match(aid) or aid in seen_ids:
                err(f"{where}: id is empty, not a slug or duplicated")
            seen_ids.add(aid)
            for field in ("name", "summary"):
                if not str(app.get(field, "")).strip():
                    err(f"{where}: missing {field}")
            kind = app.get("kind")
            if kind not in KINDS:
                err(f"{where}: kind must be one of {sorted(KINDS)}")

            source = app.get("source") or {}
            stype, surl = source.get("type"), source.get("url", "")
            if stype not in SOURCE_TYPES:
                err(f"{where}: source.type must be one of {sorted(SOURCE_TYPES)}")
            u = urlparse(surl)
            if u.scheme != "https" or not u.netloc:
                err(f"{where}: source.url must be an https URL")
            if (kind == "setting") != (stype == "website"):
                err(f"{where}: settings use source type 'website', apps must not")

            if stype == "fdroid":
                if u.netloc != "f-droid.org" or not re.fullmatch(r"/packages/[A-Za-z0-9_.]+/", u.path):
                    err(f"{where}: fdroid source should look like https://f-droid.org/packages/<package.id>/")
            if stype == "apkmirror":
                # Obtainium tracks APKMirror but can't download from it (APKMirror forbids it).
                if u.netloc != "www.apkmirror.com" or not re.fullmatch(r"/apk/[a-z0-9-]+/[a-z0-9-]+/", u.path):
                    err(f"{where}: apkmirror source should look like https://www.apkmirror.com/apk/<developer>/<app>/")
                if not (app.get("obtainium") or {}).get("additionalSettings", {}).get("trackOnly"):
                    err(f"{where}: apkmirror apps need an obtainium config with trackOnly true")
            if stype == "github":
                if u.netloc != "github.com" or len([p for p in u.path.split("/") if p]) != 2:
                    err(f"{where}: github source should look like https://github.com/<owner>/<repo>")

            # The package name inside the APK. Obtainium needs it to import apps in bulk and to
            # recognise apps that are already installed.
            pkg = app.get("package")
            if kind == "app":
                if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+", str(pkg or "")):
                    err(f"{where}: package must be the app's Android package name, e.g. org.example.app")
                elif app.get("obtainium") and app["obtainium"].get("id") != pkg:
                    err(f"{where}: obtainium.id must equal package ({pkg})")
                elif stype == "fdroid" and f"/packages/{pkg}/" not in surl:
                    err(f"{where}: an F-Droid source must be the page for package {pkg}")

            if "download" in app and not str(app["download"]).startswith("https://"):
                err(f"{where}: download must be an https URL")
            if "offer" in app:
                check_link_box(where, app["offer"], "offer")

            fdroid = app.get("fdroid")
            if fdroid is not None and not FDROID_PAGE.match(str(fdroid)):
                err(f"{where}: fdroid should look like https://f-droid.org/packages/<package.id>/")
            if aid and not (ICONS / f"{aid}.png").is_file():
                warnings.append(f"{where}: no icon at www/icons/{aid}.png (its first letter shows instead)")

            if app.get("website") and not str(app["website"]).startswith("https://"):
                err(f"{where}: website must be https")
            howto = app.get("howto", [])
            if not isinstance(howto, list) or not all(isinstance(t, str) for t in howto):
                err(f"{where}: howto must be a list of strings")

            cfg = app.get("obtainium")
            if cfg is not None:
                for key in ("id", "url", "author", "name", "additionalSettings"):
                    if key not in cfg:
                        err(f"{where}: obtainium config is missing '{key}'")
                if not isinstance(cfg.get("additionalSettings"), dict):
                    err(f"{where}: obtainium.additionalSettings must be an object (the app turns it into a string)")
                if stype == "github" and cfg.get("url") != surl:
                    err(f"{where}: obtainium.url should be the same GitHub address as source.url")
                if stype == "fdroid-repo" and cfg.get("overrideSource") != "FDroidRepo":
                    err(f"{where}: fdroid-repo apps need overrideSource 'FDroidRepo'")
                if cfg.get("id") and cfg.get("additionalSettings", {}).get("appIdOrName") not in (None, cfg["id"]):
                    err(f"{where}: appIdOrName should equal the app id")
            elif stype == "fdroid-repo":
                err(f"{where}: fdroid-repo apps need an explicit obtainium config")

    print(f"{total} entries in {len(categories)} categories")
    for w in warnings:
        print("warning:", w)
    for e in errors:
        print("ERROR:", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
