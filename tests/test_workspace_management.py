from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.database import Base, SavedAnalysis, SavedDocument, SavedDraft, SavedScenario
from app.main import create_app


def workspace_fixture(tmp_path, *, status="completed"):
    engine = create_engine("sqlite:///" + str(tmp_path / "workspaces.db"))
    Base.metadata.create_all(engine)
    with Session(engine) as session, session.begin():
        session.add_all([
            SavedDocument(id="one", filename="source.txt", content=b"source",
                          extracted_text="source", company="Company A", status=status, analysis_id="a"),
            SavedDocument(id="two", filename="other.txt", content=b"other",
                          extracted_text="other", company="Company B", status="completed", analysis_id="b"),
            SavedAnalysis(id="a", company="Company A", snapshot={"document_id": "one"}),
            SavedAnalysis(id="rev", company="Company A", snapshot={"parent_analysis_id": "a"}),
            SavedAnalysis(id="b", company="Company B", snapshot={"document_id": "two"}),
            SavedScenario(id="scenario-a", analysis_id="rev", definition={}, result={}),
            SavedScenario(id="scenario-b", analysis_id="b", definition={}, result={}),
            SavedDraft(id="linked", snapshot={"analysis_id": "a"}),
            SavedDraft(id="other", snapshot={"analysis_id": "b"}),
            SavedDraft(id="uncompiled", snapshot={"analysis_id": None}),
        ])
    return TestClient(create_app(client=object(), engine=engine)), engine


def test_rename_then_delete_only_owned_workspace(tmp_path):
    client, engine = workspace_fixture(tmp_path)
    assert client.patch("/workspaces", json={"company": "Company A", "name": " company  b "}).status_code == 409
    assert client.patch("/workspaces", json={"company": "Missing", "name": "New"}).status_code == 404
    response = client.patch("/workspaces", json={"company": "Company A", "name": " A  &  Co / India "})
    assert response.status_code == 200
    new_name = response.json()["company"]
    assert new_name == "A & Co / India"
    with Session(engine) as session:
        assert {row.id: row.company for row in session.scalars(select(SavedAnalysis))} == {
            "a": new_name, "rev": new_name, "b": "Company B",
        }
        assert session.get(SavedDocument, "one").company == new_name
        assert session.get(SavedScenario, "scenario-a").analysis_id == "rev"
    assert client.get("/documents/one/download").content == b"source"
    assert client.request("DELETE", "/workspaces", json={"company": new_name, "confirmation": "wrong"}).status_code == 422
    assert client.get("/documents/one/download").status_code == 200
    deletion = {"company": new_name, "confirmation": new_name}
    assert client.request("DELETE", "/workspaces", json=deletion).status_code == 204
    assert client.request("DELETE", "/workspaces", json=deletion).status_code == 404
    assert client.get("/documents/one/download").status_code == 404
    assert client.get("/documents/two/download").content == b"other"
    with Session(engine) as session:
        assert set(session.scalars(select(SavedAnalysis.id))) == {"b"}
        assert set(session.scalars(select(SavedScenario.id))) == {"scenario-b"}
        assert set(session.scalars(select(SavedDraft.id))) == {"other", "uncompiled"}


def test_extraction_blocks_workspace_changes(tmp_path):
    client, engine = workspace_fixture(tmp_path, status="analyzing")
    assert client.patch("/workspaces", json={"company": "Company A", "name": "Renamed"}).status_code == 409
    assert client.request("DELETE", "/workspaces", json={
        "company": "Company A", "confirmation": "Company A",
    }).status_code == 409
    with Session(engine) as session:
        assert session.get(SavedDocument, "one").status == "analyzing"
        assert session.get(SavedAnalysis, "a").company == "Company A"
