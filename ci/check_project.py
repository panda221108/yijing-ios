#!/usr/bin/env python3
"""Check the offline iPhone project and optionally an unsigned or signed .app."""

import argparse
import filecmp
import json
import plistlib
import re
import struct
import sys
from pathlib import Path
from xml.etree import ElementTree
from xml.parsers.expat import ExpatError


ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / "Yijing.xcodeproj"
SOURCE = ROOT / "Yijing"
WEB = SOURCE / "Web"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(path):
    return path.read_text(encoding="utf-8-sig")  # Normalize CRLF on Windows.


def read_project():
    """Read the OpenStep dictionaries, arrays and strings used by project.pbxproj."""
    content = text(PROJECT / "project.pbxproj")
    parts = re.findall(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|[{}()=;,]|[^\s{}()=;,"]+', content, re.S)
    tokens = iter(p for p in parts if not p.startswith(("//", "/*")))

    def parse(token):
        if token == "{":
            result = {}
            key = next(tokens)
            while key != "}":
                key = parse(key)
                require(key not in result and next(tokens) == "=", f"Invalid project key: {key}")
                result[key] = parse(next(tokens))
                require(next(tokens) == ";", f"Missing semicolon after {key}")
                key = next(tokens)
            return result
        if token == "(":
            result = []
            value = next(tokens)
            while value != ")":
                result.append(parse(value))
                value = next(tokens)
                if value == ",":
                    value = next(tokens)
            return result
        return json.loads(token) if token.startswith('"') else token

    try:
        project = parse(next(tokens))
    except StopIteration as exc:
        raise ValueError("Truncated project.pbxproj") from exc
    require(next(tokens, None) is None, "Trailing project data")
    return project


def check_project():
    project = read_project()
    objects = project["objects"]
    main = objects[project["rootObject"]]
    require(main["isa"] == "PBXProject", "Invalid project root")
    scheme = ElementTree.parse(PROJECT / "xcshareddata/xcschemes/Yijing.xcscheme")
    archive = scheme.find("ArchiveAction")
    require(archive is not None and archive.get("buildConfiguration") == "Release",
            "Shared Yijing scheme must archive Release")
    ref = scheme.find(".//BuildActionEntry[@buildForArchiving='YES']/BuildableReference")
    require(ref is not None and ref.get("ReferencedContainer") == "container:Yijing.xcodeproj"
            and ref.get("BuildableName") == "Yijing.app", "Invalid archive target")
    target_id = ref.get("BlueprintIdentifier")
    require(target_id in main["targets"], "Scheme target missing from project")
    target = objects[target_id]
    require(target["isa"] == "PBXNativeTarget" and target["name"] == "Yijing"
            and objects[target["productReference"]]["path"] == "Yijing.app", "Invalid product")
    for other in scheme.iter("BuildableReference"):
        require(other.get("BlueprintIdentifier") in objects, "Unknown scheme reference")

    paths = {}

    def visit(key, parent):
        obj = objects[key]
        path = parent / obj.get("path", "")
        if obj["isa"] == "PBXGroup":
            for child in obj["children"]:
                visit(child, path)
        elif obj["sourceTree"] == "<group>":
            require(path.exists(), f"Missing project file: {path}")
            paths[key] = path

    visit(main["mainGroup"], ROOT)
    phases = {}
    for key in target["buildPhases"]:
        phase = objects[key]
        files = phases.setdefault(phase["isa"], set())
        for build_id in phase.get("files", []):
            file_id = objects[build_id]["fileRef"]
            entry = objects[file_id]
            if entry["sourceTree"] == "<group>":
                files.add(paths[file_id])
    sources = {SOURCE / name for name in ("AppDelegate.swift", "ClosetViewController.swift", "WebAssets.swift")}
    resources = {WEB, SOURCE / "Assets.xcassets", SOURCE / "PrivacyInfo.xcprivacy"}
    for phase, required in (("PBXSourcesBuildPhase", sources), ("PBXResourcesBuildPhase", resources)):
        for path in required:
            require(path in phases[phase], f"{path.name} missing from {phase}")
    for owner in (main, target):
        ids = objects[owner["buildConfigurationList"]]["buildConfigurations"]
        configs = {objects[key]["name"]: objects[key]["buildSettings"] for key in ids}
        for name in ("Debug", "Release"):
            settings = configs[name]
            if owner is target:
                require(settings["INFOPLIST_FILE"] == "Yijing/Info.plist", f"{name} Info.plist")
                require(settings["ASSETCATALOG_COMPILER_APPICON_NAME"] == "AppIcon", f"{name} AppIcon")


def check_metadata(folder, built=False):
    info = plistlib.loads((folder / "Info.plist").read_bytes())
    require(info["CFBundlePackageType"] == "APPL", "Expected application bundle")
    for key in ("NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "CFBundleDisplayName"):
        require(info[key].strip(), f"Missing {key} in {folder}")
    fields = {"CFBundleIdentifier": "PRODUCT_BUNDLE_IDENTIFIER", "CFBundleExecutable": "EXECUTABLE_NAME",
              "CFBundleVersion": "CURRENT_PROJECT_VERSION", "CFBundleShortVersionString": "MARKETING_VERSION"}
    for key, setting in fields.items():
        if built:
            require(info[key] and "$" not in info[key], f"Unresolved {key} in {folder}")
        else:
            require(info[key] == f"$({setting})", f"{key} must use {setting}")
    scenes = info["UIApplicationSceneManifest"]["UISceneConfigurations"]
    delegate = scenes["UIWindowSceneSessionRoleApplication"][0]["UISceneDelegateClassName"]
    require(delegate.endswith(".SceneDelegate"), "Missing scene delegate")
    privacy = plistlib.loads((folder / "PrivacyInfo.xcprivacy").read_bytes())
    require(isinstance(privacy["NSPrivacyTracking"], bool), "Invalid privacy tracking flag")
    for key in ("NSPrivacyTrackingDomains", "NSPrivacyCollectedDataTypes", "NSPrivacyAccessedAPITypes"):
        require(isinstance(privacy[key], list), f"Invalid {key}")
    if built:
        require((folder / info["CFBundleExecutable"]).is_file(), "Missing app executable")
        require((folder / "Assets.car").is_file(), "Missing compiled asset catalog")
        require(re.fullmatch(r"\d+(?:\.\d+){0,2}", info["CFBundleVersion"]), "Invalid build number")
        print(f"Bundle {info['CFBundleIdentifier']} {info['CFBundleShortVersionString']} ({info['CFBundleVersion']})")


def check_icon():
    catalog = SOURCE / "Assets.xcassets"
    for path in catalog.rglob("Contents.json"):
        json.loads(text(path))
    icons = catalog / "AppIcon.appiconset"
    images = json.loads(text(icons / "Contents.json"))["images"]
    image = next((i for i in images if i.get("size") == "1024x1024" and i.get("platform") == "ios"), None)
    require(image, "Missing iOS 1024x1024 AppIcon")
    png = (icons / image["filename"]).read_bytes()
    require(png.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") and b"IEND" in png[-12:],
            "Invalid AppIcon PNG")
    require(struct.unpack_from(">IIBB", png, 16) == (1024, 1024, 8, 2) and b"tRNS" not in png.split(b"IDAT", 1)[0],
            "Expected a 1024x1024 opaque RGB AppIcon")


def check_web(app):
    required = set(re.findall(r'(?:src|href)="([^"]+)"', text(WEB / "index.html")))
    required.update(icon["src"] for icon in json.loads(text(WEB / "app.webmanifest"))["icons"])
    # These URLs are assembled at runtime or loaded by the segmentation worker.
    required.update(("index.html", "LICENSE.txt", "boxes.svg", "vase.svg", "missing.svg",
                     "assets/icons/hanger-wood.svg", "seg/NOTICE.txt", "seg/run.js", "seg/ort.wasm.min.js",
                     "seg/ort-wasm.wasm", "seg/ort-wasm-simd.wasm", "seg/touch.onnx"))
    for index, category in enumerate(("top", "outer", "bottom", "outer", "shoes", "bag"), 1):
        stem = f"demo_{index}_{category}"
        required.update((f"uploads/cutout/{stem}.png", f"uploads/models/{stem}.glb"))
    for theme in ("white_diy", "blush_atelier", "cartoon_bear", "walnut_vip"):
        for part in ("interior", "door_l", "door_r"):
            required.add(f"assets/closets/{theme}_{part}.jpg")
    required.update(f"assets/stickers/{s}.svg" for s in ("bear_cute", "cat", "ootd", "sparkle"))
    required.update(f"assets/models/faceless_{s}.jpg" for s in ("female", "male"))

    files = {p.relative_to(WEB).as_posix(): p for p in WEB.rglob("*")
             if p.is_file() and not p.name.startswith(".")}
    missing = required.difference(files)
    require(not missing, f"Missing offline resources: {sorted(missing)}")
    mime = dict(re.findall(r'"(\w+)"\s*:\s*"([^";]+)[^"]*"', text(SOURCE / "WebAssets.swift")))
    for ext, types in {"js": ("text/javascript", "application/javascript"), "css": ("text/css",),
                       "html": ("text/html",), "wasm": ("application/wasm",),
                       "onnx": ("application/octet-stream",), "glb": ("model/gltf-binary",)}.items():
        require(mime.get(ext) in types, f"Unexpected MIME for .{ext}")
    for name, path in files.items():
        require(path.stat().st_size and path.suffix[1:].lower() in mime, f"Empty or unmapped file: {name}")
        if path.suffix in (".onnx", ".wasm", ".glb"):
            with path.open("rb") as src:
                header = src.read(48)
            require(not header.startswith(b"version https://git-lfs"), f"Git LFS pointer: {name}")
            if path.suffix == ".wasm":
                require(header.startswith(b"\x00asm\x01\x00\x00\x00"), f"Invalid WebAssembly: {name}")
            elif path.suffix == ".glb":
                require(struct.unpack_from("<4sII", header) == (b"glTF", 2, path.stat().st_size),
                        f"Invalid GLB: {name}")
        if app:
            built = app / "Web" / name
            require(built.is_file() and built.stat().st_size, f"Missing from .app: Web/{name}")
            # Xcode may optimize image representations while copying resources.
            if path.suffix not in (".png", ".jpg", ".jpeg"):
                same = filecmp.cmp(path, built, shallow=False)
                if not same and path.suffix not in (".onnx", ".wasm", ".glb"):
                    same = text(path) == text(built)
                require(same, f"Different .app content: Web/{name}")
    print(f"Checked Yijing project, shared scheme, metadata, icon and {len(files)} offline resources.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, help="Also check a compiled Yijing.app directory")
    args = parser.parse_args()
    check_project()
    check_metadata(SOURCE)
    check_icon()
    if args.app:
        check_metadata(args.app, built=True)
    check_web(args.app)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError, ElementTree.ParseError,
            ExpatError, plistlib.InvalidFileException, struct.error) as exc:
        sys.exit(f"Yijing project check failed: {exc}")
