"""Local neural embeddings, persistent vectors, and company-scoped cosine search."""
import hashlib
import os
from threading import RLock

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SavedAnalysis, SavedDocument, TextVector
from app.preprocessing import sentences
from app.sop_retrieval import expanded_query, keyword_scores, ranking_query

MODEL = 'BAAI/bge-small-en-v1.5'


def chunks(source):
    """Bound chunks below embedding context limits, retaining original sentence IDs."""
    return chunk_ledger([s.model_dump() for s in sentences(source)])


def chunk_ledger(ledger):
    parts, batch, length = [], [], 0
    for sentence in ledger:
        # Very long PDF sentences are split without losing the citation identity.
        for start in range(0, len(sentence['text']), 1000):
            item = {'id': sentence['id'], 'text': sentence['text'][start:start + 1000]}
            if batch and length + len(item['text']) > 1000:
                parts.append(batch)
                batch, length = [], 0
            batch.append(item)
            length += len(item['text'])
    if batch:
        parts.append(batch)
    return parts


class SemanticSearch:
    def __init__(self, engine, embedder=None, reranker=None):
        self.engine = engine
        self._model = embedder
        self._reranker = reranker
        self.lock = RLock()

    def model(self):
        if self._model is None:
            from fastembed import TextEmbedding
            self._model = TextEmbedding(model_name=MODEL, threads=2,
                cache_dir=os.getenv('RC_EMBEDDING_CACHE', '.local/embedding-models'))
        return self._model

    def reranker(self):
        if self._reranker is None:
            from fastembed.rerank.cross_encoder import TextCrossEncoder
            self._reranker = TextCrossEncoder(model_name='Xenova/ms-marco-MiniLM-L-6-v2', threads=2,
                cache_dir=os.getenv('RC_EMBEDDING_CACHE', '.local/embedding-models'))
        return self._reranker

    def nearby_sources(self, company, hits, limit=4):
        """Include adjacent SOP passages so a handoff isn't split at a chunk boundary."""
        seeds = [hit for hit in hits if hit['kind'] == 'source' and hit['document_id']][:3]
        if not seeds:
            return []
        ids = {hit['document_id'] for hit in seeds}
        with Session(self.engine) as session:
            documents = {row.id: row for row in session.scalars(select(SavedDocument).where(
                SavedDocument.company == company, SavedDocument.id.in_(ids),
            ))}
            parts = {identifier: chunks(document.extracted_text) for identifier, document in documents.items()}
            seen = {(hit['document_id'], tuple(hit['sentence_ids'])) for hit in hits if hit['kind'] == 'source'}
            context = []
            for seed in seeds:
                identifier = seed['document_id']
                document_parts = parts.get(identifier, [])
                seed_ids = tuple(seed['sentence_ids'])
                index = next((i for i, part in enumerate(document_parts)
                              if tuple(dict.fromkeys(s['id'] for s in part)) == seed_ids), None)
                if index is None:
                    continue
                for nearby in (index + 1, index - 1):
                    if not 0 <= nearby < len(document_parts):
                        continue
                    part = document_parts[nearby]
                    refs = tuple(dict.fromkeys(s['id'] for s in part))
                    if (identifier, refs) in seen:
                        continue
                    seen.add((identifier, refs))
                    context.append({'document_id': identifier, 'analysis_id': None,
                        'title': documents[identifier].filename, 'company': company, 'kind': 'source',
                        'sentence_ids': list(refs), 'text': '\n'.join(f"[{s['id']}] {s['text']}" for s in part),
                        'score': 0.0, 'match': 'context'})
                    if len(context) == limit:
                        return context
        return context

    def records(self, company, document_id=None, analysis_id=None):
        records = []
        with Session(self.engine) as session:
            documents = [] if analysis_id else list(session.scalars(
                select(SavedDocument).where(SavedDocument.company == company).order_by(SavedDocument.created_at.desc())
            ))
            statement = select(SavedAnalysis).where(SavedAnalysis.company == company)
            if analysis_id:
                statement = statement.where(SavedAnalysis.id == analysis_id)
            analyses = list(session.scalars(statement))
            accepted = [row for row in analyses if row.snapshot.get('quality_status') == 'accepted']
            for document in documents:
                if document_id and document.id != document_id:
                    continue
                for part in chunks(document.extracted_text):
                    records.append({'document_id': document.id, 'analysis_id': None,
                        'title': document.filename, 'company': company, 'kind': 'source',
                        'sentence_ids': list(dict.fromkeys(s['id'] for s in part)),
                        'text': '\n'.join(f"[{s['id']}] {s['text']}" for s in part)})
            for row in accepted:
                analysis = row.snapshot
                if document_id and analysis.get('document_id') != document_id:
                    continue
                # Search workflow labels/actions, but answer using cited source passages.
                title = analysis.get('title') or analysis['process']['process_id']
                for part in chunk_ledger(analysis['sentences']):
                    records.append({'document_id': analysis.get('document_id'), 'analysis_id': row.id,
                        'title': title, 'company': company, 'kind': 'workflow',
                        'sentence_ids': list(dict.fromkeys(s['id'] for s in part)),
                        'text': '\n'.join(f"[{s['id']}] {s['text']}" for s in part),
                        'search_text': title + '\n' + '\n'.join(s['text'] for s in part)})
            if not document_id:
                # Older analyses can have a source ledger without an uploaded document.
                for row in analyses:
                    analysis = row.snapshot
                    if analysis.get('document_id') or analysis.get('quality_status') == 'accepted':
                        continue
                    for part in chunk_ledger(analysis.get('sentences', [])):
                        records.append({'document_id': None, 'analysis_id': row.id,
                            'title': analysis.get('title') or 'Saved SOP', 'company': company, 'kind': 'source',
                            'sentence_ids': list(dict.fromkeys(s['id'] for s in part)),
                            'text': '\n'.join(f"[{s['id']}] {s['text']}" for s in part)})
        return records

    def dense_scores(self, query, texts):
        keys = [hashlib.sha256((MODEL + '\0' + text).encode()).hexdigest() for text in texts]
        with self.lock:
            model = self.model()
            with Session(self.engine) as session:
                vectors = {}
                for offset in range(0, len(keys), 400):
                    vectors.update({row.id: row.vector for row in session.scalars(
                        select(TextVector).where(TextVector.id.in_(keys[offset:offset+400])))})
                missing = {key: text for key, text in zip(keys, texts) if key not in vectors}
                if missing:
                    for key, vector in zip(missing, model.passage_embed(list(missing.values()), batch_size=32)):
                        values = np.asarray(vector, dtype=np.float32).tolist()
                        session.merge(TextVector(id=key, model=MODEL, vector=values))
                        vectors[key] = values
                    session.commit()
            queries = list(dict.fromkeys([query, ranking_query(query), expanded_query(query)]))
            query_vectors = np.asarray(list(model.query_embed(queries if len(queries) > 1 else query)), dtype=np.float32)
        matrix = np.asarray([vectors[key] for key in keys], dtype=np.float32)
        norms = np.linalg.norm(matrix, axis=1)[:, None] * np.linalg.norm(query_vectors, axis=1)
        return np.max((matrix @ query_vectors.T) / np.maximum(norms, 1e-10), axis=1)

    def overview(self, company, document_id=None, analysis_id=None, limit=8):
        """Sample the beginning, middle and end of each source for a broad review."""
        groups = {}
        for record in self.records(company, document_id, analysis_id):
            if record['kind'] == 'source' or not record['document_id']:
                groups.setdefault(record['document_id'] or record['analysis_id'], []).append(record)
        selected = []
        samples = []
        for group in list(groups.values())[:4]:
            samples.append([group[index] for index in sorted({0, len(group) // 2, len(group) - 1})])
        for position in range(3):
            for sample in samples:
                if position >= len(sample):
                    continue
                selected.append({**{k: v for k, v in sample[position].items() if k != 'search_text'},
                                 'score': 0.0, 'match': 'overview'})
        return selected[:limit]

    def search(self, query, company, document_id=None, limit=6, min_score=0.55, workflow_only=False, analysis_id=None):
        records = [record for record in self.records(company, document_id, analysis_id)
                   if not workflow_only or record['kind'] == 'workflow']
        if not records:
            return []
        texts = [record.get('search_text', record['text']) for record in records]
        keywords = np.asarray(keyword_scores(query, texts))
        try:
            dense = self.dense_scores(query, texts)
        except (ImportError, OSError, RuntimeError, ValueError):
            dense = np.zeros(len(records))
        semantic_ranks = [int(i) for i in np.argsort(-dense)[:32] if dense[i] >= min_score]
        word_ranks = [int(i) for i in np.argsort(-keywords)[:24] if keywords[i] > 0]
        fusion: dict[int, float] = {}
        for ranks in (semantic_ranks, word_ranks):
            for rank, index in enumerate(ranks, 1):
                fusion[index] = fusion.get(index, 0.0) + 1 / (20 + rank)
        candidates = sorted(fusion, key=fusion.__getitem__, reverse=True)[:40]
        if not candidates:
            return []
        try:
            with self.lock:
                relevance = list(self.reranker().rerank(ranking_query(query), [texts[i] for i in candidates], batch_size=16))
        except (ImportError, OSError, RuntimeError, ValueError):
            relevance = [-20.0] * len(candidates)
        reranked = sorted(range(len(candidates)), key=lambda i: relevance[i], reverse=True)
        rerank_positions = {candidates[index]: rank for rank, index in enumerate(reranked, 1)}
        strongest_keyword = max(keywords)
        eligible = {}
        for candidate, score in zip(candidates, relevance, strict=True):
            strong_words = keywords[candidate] >= max(0.65, strongest_keyword * 0.56)
            semantic_match = score >= -7.5
            if semantic_match or strong_words:
                rank_score = fusion[candidate] + (1 / (18 + rerank_positions[candidate]) if semantic_match else 0)
                eligible[candidate] = (rank_score, float(score), strong_words)
        hits, seen = [], set()
        for index in sorted(eligible, key=lambda i: eligible[i][0], reverse=True):
            _, relevance_score, strong_words = eligible[index]
            record = records[index]
            identity = record['analysis_id'] if record['kind'] == 'workflow' else (
                record['document_id'] or record['analysis_id'], tuple(record['sentence_ids'])
            )
            if identity in seen:
                continue
            seen.add(identity)
            hits.append({**{k: v for k, v in record.items() if k != 'search_text'}, 'score': round(float(dense[index]), 4),
                         'relevance': round(relevance_score, 4),
                         'match': 'hybrid' if strong_words and relevance_score >= -7.5 else 'keyword' if strong_words else 'semantic'})
            if len(hits) >= limit:
                break
        return hits
