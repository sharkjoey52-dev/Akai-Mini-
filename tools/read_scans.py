"""Turn every PDF / photo in scans/ into a MusicXML file in songs/."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

PHOTOS = {".jpg", ".jpeg", ".png", ".heic"}


def clean_photo(source, target):
    """Turn a phone photo into something closer to a flat scan."""
    if source.suffix.lower() == ".heic":
        from pillow_heif import register_heif_opener
        register_heif_opener()
    image = ImageOps.exif_transpose(Image.open(source)).convert("L")
    # Small images are hard to read, huge ones are refused
    scale = min(max(1.0, 2400 / max(image.size)), 4200 / max(image.size))
    if scale != 1.0:
        image = image.resize((int(image.width * scale), int(image.height * scale)), Image.LANCZOS)
    # Even out shadows: divide by an estimate of the paper's brightness
    paper = (image.resize((image.width // 8, image.height // 8))
             .filter(ImageFilter.MaxFilter(5))
             .filter(ImageFilter.GaussianBlur(6))
             .resize(image.size))
    flat = np.array(image, float) / np.maximum(np.array(paper, float), 1) * 255
    Image.fromarray(np.clip(flat, 0, 255).astype("uint8")).save(target)


def read(audiveris, source, work):
    """Return the MusicXML files Audiveris makes from one scan."""
    attempts = [source]
    if source.suffix.lower() in PHOTOS:
        cleaned = work / "cleaned.png"
        clean_photo(source, cleaned)
        attempts = [cleaned]
    for number, attempt in enumerate(attempts):
        out = work / f"out{number}"
        subprocess.run([audiveris, "-batch", "-transcribe", "-export", "-output", str(out), str(attempt)],
                       timeout=900, check=False)
        found = sorted(out.rglob("*.mxl"))
        if found:
            return found
    return []


def main(audiveris):
    scans, songs = Path("scans"), Path("songs")
    index = songs / "index.json"
    old = json.loads(index.read_text()) if index.exists() else []
    new = []
    for source in sorted(scans.iterdir()):
        if source.suffix.lower() not in PHOTOS | {".pdf"}:
            continue
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        done = [e for e in old if e["source"] == source.name and e["hash"] == digest]
        if done:
            new += done
            continue
        print(f"Reading {source.name}", flush=True)
        slug = re.sub(r"[^A-Za-z0-9]+", "-", source.stem).strip("-") or "song"
        entry = {"name": source.stem, "source": source.name, "hash": digest}
        try:
            with tempfile.TemporaryDirectory() as folder:
                found = read(audiveris, source, Path(folder))
                for i, mxl in enumerate(found):
                    file = f"{slug}-{digest[:6]}-{i + 1}.mxl"
                    shutil.copy(mxl, songs / file)
                    part = f" (part {i + 1})" if len(found) > 1 else ""
                    new.append({**entry, "name": source.stem + part, "file": file})
        except Exception as error:  # one bad file must not stop the rest
            print(f"Failed: {error}")
            found = []
        if not found:
            new.append({**entry, "file": None})

    keep = {e["file"] for e in new if e["file"]}
    for mxl in songs.glob("*.mxl"):
        if mxl.name not in keep:
            mxl.unlink()
    index.write_text(json.dumps(new, indent=2) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
