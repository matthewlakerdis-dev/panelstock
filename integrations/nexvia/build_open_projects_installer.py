#!/usr/bin/env python3
"""Build the two-module open-project update without changing released installers."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile


FILES = frozenset({"nexvia_projects.py", "nexvia_requests.py"})
TEMPLATE = "install_nexvia_open_projects_update.py"
ARCHIVE = "releases/install_nexvia_open_projects_update_v1.py"
# Frozen after runtime and complete-release review. Explicit source_root builds
# remain available for development; default builds replay this immutable release.
ARCHIVE_SHA256 = "d35b78fa69d2293b8364c0477c7c9605ee9042ff85e3a0da6caf5e4479147885"


def _publish(output, source, source_root):
    output = Path(output)
    if output.is_symlink():
        raise ValueError("The installer destination must not be a symlink.")
    roots = {Path(__file__).resolve().parent / "releases", Path(source_root) / "releases"}
    for directory in roots:
        for archive in directory.glob("*.py"):
            if output.resolve() == archive.resolve() or (
                    output.exists() and archive.exists() and os.path.samefile(output, archive)):
                raise ValueError("An existing reviewed installer archive must not be overwritten.")
    raw = source.encode("utf-8")
    descriptor, temporary = tempfile.mkstemp(prefix=".nexvia-open-projects-release-", dir=output.parent)
    try:
        os.fchmod(descriptor, 0o644)
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, output)
        directory = os.open(output.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return hashlib.sha256(raw).hexdigest(), len(raw)


def build(output, source_root=None):
    root = Path(source_root) if source_root is not None else Path(__file__).resolve().parent
    if source_root is None and ARCHIVE_SHA256 is not None:
        raw = (root / ARCHIVE).read_bytes()
        if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA256:
            raise ValueError("The immutable open-project installer changed.")
        return _publish(output, raw.decode("utf-8"), root)
    template = (root / TEMPLATE).read_text(encoding="utf-8")
    marker = 'BUNDLE_BASE64 = ""'
    if template.count(marker) != 1:
        raise ValueError("Installer template has an unexpected payload marker.")
    namespace = {"__name__": "open_projects_packaging_validation"}
    exec(compile(template, TEMPLATE, "exec"), namespace)
    if set(namespace.get("FILES", ())) != FILES:
        raise ValueError("The open-project installer must contain exactly the two reviewed modules.")
    files = {name: (root / name).read_bytes() for name in sorted(FILES)}
    for name, raw in files.items():
        compile(raw, name, "exec")
    bundle = {name: {"sha256": hashlib.sha256(raw).hexdigest(),
                     "contentBase64": base64.b64encode(raw).decode("ascii")}
              for name, raw in files.items()}
    encoded = base64.b64encode(json.dumps(bundle, sort_keys=True,
                                          separators=(",", ":")).encode("ascii")).decode("ascii")
    source = template.replace(marker, "BUNDLE_BASE64 = " + repr(encoded))
    namespace = {"__name__": "open_projects_packaged_validation"}
    exec(compile(source, TEMPLATE, "exec"), namespace)
    try:
        decoded = namespace["decoded_payload"]()
    except Exception:
        raise ValueError("Packaged open-project installer contents are invalid.") from None
    if decoded != files:
        raise ValueError("Packaged installer differs from the reviewed runtime modules.")
    return _publish(output, source, root)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    checksum, size = build(args.output)
    print("Built:", args.output)
    print("Bytes:", size)
    print("SHA-256:", checksum)


if __name__ == "__main__":
    main()
