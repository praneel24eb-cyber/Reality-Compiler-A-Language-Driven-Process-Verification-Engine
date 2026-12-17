from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.database import Base, SavedDocument
from app.main import create_app
from app.semantic_search import SemanticSearch, chunks


def test_sop_paraphrase_can_find_evidence_without_dense_models(tmp_path):
    class OfflineSearch(SemanticSearch):
        def model(self):
            raise OSError("Offline")

        def reranker(self):
            raise OSError("Offline")

    engine = create_engine(f"sqlite:///{tmp_path / 'retrieval.db'}")
    Base.metadata.create_all(engine)
    with Session(engine) as session, session.begin():
        session.add_all([
            SavedDocument(company="A", filename="receiving.txt", content=b"example",
                          extracted_text="Inspect material on receipt. Store rejected material separately."),
            SavedDocument(company="A", filename="billing.txt", content=b"example",
                          extracted_text="Finance reconciles invoices after approval."),
            SavedDocument(company="B", filename="confidential.txt", content=b"example",
                          extracted_text="Damaged goods must be rejected and sent for replacement."),
        ])
    search = OfflineSearch(engine)
    hits = search.search("What happens when delivered goods are not up to the mark or damaged?", "A")
    assert hits[0]["title"] == "receiving.txt"
    assert hits[0]["match"] == "keyword"
    assert all(hit["company"] == "A" for hit in hits)
    assert search.search("What is the weather on Jupiter?", "A") == []


def test_company_scenario_uses_followup_and_verifies_citations(tmp_path):
    class Search:
        def search(self, query, company, document_id=None, **options):
            assert company == "A"
            assert "damaged delivery" in query
            return [{"company": "A", "kind": "source", "analysis_id": None, "title": "Receiving",
                     "text": "[S4] Inspect rejected goods.", "sentence_ids": ["S4"]}]

    class Planner:
        citation = "R1:S4"

        def structured(self, prompt, data, schema):
            assert data["retrieved_sources"][0]["citation"] == "R1"
            return schema.model_validate({
                "title": "Receiving", "answer": "The next step is inspection.", "visuals": [],
                "assessment": {
                    "procedures": [{"text": "Inspect rejected goods.", "citations": [self.citation]}],
                    "scenario": [{"text": "If the goods are rejected, inspection is the documented next step."}],
                    "gaps": [{"text": "The passage does not name the inspection owner."}],
                    "recommendations": [{"text": "Consider naming the inspection owner."}],
                },
            })

    engine = create_engine(f"sqlite:///{tmp_path / 'canvas.db'}")
    Base.metadata.create_all(engine)
    planner = Planner()
    client = TestClient(create_app(client=planner, engine=engine, search_service=Search()))
    body = {"company": "A", "message": "What if it failed again?",
            "history": [{"role": "user", "content": "What happens with a damaged delivery?"}]}
    response = client.post("/canvas/chat", json=body)
    assert response.status_code == 200
    assert response.json()["assessment"]["procedures"][0]["citations"] == ["R1:S4"]
    assert response.json()["assessment"]["recommendations"]
    planner.citation = "R2:S4"
    invalid = client.post("/canvas/chat", json=body).json()
    assert invalid["assessment"] is None
    assert "did not cite" in invalid["answer"]
    assert invalid["sources"][0]["citation"] == "R1"


def test_canvas_generates_question_specific_workflow_from_sop_without_saved_graph(tmp_path):
    class Search:
        def search(self, query, company, document_id=None, **options):
            assert company == "A"
            return [{
                "company": "A", "kind": "source", "analysis_id": None, "title": "Receiving",
                "text": "[S4] If inspection rejects goods, Stores segregates them.\n[S5] Stores reports rejection.",
                "sentence_ids": ["S4", "S5"],
            }]

    class Planner:
        citation = "R1:S4"
        stop = "terminal"

        def structured(self, prompt, data, schema):
            assert data["analysis"] is None
            assert data["workflow_requested"]
            return schema.model_validate({
                "title": "Rejected delivery", "answer": "The rejection triggers segregation [R1:S4].",
                "visuals": ["workflow"],
                "workflow": {
                    "process_id": "rejected_delivery", "actors": ["Stores"],
                    "states": [
                        {"id": "reject", "name": "Inspection rejects the goods", "kind": "start",
                         "actor": None, "evidence": ["R1:S4"], "inference_reason": None},
                        {"id": "store", "name": "Segregate rejected goods", "kind": self.stop,
                         "actor": "Stores", "evidence": ["R1:S4"], "inference_reason": None},
                    ],
                    "transitions": [
                        {"id": "to_store", "source": "reject", "target": "store", "label": "Hand off to Stores",
                         "condition": "Goods rejected", "actor": "Stores", "evidence": [self.citation],
                         "inferred": False, "inference_reason": None},
                    ],
                },
            })

    engine = create_engine(f"sqlite:///{tmp_path / 'graph.db'}")
    Base.metadata.create_all(engine)
    planner = Planner()
    client = TestClient(create_app(client=planner, engine=engine, search_service=Search()))
    body = {"company": "A", "message": "Generate a workflow for a rejected delivery"}
    response = client.post("/canvas/chat", json=body)
    assert response.status_code == 200
    visual, = response.json()["visuals"]
    assert visual["process"]["transitions"][0]["condition"] == "Goods rejected"
    assert visual["edges"][0]["details"]["source_passages"] == ["If inspection rejects goods, Stores segregates them."]
    planner.citation = "R1:S999"
    assert client.post("/canvas/chat", json=body).json()["visuals"] == []
    planner.citation = "R1:S4"
    planner.stop = "normal"
    assert client.post("/canvas/chat", json=body).json()["visuals"] == []


def test_graph_retrieval_includes_adjacent_passages_from_same_company(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'adjacent.db'}")
    Base.metadata.create_all(engine)
    source = "Reject damaged goods. " + "Inspection notes " * 60 + ". Arrange authorized replacement."
    with Session(engine) as session, session.begin():
        row = SavedDocument(company="A", filename="receipt.txt", content=b"receipt", extracted_text=source)
        session.add(row)
        session.flush()
        document_id = row.id
    first = chunks(source)[0]
    search = SemanticSearch(engine)
    hits = [{"kind": "source", "document_id": document_id, "sentence_ids": [s["id"] for s in first]}]
    context = search.nearby_sources("A", hits)
    assert context and context[0]["match"] == "context"
    assert context[0]["sentence_ids"] != hits[0]["sentence_ids"]
    assert search.nearby_sources("B", hits) == []
