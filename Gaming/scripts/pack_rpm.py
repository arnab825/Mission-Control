#!/usr/bin/env python3
"""
pack_rpm.py — Pure-Python Cross-Platform Linux RPM Packager for Mission Control.
Runs natively on Windows without needing rpmbuild or fpm.
"""

import gzip
import hashlib
import io
import json
import os
import struct
import sys
import time
from pathlib import Path

RPM_LEAD_MAGIC = b"\xed\xab\xee\xdb"
RPM_HEADER_MAGIC = b"\x8e\xad\xe8\x01\x00\x00\x00\x00"

# RPM Header data types
RPM_INT16_TYPE = 3
RPM_INT32_TYPE = 4
RPM_STRING_TYPE = 6
RPM_BIN_TYPE = 7
RPM_STRING_ARRAY_TYPE = 8
RPM_I18NSTRING_TYPE = 9


def _align(buf: bytearray, alignment: int) -> None:
    rem = len(buf) % alignment
    if rem:
        buf.extend(b"\x00" * (alignment - rem))


def build_rpm_header(entries: list[tuple[int, int, object]]) -> bytes:
    """Build a binary RPM header from sorted (tag, type, value) entries."""
    entries = sorted(entries, key=lambda e: e[0])
    store = bytearray()
    index = bytearray()

    for tag, rtype, val in entries:
        if rtype == RPM_INT16_TYPE:
            vals = val if isinstance(val, (list, tuple)) else [val]
            _align(store, 2)
            offset = len(store)
            for v in vals:
                store.extend(struct.pack(">H", int(v) & 0xFFFF))
            count = len(vals)
        elif rtype == RPM_INT32_TYPE:
            vals = val if isinstance(val, (list, tuple)) else [val]
            _align(store, 4)
            offset = len(store)
            for v in vals:
                store.extend(struct.pack(">I", int(v) & 0xFFFFFFFF))
            count = len(vals)
        elif rtype == RPM_STRING_TYPE:
            offset = len(store)
            store.extend(str(val).encode("utf-8") + b"\x00")
            count = 1
        elif rtype in (RPM_STRING_ARRAY_TYPE, RPM_I18NSTRING_TYPE):
            vals = val if isinstance(val, (list, tuple)) else [val]
            offset = len(store)
            for v in vals:
                store.extend(str(v).encode("utf-8") + b"\x00")
            count = len(vals)
        elif rtype == RPM_BIN_TYPE:
            raw = bytes(val)  # type: ignore[arg-type]
            offset = len(store)
            store.extend(raw)
            count = len(raw)
        else:
            raise ValueError(f"Unsupported RPM type: {rtype}")

        index.extend(struct.pack(">IIII", tag, rtype, offset, count))

    header = bytearray(RPM_HEADER_MAGIC)
    header.extend(struct.pack(">II", len(entries), len(store)))
    header.extend(index)
    header.extend(store)
    return bytes(header)


def build_cpio_newc(items: list[tuple[str, bytes | None, int, int]]) -> bytes:
    """
    Build an SVR4 newc (070701) cpio archive.
    items: list of (archive_path_no_leading_slash, file_bytes_or_None_for_dir, mode, mtime)
    """
    out = bytearray()
    for ino, (rel_path, data, mode, mtime) in enumerate(items, start=1):
        name_bytes = rel_path.encode("utf-8") + b"\x00"
        filesize = len(data) if data is not None else 0
        nlink = 2 if data is None else 1
        hdr = (
            f"070701"
            f"{ino:08x}"
            f"{mode:08x}"
            f"{0:08x}"
            f"{0:08x}"
            f"{nlink:08x}"
            f"{mtime:08x}"
            f"{filesize:08x}"
            f"{0:08x}"
            f"{0:08x}"
            f"{0:08x}"
            f"{0:08x}"
            f"{len(name_bytes):08x}"
            f"{0:08x}"
        ).encode("ascii")
        out.extend(hdr)
        out.extend(name_bytes)
        _align(out, 4)
        if data:
            out.extend(data)
            _align(out, 4)

    trailer_name = b"TRAILER!!!\x00"
    trailer_hdr = (
        f"070701"
        f"{0:08x}{0:08x}{0:08x}{0:08x}{1:08x}{0:08x}{0:08x}"
        f"{0:08x}{0:08x}{0:08x}{0:08x}{len(trailer_name):08x}{0:08x}"
    ).encode("ascii")
    out.extend(trailer_hdr)
    out.extend(trailer_name)
    _align(out, 4)
    return bytes(out)


def pack_rpm(linux_unpacked_dir: Path, output_rpm_path: Path, version: str) -> None:
    print(f"[RPM] Packaging '{linux_unpacked_dir}' into '{output_rpm_path}' (v{version})...")
    if not linux_unpacked_dir.exists():
        raise FileNotFoundError(f"Linux unpacked directory not found at {linux_unpacked_dir}")

    now = int(time.time())
    install_prefix = "opt/Mission Control"

    cpio_items: list[tuple[str, bytes | None, int, int]] = []
    dir_names: list[str] = []
    dir_index_map: dict[str, int] = {}

    def get_dir_idx(d: str) -> int:
        if d not in dir_index_map:
            dir_index_map[d] = len(dir_names)
            dir_names.append(d)
        return dir_index_map[d]

    file_sizes: list[int] = []
    file_modes: list[int] = []
    file_rdevs: list[int] = []
    file_mtimes: list[int] = []
    file_md5s: list[str] = []
    file_linktos: list[str] = []
    file_flags: list[int] = []
    file_users: list[str] = []
    file_groups: list[str] = []
    file_devices: list[int] = []
    file_inodes: list[int] = []
    file_langs: list[str] = []
    dir_indexes: list[int] = []
    base_names: list[str] = []

    inode_counter = 1

    def add_entry(abs_unix_path: str, data: bytes | None, mode: int, mtime: int) -> None:
        nonlocal inode_counter
        rel_cpio = "." + abs_unix_path  # e.g. ./opt/Mission Control/...
        cpio_items.append((rel_cpio, data, mode, mtime))

        parent_dir, base = os.path.split(abs_unix_path)
        parent_with_slash = parent_dir.rstrip("/") + "/"
        dir_indexes.append(get_dir_idx(parent_with_slash))
        base_names.append(base)

        size = len(data) if data is not None else 0
        file_sizes.append(size)
        file_modes.append(mode)
        file_rdevs.append(0)
        file_mtimes.append(mtime)
        file_md5s.append(hashlib.md5(data).hexdigest() if data is not None else "")
        file_linktos.append("")
        file_flags.append(0)
        file_users.append("root")
        file_groups.append("root")
        file_devices.append(1)
        file_inodes.append(inode_counter)
        file_langs.append("")
        inode_counter += 1

    add_entry(f"/{install_prefix}", None, 0o040755, now)

    for root, dirs, files in os.walk(linux_unpacked_dir):
        dirs.sort()
        files.sort()
        rel_root = os.path.relpath(root, linux_unpacked_dir)
        unix_dir = (
            f"/{install_prefix}"
            if rel_root == "."
            else f"/{install_prefix}/{rel_root.replace(os.sep, '/')}"
        )

        if rel_root != ".":
            add_entry(unix_dir, None, 0o040755, now)

        for fname in files:
            fpath = Path(root) / fname
            data = fpath.read_bytes()
            is_exec = (
                fname in ("mission-control-frontend", "chrome-sandbox", "chrome_crashpad_handler", "MissionControlBackend")
                or fname.endswith((".so", ".sh"))
                or ".so." in fname
            )
            mode = 0o100755 if is_exec else 0o100644
            add_entry(f"{unix_dir}/{fname}", data, mode, int(fpath.stat().st_mtime))

    desktop_bytes = (
        "[Desktop Entry]\n"
        "Name=Mission Control\n"
        "Comment=Mission Control desktop app for gamers.\n"
        f'Exec="/{install_prefix}/mission-control-frontend" %U\n'
        "Terminal=false\n"
        "Type=Application\n"
        "Icon=missioncontrol\n"
        "Categories=Utility;Game;\n"
    ).encode("utf-8")
    add_entry("/usr/share/applications/missioncontrol.desktop", desktop_bytes, 0o100644, now)

    icon_src = Path(__file__).resolve().parent.parent / "frontend" / "public" / "logo.png"
    if icon_src.exists():
        add_entry("/usr/share/icons/hicolor/256x256/apps/missioncontrol.png", icon_src.read_bytes(), 0o100644, now)

    cpio_bytes = build_cpio_newc(cpio_items)
    gz_buf = io.BytesIO()
    with gzip.GzipFile(fileobj=gz_buf, mode="wb", compresslevel=6, mtime=0) as gz:
        gz.write(cpio_bytes)
    payload = gz_buf.getvalue()

    total_uncompressed = sum(file_sizes)

    main_header = build_rpm_header([
        (100, RPM_STRING_ARRAY_TYPE, ["C"]),
        (1000, RPM_STRING_TYPE, "mission-control"),
        (1001, RPM_STRING_TYPE, version),
        (1002, RPM_STRING_TYPE, "1"),
        (1004, RPM_I18NSTRING_TYPE, ["Mission Control desktop app for gamers."]),
        (1005, RPM_I18NSTRING_TYPE, ["Mission Control desktop app for gamers."]),
        (1009, RPM_INT32_TYPE, total_uncompressed),
        (1014, RPM_STRING_TYPE, "Apache-2.0"),
        (1016, RPM_I18NSTRING_TYPE, ["Applications/System"]),
        (1021, RPM_STRING_TYPE, "linux"),
        (1022, RPM_STRING_TYPE, "x86_64"),
        (1028, RPM_INT32_TYPE, file_sizes),
        (1030, RPM_INT16_TYPE, file_modes),
        (1033, RPM_INT16_TYPE, file_rdevs),
        (1034, RPM_INT32_TYPE, file_mtimes),
        (1035, RPM_STRING_ARRAY_TYPE, file_md5s),
        (1036, RPM_STRING_ARRAY_TYPE, file_linktos),
        (1037, RPM_INT32_TYPE, file_flags),
        (1039, RPM_STRING_ARRAY_TYPE, file_users),
        (1040, RPM_STRING_ARRAY_TYPE, file_groups),
        (1048, RPM_INT32_TYPE, [0x0100000A, 0x0100000A]),
        (1049, RPM_STRING_ARRAY_TYPE, ["rpmlib(CompressedFileNames)", "rpmlib(PayloadFilesHavePrefix)"]),
        (1050, RPM_STRING_ARRAY_TYPE, ["3.0.4-1", "4.0-1"]),
        (1095, RPM_INT32_TYPE, file_devices),
        (1096, RPM_INT32_TYPE, file_inodes),
        (1097, RPM_STRING_ARRAY_TYPE, file_langs),
        (1116, RPM_INT32_TYPE, dir_indexes),
        (1117, RPM_STRING_ARRAY_TYPE, base_names),
        (1118, RPM_STRING_ARRAY_TYPE, dir_names),
        (1124, RPM_STRING_TYPE, "cpio"),
        (1125, RPM_STRING_TYPE, "gzip"),
        (1126, RPM_STRING_TYPE, "6"),
    ])

    sha1_hex = hashlib.sha1(main_header).hexdigest()
    md5_raw = hashlib.md5(main_header + payload).digest()
    sig_header = bytearray(build_rpm_header([
        (269, RPM_STRING_TYPE, sha1_hex),
        (1000, RPM_INT32_TYPE, len(main_header) + len(payload)),
        (1004, RPM_BIN_TYPE, md5_raw),
        (1007, RPM_INT32_TYPE, len(cpio_bytes)),
    ]))
    _align(sig_header, 8)

    pkg_name = f"mission-control-{version}-1".encode("utf-8")[:65]
    lead = struct.pack(
        ">4sBBHH66sHH16s",
        RPM_LEAD_MAGIC,
        3,
        0,
        0,  # binary package
        1,  # x86/x86_64
        pkg_name.ljust(66, b"\x00"),
        1,  # Linux
        5,  # header signature
        b"\x00" * 16,
    )

    output_rpm_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_rpm_path, "wb") as f:
        f.write(lead)
        f.write(sig_header)
        f.write(main_header)
        f.write(payload)

    mb = output_rpm_path.stat().st_size / (1024 * 1024)
    print(f"[RPM] Successfully packaged {output_rpm_path.name} ({mb:.2f} MB)")


def main() -> None:
    script_dir = Path(__file__).resolve().parent
    frontend_dir = script_dir.parent / "frontend"
    dist_dir = frontend_dir / "out" / "dist"
    pkg_json = frontend_dir / "package.json"

    version = "4.2.6"
    if pkg_json.exists():
        version = json.loads(pkg_json.read_text(encoding="utf-8")).get("version", version)

    linux_unpacked = dist_dir / "linux-unpacked"
    out_rpm = dist_dir / f"MissionControl-Linux-{version}.rpm"
    pack_rpm(linux_unpacked, out_rpm, version)


if __name__ == "__main__":
    main()
