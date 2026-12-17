"""Keyword signals and conversational query context for SOP retrieval."""

import re
from collections import Counter
from math import log

STOP_WORDS = frozenset(
    "a an and are as at be been before by can could did do does for from had has have how i if in is it "
    "its let mark me might not of on or our please should so than that the their them then there these "
    "they this those to up us was we were what when where which who why will with would you your "
    "happen happens situation sop workflow process".split()
)
CONCEPTS = (
    (r"\b(?:damag\w*|defect\w*|not up to the mark|out of spec|substandard|poor quality|non[ -]?conform\w*)\b",
     "defective nonconforming rejected material quality inspection replacement"),
    (r"\b(?:vendor\w*|supplier\w*|external provider\w*)\b", "vendor supplier external provider"),
    (r"\b(?:invoice\w*|bill\w*|payment\w*|paid|paying|settle\w*)\b", "invoice payment finance"),
    (r"\b(?:deliver\w*|goods receipt|receiv\w*)\b", "delivery material receipt inward goods"),
    (r"\b(?:approval\w*|authoriz\w*|authoris\w*|sign[ -]?off)\b", "approve authorise approval"),
)


def terms(text: str) -> list[str]:
    return [word for word in re.findall(r"[^\W_]+", text.casefold()) if len(word) > 1 and word not in STOP_WORDS]


def expanded_query(query: str) -> str:
    additions = [expansion for pattern, expansion in CONCEPTS if re.search(pattern, query, re.I)]
    return " ".join([query, *additions])


def ranking_query(query: str) -> str:
    query = re.sub(r"\b(?:not up to the mark|out of spec)\b", "defective", query, flags=re.I)
    return re.sub(r"\bsettle (?:supplier|vendor) bills?\b", "pay supplier invoices", query, flags=re.I)


def keyword_scores(query: str, texts: list[str]) -> list[float]:
    """Weighted BM25 using original words plus lower weight procedure vocabulary."""
    original = set(terms(query))
    related = set(terms(expanded_query(query))) - original
    frequencies = [Counter(terms(text)) for text in texts]
    lengths = [sum(counts.values()) for counts in frequencies]
    average = sum(lengths) / max(1, len(texts)) or 1
    weights = {}
    for word in original | related:
        document_count = sum(word in counts for counts in frequencies)
        if document_count:
            weight = log(1 + (len(texts) - document_count + 0.5) / (document_count + 0.5))
            weights[word] = weight * (1 if word in original else 0.48)
    return [
        sum(weight * counts[word] * 2.2 / (counts[word] + 1.2 * (0.25 + 0.75 * length / average))
            for word, weight in weights.items() if word in counts)
        for counts, length in zip(frequencies, lengths, strict=True)
    ]


def contextual_query(message: str, previous_questions: list[str]) -> str:
    followup = re.search(r"\b(?:it|that|this|those|they|them|instead|also|else|the same|what about)\b", message, re.I)
    improvement = len(terms(message)) <= 5 and re.search(r"\b(?:improve\w*|recommend\w*|changes?)\b", message, re.I)
    if not followup and not is_generic_visual_request(message) and (not improvement or is_overview_question(message)):
        return message
    preceding = next((q for q in reversed(previous_questions) if q != message and len(terms(q)) >= 2), "")
    return f"{message} {preceding[:650]}" if preceding else message


def requests_workflow(message: str) -> bool:
    return bool(re.search(
        r"\bflow[ -]?chart\b|\b(?:diagram|visuali[sz]\w*|draw|generat\w*|creat\w*|show|map|render|build)\b"
        r".*\b(?:workflow|process|steps|path|flow|routing)\b|\bworkflow\s+(?:diagram|visuali[sz]ation)\b",
        message, re.I | re.S,
    ))


def is_generic_visual_request(message: str) -> bool:
    framing = {"show", "display", "generate", "create", "draw", "visualize", "visualise", "map", "build",
               "render", "diagram", "flowchart", "visualization", "visualisation", "saved", "original",
               "steps", "step", "path", "flow", "routing", "chart", "based", "using"}
    return requests_workflow(message) and not set(terms(message)) - framing


def is_overview_question(query: str) -> bool:
    return (
        bool(re.search(r"\b(?:sop|procedure|workflow|process)\b", query, re.I))
        and bool(re.search(r"\b(?:review|audit|summari[sz]e|gaps?|improve\w*|recommend\w*)\b", query, re.I))
        and len(terms(query)) <= 5
    )
