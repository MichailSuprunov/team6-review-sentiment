"""Prepare English reviews as [text, class, group] JSONL. Requires pyarrow."""
import argparse
import json
import runpy
from pathlib import Path

import pyarrow.parquet as pq

helpers = runpy.run_path(str(Path(__file__).with_name("prepare-datasets.py")))
clean, label_from_stars = helpers["clean"], helpers["label_from_stars"]


def source_rows(source, path):
    if path.suffix != ".parquet":
        with path.open(encoding="utf-8") as stream:
            yield from map(json.loads, stream)
        return
    columns = {
        "amazon": ["text", "label"],
        "clothing": ["review_text", "rating", "clothing_id"],
        "yelp": ["text", "label"],
    }[source]
    for batch in pq.ParquetFile(path).iter_batches(batch_size=4096, columns=columns):
        yield from batch.to_pylist()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=["amazon", "clothing", "yelp"])
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with args.output.open("w", encoding="utf-8") as output:
        for item in source_rows(args.source, args.input):
            if args.source == "clothing":
                text, stars, group = item["review_text"], item["rating"], str(item["clothing_id"])
            elif "review_body" in item:
                text, stars, group = item["review_body"], item["stars"], item.get("product_id", "")
            else:
                text, stars, group = item["text"], item["label"] + 1, ""
            text = clean(text)
            label = label_from_stars(stars)
            if text and label is not None:
                output.write(json.dumps([text, label, group], ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
