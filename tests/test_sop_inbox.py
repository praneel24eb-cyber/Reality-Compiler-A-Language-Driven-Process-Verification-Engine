from io import BytesIO

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from sqlalchemy import create_engine

from app.database import Base
from app.llm import ExtractionError, FakeClient
from app.main import create_app
from app.models import ProcessModel


class InboxFixture(FakeClient):
    def structured(self, prompt, data, schema):
        if schema.__name__ == "Discovery":
            return schema.model_validate({"workflows": [{"title": "Review goods", "start": data["sentences"][0]["id"], "end": data["sentences"][-1]["id"]}]})
        return schema.model_validate({"process": self.process.model_dump(), "issues": []})


def client_for(tmp_path, provider=None):
    engine = create_engine('sqlite:///' + str(tmp_path / 'inbox.db'))
    Base.metadata.create_all(engine)
    process = ProcessModel.model_validate({'process_id': 'sample', 'actors': [], 'states': [
        {'id': 'review', 'name': 'Review goods', 'kind': 'terminal', 'actor': None, 'evidence': ['S1'], 'inference_reason': None}], 'transitions': []})
    return TestClient(create_app(client=provider or InboxFixture(process), engine=engine))


def test_upload_persistence_company_order_timezone_and_download(tmp_path):
    with client_for(tmp_path) as client:
        ids = []
        for company in ['Company A', 'Company B', 'Company C']:
            response = client.post('/documents/upload', params={'company': company, 'filename': 'sop.txt'},
                                   content=b'Receive goods. Review goods.', headers={'Content-Type': 'text/plain'})
            assert response.status_code == 202
            ids.append(response.json()['id'])
        docs = client.get('/documents').json()
        assert all(doc['status'] == 'completed' for doc in docs)
        assert {doc['company'] for doc in docs} == {'Company A', 'Company B', 'Company C'}
        assert client.get('/documents/' + ids[0] + '/download').content == b'Receive goods. Review goods.'
        analyses = client.get('/analyses').json()
        assert [row['company'] for row in analyses] == ['Company C', 'Company B', 'Company A']
        assert all(row['created_at'].endswith('Z') for row in analyses)
        assert all(row['analysis']['document_id'] for row in analyses)
    with client_for(tmp_path) as reopened:
        assert len(reopened.get('/documents').json()) == 3


def test_30_page_pdf_and_large_text(tmp_path):
    writer = PdfWriter()
    for _ in range(30):
        page = writer.add_blank_page(width=612, height=792)
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        stream = DecodedStreamObject()
        stream.set_data(b'BT /F1 12 Tf 50 700 Td (Receive goods. Review goods.) Tj ET')
        page[NameObject('/Contents')] = stream
    content = BytesIO()
    writer.write(content)
    with client_for(tmp_path) as client:
        response = client.post('/documents/upload', params={'company': 'Thirty Pages', 'filename': 'sop.pdf'}, content=content.getvalue(), headers={'Content-Type': 'application/pdf'})
        assert response.status_code == 202
        assert client.get('/documents').json()[0]['status'] == 'completed'
        response = client.post('/documents/upload', params={'company': 'Long SOP', 'filename': 'long.txt'}, content=('Long procedure ' * 18000).encode(), headers={'Content-Type': 'text/plain'})
        assert response.status_code == 202
        assert client.get('/documents').json()[0]['status'] == 'completed'


def test_failure_retains_source_and_retry(tmp_path):
    class Failing:
        def structured(self, *args):
            raise ExtractionError('Provider unavailable')
    with client_for(tmp_path, Failing()) as client:
        response = client.post('/documents/upload', params={'company': 'A', 'filename': 'sop.txt'}, content=b'Review goods.', headers={'Content-Type': 'text/plain'})
        document_id = response.json()['id']
        assert client.get('/documents').json()[0]['status'] == 'failed'
        assert client.get('/documents/' + document_id + '/download').content == b'Review goods.'
        assert client.post('/documents/' + document_id + '/retry').status_code == 202
        assert client.get('/analyses').json() == []
