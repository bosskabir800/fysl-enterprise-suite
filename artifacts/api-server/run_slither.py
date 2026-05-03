#!/usr/bin/env python3
"""
Slither analyzer script for Ethereum contract security analysis.
Usage: python3 run_slither.py <solidity_project_dir>
Outputs: JSON report to stdout
"""

import sys
import os
import json
import subprocess
import re


def find_pragma_version(project_dir: str) -> str | None:
    """Extract the highest pragma solidity version from .sol files."""
    version_pattern = re.compile(
        r"pragma\s+solidity\s+[\^~>=<]*\s*(\d+\.\d+\.\d+)"
    )
    versions = []
    for root, _, files in os.walk(project_dir):
        for fname in files:
            if fname.endswith(".sol"):
                fpath = os.path.join(root, fname)
                try:
                    with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                        content = f.read()
                    matches = version_pattern.findall(content)
                    versions.extend(matches)
                except Exception:
                    pass
    if not versions:
        return None
    # Return the highest version found
    def version_tuple(v: str):
        return tuple(int(x) for x in v.split("."))
    return max(versions, key=version_tuple)


def run_command(cmd: list[str], cwd: str | None = None, env: dict | None = None) -> tuple[int, str, str]:
    result = subprocess.run(
        cmd,
        cwd=cwd,
        capture_output=True,
        text=True,
        env=env or os.environ.copy(),
    )
    return result.returncode, result.stdout, result.stderr


def setup_solc(version: str) -> None:
    """Install and activate the given solc version via solc-select."""
    # Check if already installed
    rc, out, _ = run_command(["solc-select", "versions"])
    installed = version in out if rc == 0 else False

    if not installed:
        rc, out, err = run_command(["solc-select", "install", version])
        if rc != 0:
            raise RuntimeError(f"solc-select install {version} failed: {err}")

    rc, out, err = run_command(["solc-select", "use", version])
    if rc != 0:
        raise RuntimeError(f"solc-select use {version} failed: {err}")


def run_slither(project_dir: str) -> dict:
    """Run slither and return parsed JSON output."""
    output_file = os.path.join(project_dir, "slither-output.json")

    env = os.environ.copy()

    rc, stdout, stderr = run_command(
        ["slither", ".", "--json", "slither-output.json"],
        cwd=project_dir,
        env=env,
    )

    # Slither exits with non-zero when findings exist — that's expected
    # Only fail if the output file wasn't created
    if not os.path.exists(output_file):
        raise RuntimeError(
            f"Slither did not produce output file.\nstdout: {stdout}\nstderr: {stderr}"
        )

    with open(output_file, "r", encoding="utf-8") as f:
        return json.load(f)


def main():
    if len(sys.argv) < 2:
        print(
            json.dumps({"error": "Usage: run_slither.py <project_dir>"}),
            file=sys.stdout,
        )
        sys.exit(1)

    project_dir = sys.argv[1]

    if not os.path.isdir(project_dir):
        print(
            json.dumps({"error": f"Directory not found: {project_dir}"}),
            file=sys.stdout,
        )
        sys.exit(1)

    try:
        version = find_pragma_version(project_dir)
        if version:
            setup_solc(version)

        result = run_slither(project_dir)
        print(json.dumps(result))
        sys.exit(0)

    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stdout)
        sys.exit(1)


if __name__ == "__main__":
    main()
