#!/usr/bin/env python3
"""Build or replay the V2 open-project installer without changing V1."""

import argparse
import hashlib
from pathlib import Path

import build_open_projects_installer as legacy


FILES = legacy.FILES
TEMPLATE = legacy.TEMPLATE
ARCHIVE = "releases/install_nexvia_open_projects_update_v2.py"
# Frozen after runtime and complete-release review. Explicit source_root builds
# remain available for development; default builds replay this immutable release.
ARCHIVE_SHA256 = "001e23471ec946fbc452644338e9e2b469471b2046382c828eb1b83318afa33a"


def build(output, source_root=None):
    root = Path(source_root) if source_root is not None else Path(__file__).resolve().parent
    if source_root is None and ARCHIVE_SHA256 is not None:
        raw = (root / ARCHIVE).read_bytes()
        if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA256:
            raise ValueError("The immutable V2 open-project installer changed.")
        return legacy._publish(output, raw.decode("utf-8"), root)
    # An explicit root is intentional: default V1 builds replay their own archive.
    return legacy.build(output, source_root=root)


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
