"""Convert Kaspi CSV and Geo Reviews Parquet into text/label JSONL for Node training."""
import argparse
import csv
import html
import json
import random
import re
from pathlib import Path


def label_from_stars(value):
    try:
        stars = float(value)
    except (ValueError, TypeError):
        return None
    if stars not in (1, 2, 3, 4, 5):
        return None
    return 2 if stars <= 2 else 1 if stars == 3 else 0


def clean(value):
    return " ".join(re.sub(r"<[^>]*>", " ", html.unescape(value or "")).split())[:4000]


def kaspi_rows(source):
    with source.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["language"] != "russian":
                continue
            text = clean(row["text"])
            parts = [text]
            for name in ("plus", "minus"):
                part = clean(row[name])
                if part and part not in parts:
                    parts.append(part)
            yield ". ".join(part for part in parts if part), label_from_stars(row["rating"]), ""


def geo_rows(source):
    import pyarrow.parquet as pq

    parquet = pq.ParquetFile(source)
    columns = ["text", "rating", "name_ru", "address"]
    for batch in parquet.iter_batches(columns=columns):
        for row in batch.to_pylist():
            group = (row["name_ru"] or "") + "|" + (row["address"] or "")
            yield clean(row["text"]), label_from_stars(row["rating"]), group


def write_rows(target, rows, limit=None):
    counts = [0, 0, 0]
    samples = [[], [], []]
    randomizer = random.Random(6006)
    with target.open("w", encoding="utf-8", newline="\n") as out:
        for text, label, group in rows:
            if label is None or not re.search("[а-яё]", text, re.I):
                continue
            counts[label] += 1
            row = [text, label, group]
            if limit is None:
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
            elif len(samples[label]) < limit:
                samples[label].append(row)
            else:
                index = randomizer.randrange(counts[label])
                if index < limit:
                    samples[label][index] = row
        if limit is not None:
            for group in samples:
                for row in group:
                    out.write(json.dumps(row, ensure_ascii=False) + "\n")
    retained = [len(rows) for rows in samples] if limit is not None else counts
    print(target.name, "eligible:", counts, "retained:", retained, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kaspi", type=Path, required=True)
    parser.add_argument("--geo", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    write_rows(args.output / "kaspi.jsonl", kaspi_rows(args.kaspi))
    write_rows(args.output / "geo.jsonl", geo_rows(args.geo), limit=50000)
