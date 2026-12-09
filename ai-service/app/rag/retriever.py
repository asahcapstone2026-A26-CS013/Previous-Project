from dataclasses import dataclass
from pathlib import Path
import faiss
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from app.intent.preprocess import normalize_text
from app.schemas import Citation


@dataclass
class KnowledgeChunk:
    source: str
    section: str
    content: str


@dataclass
class RetrievedChunk:
    chunk: KnowledgeChunk
    score: float


def _load_markdown_chunks(knowledge_dir: Path) -> list[KnowledgeChunk]:
    chunks: list[KnowledgeChunk] = []
    if not knowledge_dir.exists():
        return chunks

    for md_file in sorted(knowledge_dir.glob("*.md")):
        raw = md_file.read_text(encoding="utf-8")
        current_section = "Umum"
        buffer: list[str] = []

        for line in raw.splitlines():
            stripped = line.strip()
            if stripped.startswith("## "):
                text = "\n".join(buffer).strip()
                if text:
                    chunks.append(KnowledgeChunk(source=md_file.name, section=current_section, content=text))
                current_section = stripped[3:].strip()
                buffer = []
            elif stripped.startswith("# "):
                if not current_section or current_section == "Umum":
                    current_section = stripped[2:].strip()
            else:
                buffer.append(line)

        tail = "\n".join(buffer).strip()
        if tail:
            chunks.append(KnowledgeChunk(source=md_file.name, section=current_section, content=tail))

    return chunks


class FaissRagRetriever:
    """Indeks vektor FAISS (cosine similarity lewat vektor L2-normalized) untuk basis pengetahuan usaha."""

    def __init__(self, knowledge_dir: Path) -> None:
        self.chunks = _load_markdown_chunks(knowledge_dir)
        self.vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
        self.index: faiss.IndexFlatIP | None = None
        if self.chunks:
            corpus = [normalize_text(f"{c.section} {c.content}") for c in self.chunks]
            matrix = self.vectorizer.fit_transform(corpus).astype(np.float32).toarray()
            faiss.normalize_L2(matrix)
            self.index = faiss.IndexFlatIP(matrix.shape[1])
            self.index.add(matrix)

    @property
    def document_count(self) -> int:
        return len(self.chunks)

    def retrieve(self, query: str, top_k: int = 3, min_score: float = 0.05) -> list[RetrievedChunk]:
        if not self.index or not self.chunks:
            return []

        q_vec = self.vectorizer.transform([normalize_text(query)]).astype(np.float32).toarray()
        faiss.normalize_L2(q_vec)
        k = min(top_k, len(self.chunks))
        scores, indices = self.index.search(q_vec, k)

        results: list[RetrievedChunk] = []
        for score, idx in zip(scores[0], indices[0]):
            if idx < 0:
                continue
            val = float(score)
            if val >= min_score:
                results.append(RetrievedChunk(chunk=self.chunks[int(idx)], score=round(val, 4)))
        return results

    @staticmethod
    def to_citations(retrieved: list[RetrievedChunk]) -> list[Citation]:
        return [
            Citation(source=item.chunk.source, section=item.chunk.section, score=item.score)
            for item in retrieved
        ]
