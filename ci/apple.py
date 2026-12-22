"""GitHub macOS runner entry points for an isolated simulator and TestFlight Internal Only."""
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
ARCHIVE = BUILD / "Yijing.xcarchive"
APP = ARCHIVE / "Products/Applications/Yijing.app"
XCODE = ["xcodebuild", "-project", "Yijing.xcodeproj", "-scheme", "Yijing",
         "-derivedDataPath", str(BUILD / "DerivedData"), "-quiet"]


def run(*args, **opts):
    subprocess.run(args, check=True, cwd=ROOT, **opts)


def output(*args):
    return subprocess.check_output(args, text=True, cwd=ROOT).strip()


def value(name, pattern):
    text = os.environ.get(name, "").strip()
    if not re.fullmatch(pattern, text):
        raise SystemExit(f"Missing or invalid {name}. See the repository README.")
    return text


def identity():
    return (value("APPLE_TEAM_ID", r"[A-Z0-9]{10}"),
            value("IOS_BUNDLE_ID", r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"))


def build_number():
    number = int(value("GITHUB_RUN_NUMBER", r"[1-9][0-9]*")) + 2
    attempt = int(value("GITHUB_RUN_ATTEMPT", r"[1-9][0-9]*"))
    if number > 9999 or attempt > 99:
        raise SystemExit("Update build numbering before continuing.")
    return f"{number}.{attempt}"


def check_app(app):
    run(sys.executable, "ci/check_project.py", "--app", str(app))
    with (app / "Info.plist").open("rb") as stream:
        return plistlib.load(stream)


def simulator():
    # Create a new device even if the same runtime already has a booted iPhone.
    sim = ["xcrun", "simctl"]
    devices = json.loads(output(*sim, "list", "devices", "available", "-j"))["devices"]
    choices = []
    for runtime, models in devices.items():
        if ".SimRuntime.iOS-" not in runtime:
            continue
        version = tuple(map(int, runtime.split(".iOS-")[-1].split("-")))
        for model in models:
            kind = model.get("deviceTypeIdentifier", "")
            if ".iPhone-" in kind:
                choices.append((version, runtime, kind))
    if not choices:
        raise SystemExit("No iPhone simulator available in the macOS image.")
    _, runtime, model = max(choices)
    udid = output(*sim, "create", "YijingCheck", model, runtime)
    try:
        run(*sim, "boot", udid)
        run(*XCODE, "-configuration", "Debug", "-destination", f"platform=iOS Simulator,id={udid}",
            "CODE_SIGN_IDENTITY=-", "build")
        app = BUILD / "DerivedData/Build/Products/Debug-iphonesimulator/Yijing.app"
        info = check_app(app)
        identifier = info["CFBundleIdentifier"]
        run(*sim, "bootstatus", udid, "-b", timeout=180)
        run(*sim, "install", udid, str(app))
        run(*sim, "launch", udid, identifier, "-YijingSmoke")
        container = Path(output(*sim, "get_app_container", udid, identifier, "data"))
        status = container / "tmp/closet-ready.txt"
        for _ in range(60):
            if status.is_file():
                break
            time.sleep(1)
        time.sleep(2)
        run(*sim, "io", udid, "screenshot", str(BUILD / "iPhone.png"))
        result = status.read_text().strip() if status.is_file() else "no-response"
        if result != "ready":
            raise SystemExit(f"iPhone startup failed ({result}). Check the screenshot.")
        print("iPhone simulator loaded the wardrobe, local store, five tabs and six sample images.")
    finally:
        subprocess.run([*sim, "shutdown", udid], check=False)
        subprocess.run([*sim, "delete", udid], check=False)


def device():
    archive(distribute=False)


def archive(distribute=True):
    settings = []
    if distribute:
        team, bundle = identity()
        number = build_number()
        settings = [f"DEVELOPMENT_TEAM={team}", f"PRODUCT_BUNDLE_IDENTIFIER={bundle}",
                    f"CURRENT_PROJECT_VERSION={number}"]
    # The app has no additional entitlements. Xcode will sign on export using
    # Apple's cloud-managed distribution certificate, without a local .p12.
    run(*XCODE, "-configuration", "Release", "-destination", "generic/platform=iOS",
        "-archivePath", str(ARCHIVE), "CODE_SIGNING_ALLOWED=NO", "CODE_SIGNING_REQUIRED=NO",
        *settings, "archive")
    info = check_app(APP)
    if distribute and (info["CFBundleIdentifier"] != bundle or info["CFBundleVersion"] != number):
        raise SystemExit("Archive identifier or build number mismatch. Stopping before upload.")
    executable = str(APP / info["CFBundleExecutable"])
    run("xcrun", "lipo", executable, "-verify_arch", "arm64")
    if info.get("DTPlatformName") != "iphoneos" or "iPhoneOS" not in info["CFBundleSupportedPlatforms"]:
        raise SystemExit("Expected iPhoneOS device output, got another platform.")
    print(f"Verified arm64 iPhoneOS Release {info['CFBundleShortVersionString']} ({info['CFBundleVersion']}).")


def upload():
    team, _ = identity()
    key_id = value("ASC_KEY_ID", r"[A-Z0-9]{10}")
    issuer = value("ASC_ISSUER_ID", r"(?i)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
    private_key = os.environ.pop("ASC_PRIVATE_KEY", "").strip().replace("\r\n", "\n")
    if not private_key.startswith("-----BEGIN PRIVATE KEY-----\n") or not private_key.endswith("\n-----END PRIVATE KEY-----"):
        raise SystemExit("ASC_PRIVATE_KEY needs the complete multi-line App Store Connect .p8 file.")
    if not APP.is_dir():
        raise SystemExit("Archive is missing.")
    with tempfile.TemporaryDirectory(prefix="yijing-") as folder:
        path = Path(folder) / f"AuthKey_{key_id}.p8"
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as key:
            key.write(private_key + "\n")
        options = Path(folder) / "ExportOptions.plist"
        options.write_bytes(plistlib.dumps({
            "method": "app-store-connect", "destination": "upload", "teamID": team,
            "signingStyle": "automatic", "manageAppVersionAndBuildNumber": False,
            "testFlightInternalTestingOnly": True, "uploadSymbols": True,
        }))
        run("xcodebuild", "-exportArchive", "-archivePath", str(ARCHIVE),
            "-exportOptionsPlist", str(options), "-exportPath", str(BUILD / "export"),
            "-allowProvisioningUpdates", "-authenticationKeyPath", str(path),
            "-authenticationKeyID", key_id, "-authenticationKeyIssuerID", issuer)
    print("Upload finished. Check Apple processing and internal testing in App Store Connect.")


if __name__ == "__main__":
    modes = {"simulator": simulator, "device": device, "archive": archive, "upload": upload}
    if len(sys.argv) != 2 or sys.argv[1] not in modes:
        raise SystemExit("Usage: python3 ci/apple.py simulator|device|archive|upload")
    if sys.platform != "darwin" or os.getenv("GITHUB_ACTIONS") != "true":
        raise SystemExit("Use the GitHub Actions macOS runner for this command.")
    if sys.argv[1] in ("archive", "upload") and (os.getenv("GITHUB_REF") != "refs/heads/main"
                                      or os.getenv("GITHUB_EVENT_NAME") != "workflow_dispatch"):
        raise SystemExit("TestFlight is available only for a manual run on main.")
    BUILD.mkdir(exist_ok=True)
    if sys.argv[1] != "upload":
        run("xcodebuild", "-version")
        sdk = output("xcrun", "--sdk", "iphoneos", "--show-sdk-version")
        if int(sdk.split(".")[0]) < 26:
            raise SystemExit("iOS 26 SDK or later required.")
    modes[sys.argv[1]]()
