import json

import pytest

from api.db_pipeline import (
    extract_docx,
    extract_references,
    generate_questions_json,
    index_chromadb_json,
    review_document_text,
    url_filter,
)


def _markdown(url, body="Content"):
    return f'---\nurl: "{url}"\n---\n# Title\n{body}\n'


def test_extract_only_matching_source_urls(tmp_path, monkeypatch):
    documents = tmp_path / "documents"
    documents.mkdir()
    (documents / "nutrition.md").write_text(_markdown("https://example.test/fr/nutrition/page"), encoding="utf-8")
    (documents / "sante.md").write_text(_markdown("https://example.test/fr/sante/page"), encoding="utf-8")
    (documents / "tendances.md").write_text(_markdown("https://example.test/fr/tendances/page"), encoding="utf-8")
    (documents / "other.md").write_text(
        _markdown("https://example.test/fr/other/page", "https://example.test/fr/nutrition/page"), encoding="utf-8"
    )
    (documents / "missing.md").write_text("# No URL\n/nutrition/", encoding="utf-8")
    monkeypatch.setattr(extract_references, "extract_titles_from_url", lambda url: ("", ""))
    monkeypatch.setattr(extract_docx, "_write_progress_snapshot", lambda *args: None)
    monkeypatch.setattr(extract_references, "_write_progress_snapshot", lambda *args: None)
    monkeypatch.delenv("NUTRIFAQ_PROCESS_ONLY_NEW_FILES", raising=False)

    extract_docx.extract_all_documents(documents)
    references = extract_references.process_documents(documents)

    assert {path.name for path in (tmp_path / "transcripts").iterdir()} == {
        "nutrition.txt", "sante.txt", "tendances.txt"
    }
    assert {doc["filename"] for doc in references} == {"nutrition.md", "sante.md", "tendances.md"}


def test_review_and_index_filter_stale_documents(tmp_path, monkeypatch):
    documents = [
        {"filename": "allowed.md", "text": "Allowed content", "metadata": {"source_url": "https://x/sante/a"}},
        {"filename": "excluded.md", "text": "Excluded content", "metadata": {"url": "https://x/other/a"}},
        {"filename": "missing.md", "text": "Missing URL", "metadata": {}},
    ]
    (tmp_path / "references.json").write_text(json.dumps({"documents": documents}), encoding="utf-8")
    monkeypatch.delenv("NUTRIFAQ_PROCESS_ONLY_NEW_FILES", raising=False)
    monkeypatch.setattr(review_document_text, "get_gateway_client", lambda: object())
    prompts = []
    def review(**kwargs):
        prompts.append(kwargs["prompt"])
        return '{"relevant": true, "key_points": ["Allowed content"]}'
    monkeypatch.setattr(review_document_text, "create_chat_completion_text", review)
    monkeypatch.setattr(review_document_text, "_write_progress_snapshot", lambda *args: None)

    payload = review_document_text.review_document_text(tmp_path, llm_model="test")
    assert [doc["filename"] for doc in payload["documents"]] == ["allowed.md"]
    assert len(prompts) == 1 and "Allowed content" in prompts[0]

    # Previously reviewed content must not bypass the filter.
    payload["documents"].append({**documents[1], "relevant": True, "key_points": ["Excluded content"]})
    (tmp_path / "reviewed_documents.json").write_text(json.dumps(payload), encoding="utf-8")
    embedded = []
    class Collection:
        name = "test"
        def add(self, **kwargs):
            self.added = kwargs
        def count(self):
            return len(self.added["ids"])
    collection = Collection()
    monkeypatch.setattr(index_chromadb_json, "_reset_chroma_directory", lambda path: True)
    monkeypatch.setattr(index_chromadb_json, "init_chromadb", lambda path: (None, collection))
    monkeypatch.setattr(index_chromadb_json, "get_embeddings", lambda chunks: embedded.extend(chunks) or [[0.1] for _ in chunks])
    monkeypatch.setattr(index_chromadb_json, "_write_progress_snapshot", lambda *args: None)
    monkeypatch.setattr(index_chromadb_json.time, "sleep", lambda delay: None)

    index_chromadb_json.index_chromadb_json(tmp_path)

    assert embedded == ["Allowed content"]
    assert collection.added["ids"] == ["allowed.md_chunk0"]

    payload["documents"] = payload["documents"][1:]
    (tmp_path / "reviewed_documents.json").write_text(json.dumps(payload), encoding="utf-8")
    with pytest.raises(RuntimeError, match="No documents match the URL filter"):
        index_chromadb_json.index_chromadb_json(tmp_path)
    assert embedded == ["Allowed content"]


def test_question_generation_filters_existing_reviewed_documents(tmp_path, monkeypatch):
    documents = [
        {"filename": "allowed.md", "metadata": {"url": "https://x/tendances/a"}},
        {"filename": "excluded.md", "metadata": {"url": "https://x/other/a"}},
    ]
    (tmp_path / "reviewed_documents.json").write_text(json.dumps({"documents": documents}), encoding="utf-8")
    monkeypatch.delenv("NUTRIFAQ_PROCESS_ONLY_NEW_FILES", raising=False)
    monkeypatch.setattr(generate_questions_json, "get_gateway_client", lambda: object())
    monkeypatch.setattr(generate_questions_json, "_write_progress_snapshot", lambda *args: None)
    processed = []
    def generate(doc, **kwargs):
        processed.append(doc["filename"])
        return {"document_id": doc["filename"]}, 0
    monkeypatch.setattr(generate_questions_json, "_generate_questions_for_document", generate)

    generate_questions_json.generate_questions_json(tmp_path, llm_model="test")
    assert processed == ["allowed.md"]


@pytest.mark.parametrize("config", [{}, {"include_url_substrings": []}, {"include_url_substrings": [""]}])
def test_invalid_filter_config_fails_closed(tmp_path, monkeypatch, config):
    config_path = tmp_path / "filters.json"
    config_path.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(url_filter, "FILTER_PATH", config_path)
    with pytest.raises(ValueError, match="include_url_substrings"):
        url_filter.load_url_filters()
