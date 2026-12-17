import pytest

from app.llm import ExtractionError
from app.multi_workflow import compile_workflows


class TwoProcedures:
    def structured(self, prompt, data, schema):
        if schema.__name__ == 'Discovery':
            return schema.model_validate({'workflows': [
                {'title': 'Receive goods', 'start': 'S1', 'end': 'S1'},
                {'title': 'Pay supplier', 'start': 'S2', 'end': 'S2'},
            ]})
        sentence = data['sentences'][0]['id']
        return schema.model_validate({'process': {'process_id': 'procedure', 'actors': [],
            'states': [{'id': 'done', 'name': data['workflow_title'], 'kind': 'terminal',
                        'actor': None, 'evidence': [sentence], 'inference_reason': None}], 'transitions': []}, 'issues': []})


def test_separate_workflows_preserve_source_evidence_and_order():
    saved, updates = {}, []
    source = 'Receive goods. Pay supplier.'
    compile_workflows(source, TwoProcedures(), updates.append, lambda key, result: saved.update({key: result}))
    assert len(saved) == 2
    rows = sorted(saved.values(), key=lambda row: row.workflow_order)
    assert [row.title for row in rows] == ['Receive goods', 'Pay supplier']
    assert rows[0].process.states[0].evidence == ['S1']
    assert rows[1].process.states[0].evidence == ['S2']
    assert rows[1].source[rows[1].sentences[0].start:rows[1].sentences[0].end] == 'Pay supplier.'
    assert updates[-1]['completed'] == 2
    compile_workflows(source, TwoProcedures(), updates.append, lambda *_: pytest.fail('Duplicate result saved'), saved)


def test_invalid_discovery_range_fails_before_saving():
    class Invalid(TwoProcedures):
        def structured(self, prompt, data, schema):
            return schema.model_validate({'workflows': [{'title': 'Missing', 'start': 'S99', 'end': 'S99'}]})
    with pytest.raises(ExtractionError, match='invalid source ranges'):
        compile_workflows('Receive goods.', Invalid(), lambda _: None, lambda *_: pytest.fail('Invalid result saved'))


def test_partial_failure_keeps_completed_results():
    class Partial(TwoProcedures):
        def structured(self, prompt, data, schema):
            if data.get('workflow_title') == 'Pay supplier':
                raise ExtractionError('Provider unavailable')
            return super().structured(prompt, data, schema)
    saved = []
    with pytest.raises(ExtractionError, match='1 workflow'):
        compile_workflows('Receive goods. Pay supplier.', Partial(), lambda _: None, lambda _, result: saved.append(result))
    assert [row.title for row in saved] == ['Receive goods']


def test_retry_locates_only_failed_procedures_and_preserves_saved_results():
    class Recover(TwoProcedures):
        def structured(self, prompt, data, schema):
            if schema.__name__ == 'Discovery':
                assert data['retry_titles'] == ['Pay supplier']
                return schema.model_validate({'workflows': [{'title': 'Pay supplier', 'start': 'S2', 'end': 'S2'}]})
            return super().structured(prompt, data, schema)
    saved, progress = [], []
    compile_workflows('Receive goods. Pay supplier.', Recover(), progress.append, lambda _, result: saved.append(result),
        existing={'old-key': {'title': 'Receive goods'}}, retry_titles=['Pay supplier'],
        completed_plan=[{'title': 'Receive goods', 'start': 'S1', 'end': 'S1'}])
    assert [row.title for row in saved] == ['Pay supplier']
    assert progress[-1]['completed'] == 2
    assert saved[0].workflow_order == 2


def test_non_actionable_candidate_is_reported_without_inventing_steps():
    class Empty(TwoProcedures):
        def structured(self, prompt, data, schema):
            if schema.__name__ == 'Discovery':
                return super().structured(prompt, data, schema)
            return schema.model_validate({'process': {'process_id': 'empty', 'actors': [], 'states': [], 'transitions': []}, 'issues': []})
    progress = []
    compile_workflows('Receive goods. Pay supplier.', Empty(), progress.append, lambda *_: pytest.fail('Empty workflow saved'))
    assert progress[-1]['completed'] == 0
    assert len(progress[-1]['excluded']) == 2


def test_recovered_workflows_are_renumbered_without_changing_creation_time(tmp_path):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    from app.database import Base, SavedAnalysis, SavedDocument, order_document_workflows

    engine = create_engine('sqlite:///' + str(tmp_path / 'ordering.db'))
    Base.metadata.create_all(engine)
    with Session(engine) as session, session.begin():
        later = SavedAnalysis(snapshot={'sentences': [{'start': 50}], 'workflow_order': 1})
        earlier = SavedAnalysis(snapshot={'sentences': [{'start': 5}], 'workflow_order': 1})
        session.add_all([later, earlier])
        session.flush()
        timestamps = (later.created_at, earlier.created_at)
        document = SavedDocument(filename='test.txt', content=b'example', extracted_text='example', extraction={'results': {
            'later': {'id': later.id, 'title': 'Later', 'order': 1},
            'earlier': {'id': earlier.id, 'title': 'Earlier', 'order': 1},
        }})
        session.add(document)
        order_document_workflows(session, document)
        assert earlier.snapshot['workflow_order'] == 1
        assert later.snapshot['workflow_order'] == 2
        assert document.analysis_id == earlier.id
        assert document.extraction['results']['later']['order'] == 2
        assert (later.created_at, earlier.created_at) == timestamps
