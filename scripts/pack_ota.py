#!/usr/bin/env python3
"""
Packages app/src/main/assets/www/ into ota/bundle.zip and generates ota/manifest.json
with SHA-256 integrity hash for zero-reinstall network OTA updates.
"""
import argparse
import datetime as dt
import hashlib
import json
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
WWW_DIR = ROOT / "app" / "src" / "main" / "assets" / "www"
VERSION_FILE = WWW_DIR / "version.json"
OTA_DIR = ROOT / "ota"
BUNDLE_ZIP = OTA_DIR / "bundle.zip"
MANIFEST_JSON = OTA_DIR / "manifest.json"


def compute_www_fingerprint() -> str:
    h = hashlib.sha256()
    for p in sorted(WWW_DIR.rglob("*")):
        if p.is_file() and p.name != "version.json":
            rel = p.relative_to(WWW_DIR).as_posix()
            h.update(rel.encode("utf-8"))
            h.update(b"\0")
            h.update(p.read_bytes())
            h.update(b"\0")
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--auto-bump", action="store_true", help="Bump bundleCode if content fingerprint changed")
    parser.add_argument("--changelog", default="학습 루프 UI 및 알고리즘 최적화", help="OTA changelog message")
    args = parser.parse_args()

    OTA_DIR.mkdir(parents=True, exist_ok=True)

    ver_data = json.loads(VERSION_FILE.read_text(encoding="utf-8"))
    bundle_code = int(ver_data.get("bundleCode", 1))
    bundle_version = str(ver_data.get("bundleVersion", "1.0.0"))
    min_native = int(ver_data.get("minNativeVersionCode", 1))

    content_fp = compute_www_fingerprint()
    prev_fp = ""
    if MANIFEST_JSON.exists():
        try:
            prev_manifest = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
            prev_fp = prev_manifest.get("contentFingerprint", "")
            prev_code = int(prev_manifest.get("bundleCode", bundle_code))
            if args.auto_bump and prev_fp and prev_fp != content_fp and bundle_code <= prev_code:
                bundle_code = prev_code + 1
                parts = bundle_version.split(".")
                if len(parts) == 3 and parts[2].isdigit():
                    bundle_version = f"{parts[0]}.{parts[1]}.{bundle_code - 1}"
                else:
                    bundle_version = f"1.0.{bundle_code - 1}"
                ver_data["bundleCode"] = bundle_code
                ver_data["bundleVersion"] = bundle_version
                ver_data["releasedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
                VERSION_FILE.write_text(json.dumps(ver_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        except Exception:
            pass

    # Build deterministic zip archive
    if BUNDLE_ZIP.exists():
        BUNDLE_ZIP.unlink()

    with zipfile.ZipFile(BUNDLE_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(WWW_DIR.rglob("*")):
            if file_path.is_file():
                arcname = file_path.relative_to(WWW_DIR).as_posix()
                info = zipfile.ZipInfo(arcname)
                info.date_time = (2026, 1, 1, 0, 0, 0)
                info.compress_type = zipfile.ZIP_DEFLATED
                zf.writestr(info, file_path.read_bytes())

    sha256 = hashlib.sha256(BUNDLE_ZIP.read_bytes()).hexdigest()

    manifest = {
        "bundleCode": bundle_code,
        "bundleVersion": bundle_version,
        "minNativeVersionCode": min_native,
        "sha256": sha256,
        "contentFingerprint": content_fp,
        "changelog": args.changelog,
        "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat()
    }
    MANIFEST_JSON.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[OTA Pack] bundleCode={bundle_code} version={bundle_version} sha256={sha256[:16]}...")


if __name__ == "__main__":
    main()
