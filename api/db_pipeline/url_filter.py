import json
import logging
import re
from pathlib import Path

logger = logging.getLogger(__name__)

FILTER_PATH = Path(__file__).with_name("url_filters.json")


def parse_markdown_metadata(text: str) -> tuple[dict, str]:
    """Extract frontmatter or leading heading metadata from Markdown."""
    metadata = {}
    front_matter = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text, re.DOTALL)
    if front_matter:
        section = front_matter.group(1)
        for line in section.splitlines():
            if not line.strip() or ":" not in line:
                continue
            key, value = line.split(":", 1)
            key = key.strip().lower().replace("-", "_")
            value = value.strip().strip('"\'')
            if key and value:
                metadata[key] = value
        text = text[front_matter.end():]

    title_match = re.search(r"^\s*#\s+(.+?)\s*$", text, re.MULTILINE)
    if title_match and "title" not in metadata:
        metadata["title"] = title_match.group(1).strip()
    return metadata, text


def load_url_filters() -> list[str]:
    with FILTER_PATH.open(encoding="utf-8") as handle:
        config = json.load(handle)
    if not isinstance(config, dict):
        raise ValueError(f"URL filter configuration must be an object: {FILTER_PATH}")
    filters = config.get("include_url_substrings")
    if not isinstance(filters, list) or not filters or any(
        not isinstance(value, str) or not value.strip() for value in filters
    ):
        raise ValueError(f"include_url_substrings must be a non-empty list of non-empty strings: {FILTER_PATH}")
    return filters


def matches_url_filter(metadata: dict, filters: list[str]) -> bool:
    url = metadata.get("url") or metadata.get("source_url") or ""
    return isinstance(url, str) and any(value in url for value in filters)


def filter_documents(documents: list, filters: list[str]) -> list:
    selected = [
        doc for doc in documents
        if isinstance(doc, dict)
        and isinstance(doc.get("metadata"), dict)
        and matches_url_filter(doc["metadata"], filters)
    ]
    logger.info("URL filter selected %s of %s documents", len(selected), len(documents))
    return selected
