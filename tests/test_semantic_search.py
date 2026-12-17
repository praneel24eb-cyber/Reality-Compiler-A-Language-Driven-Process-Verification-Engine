import numpy as np
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base, SavedAnalysis, SavedDocument, TextVector
from app.main import create_app
from app.semantic_search import SemanticSearch, chunk_ledger


class Encoder:
    def __init__(self):
        self.passage_calls = 0

    def passage_embed(self, texts, **kwargs):
        self.passage_calls += len(texts)
        return [np.array([1., 0.]) for text in texts]

    def query_embed(self, query):
        return [np.array([1., 0.])]


class Reranker:
    def rerank(self, query, documents, **kwargs):
        return [2. if query != 'unrelated' else -10. for _ in documents]


def database(tmp_path):
    engine = create_engine('sqlite:///' + str(tmp_path / 'vectors.db'))
    Base.metadata.create_all(engine)
    return engine


def test_vectors_persist_scope_company_and_ignore_review_workflows(tmp_path):
    engine = database(tmp_path)
    with Session(engine) as session, session.begin():
        session.add_all([
            SavedDocument(filename='a.txt', company='A', content=b'A', extracted_text='Review damaged items.'),
            SavedDocument(filename='b.txt', company='B', content=b'B', extracted_text='Confidential B procedure.'),
            SavedAnalysis(company='A', snapshot={'quality_status': 'needs_review'}),
        ])
    encoder = Encoder()
    search = SemanticSearch(engine, encoder, Reranker())
    hits = search.search('damage', 'A')
    assert len(hits) == 1 and hits[0]['company'] == 'A'
    assert 'Confidential' not in str(hits)
    assert hits[0]['sentence_ids'] == ['S1']
    assert encoder.passage_calls == 1
    reopened_encoder = Encoder()
    reopened = SemanticSearch(engine, reopened_encoder, Reranker())
    assert reopened.search('damage', 'A')
    assert reopened_encoder.passage_calls == 0
    assert reopened.search('unrelated', 'A') == []
    assert reopened.search('damage', 'missing') == []
    assert reopened.search('damage', 'A', workflow_only=True) == []
    with Session(engine) as session:
        assert len(list(session.scalars(select(TextVector)))) == 1


def test_changed_source_reembeds_and_old_vector_never_returns(tmp_path):
    engine = database(tmp_path)
    with Session(engine) as session, session.begin():
        document = SavedDocument(filename='a.txt', company='A', content=b'A', extracted_text='Old wording.')
        session.add(document)
        session.flush()
        identifier = document.id
    encoder = Encoder()
    search = SemanticSearch(engine, encoder, Reranker())
    search.search('question', 'A')
    with Session(engine) as session, session.begin():
        session.get(SavedDocument, identifier).extracted_text = 'Updated wording.'
    hits = search.search('question', 'A')
    assert 'Updated' in hits[0]['text'] and 'Old' not in str(hits)
    assert encoder.passage_calls == 2


def test_chunking_keeps_original_ids_and_all_text():
    ledger = [{'id': 'S999', 'text': 'a' * 2500}, {'id': 'S1000', 'text': 'Next step.'}]
    parts = chunk_ledger(ledger)
    assert ''.join(item['text'] for part in parts for item in part) == 'a' * 2500 + 'Next step.'
    assert {item['id'] for part in parts for item in part} == {'S999', 'S1000'}
    assert all(sum(len(item['text']) for item in part) <= 1000 for part in parts)


def test_no_match_does_not_invoke_answer_model(tmp_path):
    class EmptySearch:
        def search(self, query, company, document_id=None, **kwargs):
            assert company == 'A'
            return []
    class MustNotCall:
        def structured(self, *args):
            raise AssertionError('No source match must not fabricate an answer')
    client = TestClient(create_app(client=MustNotCall(), engine=database(tmp_path), search_service=EmptySearch()))
    result = client.post('/canvas/chat', json={'message': 'unrelated', 'company': 'A'})
    assert result.status_code == 200
    assert 'could not find' in result.json()['answer']
    assert result.json()['sources'] == []
    assert client.get('/search', params={'query': 'unrelated', 'company': 'A'}).json()['results'] == []
