from app.engine import Analysis
from app.models import ProcessModel
from app.workflow_quality import audit_workflow


def test_single_activity_never_calls_provider_or_publishes():
    process = ProcessModel.model_validate({'process_id': 'policy', 'actors': [], 'states': [
        {'id': 'evaluate', 'name': 'Evaluate supplier', 'kind': 'normal', 'actor': None,
         'evidence': ['S1'], 'inference_reason': None}], 'transitions': []})
    analysis = Analysis(source='Evaluate suppliers.', sentences=[], process=process, findings=[])
    verdict = audit_workflow(analysis, None)
    assert not verdict.publish
    assert 'Isolated activity' in verdict.reasons[0]


def test_connected_graph_requires_independent_source_review():
    process = ProcessModel.model_validate({'process_id': 'test', 'actors': [], 'states': [
        {'id': name, 'name': name, 'kind': 'normal', 'actor': None, 'evidence': ['S1'], 'inference_reason': None}
        for name in ['receive', 'review']], 'transitions': [
        {'id': 'edge', 'source': 'receive', 'target': 'review', 'label': 'next', 'condition': None,
         'actor': None, 'evidence': ['S1'], 'inferred': False, 'inference_reason': None}]})
    class Reviewer:
        def structured(self, prompt, data, schema):
            assert data['process']['transitions']
            return schema.model_validate({'publish': False, 'reasons': ['Source does not specify this sequence.']})
    analysis = Analysis(source='Example.', sentences=[], process=process, findings=[])
    verdict = audit_workflow(analysis, Reviewer())
    assert not verdict.publish
    assert 'sequence' in verdict.reasons[0]
