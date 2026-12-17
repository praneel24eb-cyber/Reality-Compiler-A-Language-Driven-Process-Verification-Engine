"""HTTP API. No public authentication: bind locally or use a private network."""

import logging
import os
from datetime import UTC, datetime
from time import perf_counter

from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from pydantic import Field, field_validator
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app.benchmark import CASES, BenchmarkRequest, run_benchmark
from app.builder import DraftAnswer, NewDraft, draft_source, draft_view
from app.canvas import ChatRequest, ChatResponse, is_greeting, respond
from app.chatgpt_auth import PLAN_PERMISSION_ERROR, WORKSPACE_PERMISSION_ERROR, ChatGPTConnection
from app.chatgpt_client import ChatGPTClient
from app.database import (
    SavedAnalysis,
    SavedDocument,
    SavedDraft,
    SavedScenario,
    make_engine,
    order_document_workflows,
)
from app.documents import pdf_pages
from app.engine import Analysis, Rule, Scenario, graph, simulate
from app.llm import ExtractionError, HostedClient, LLMClient
from app.models import Contract
from app.multi_workflow import compile_workflows
from app.pipeline import compile_sop
from app.preprocessing import MAX_SOURCE
from app.semantic_search import SemanticSearch
from app.sop_retrieval import contextual_query, is_generic_visual_request, is_overview_question, requests_workflow
from app.versions import RevisionRequest, revise
from app.workspaces import lock_workspace_writes, workspace_routes

LIMITATIONS = (
    "Local single-user tool: keep it on this device; it has no user accounts or tenant isolation. "
    "Structural checks are advisory, not compliance certification, and evidence links do not "
    "prove semantic entailment. Only sequential and conditional workflows are supported; "
    "concurrency and timers are out of scope. Review AI findings against the source."
)


class AnalyzeRequest(Contract):
    source: str = Field(min_length=1, max_length=MAX_SOURCE)
    rules: list[Rule] = Field(default_factory=list)
    company: str = Field(default="Unassigned", min_length=1, max_length=200)


class AnalysisResponse(Contract):
    id: str
    created_at: datetime
    company: str = "Unassigned"
    analysis: Analysis

    @field_validator("created_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


class ModelSelection(Contract):
    slug: str


def create_app(client: LLMClient | None = None, engine=None, search_service=None) -> FastAPI:
    """Construct the API with injectable provider and database for tests."""
    api = FastAPI(title="Reality Compiler", version="2.0.0")
    frontend_origins = {
        "http://localhost:5173", "http://127.0.0.1:5173",
        "http://localhost:3000", "http://127.0.0.1:3000",
        "http://localhost:8501", "http://127.0.0.1:8501",
    }
    api.add_middleware(
        CORSMiddleware,
        allow_origins=sorted(frontend_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    db = engine if engine is not None else make_engine()
    api.include_router(workspace_routes(db))
    semantic_search = search_service if search_service is not None else SemanticSearch(db)
    connection = ChatGPTConnection()
    local_chatgpt = client is None and os.getenv("LLM_PROVIDER", "chatgpt") == "chatgpt"
    trusted_proxies = {
        value.strip() for value in os.getenv("RC_TRUSTED_LOCAL_PROXIES", "").split(",")
        if value.strip()
    }
    llm = (
        client
        if client is not None
        else ChatGPTClient(connection) if local_chatgpt else HostedClient()
    )

    @api.middleware("http")
    async def safe_request(request: Request, call_next):
        start = perf_counter()
        if local_chatgpt:
            if request.url.hostname not in {"localhost", "127.0.0.1"}:
                return JSONResponse(
                    status_code=403, content={"detail": "This provider mode is local-only"}
                )
            origin = request.headers.get("origin")
            if origin and origin not in frontend_origins | {"http://127.0.0.1:8000", "http://localhost:8000"}:
                return JSONResponse(status_code=403, content={"detail": "Origin not allowed"})
            peer = request.client.host if request.client else ""
            direct_local = peer in {"127.0.0.1", "::1"}
            trusted_frontend = peer in trusted_proxies and origin in frontend_origins
            if not direct_local and not trusted_frontend:
                return JSONResponse(
                    status_code=403, content={"detail": "This provider mode is local-only"}
                )
        body = bytearray()
        request_limit = (
            26_000_000 if request.url.path in {"/documents/pdf/text", "/documents/upload"}
            else 8_000_000 if request.url.path == "/analyses"
            else 1_000_000
        )
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > request_limit:
                return JSONResponse(status_code=413, content={"detail": "Request too large"})
        request._body = bytes(body)
        response = await call_next(request)
        logging.getLogger("reality.api").info(
            "%s %s %.3fs", request.method, response.status_code, perf_counter() - start
        )
        return response

    @api.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        return JSONResponse(status_code=422, content={"detail": "Invalid request fields or values"})

    @api.exception_handler(SQLAlchemyError)
    async def database_error(request, exc):
        return JSONResponse(
            status_code=503, content={"detail": "Database unavailable; check migrations"}
        )

    @api.exception_handler(ExtractionError)
    async def provider_failure(request, exc):
        return JSONResponse(
            status_code=exc.status_code, content={"detail": str(exc), "code": exc.code}
        )

    @api.exception_handler(StaleDataError)
    async def stale_draft(request, exc):
        return JSONResponse(status_code=409, content={"detail": "This draft changed in another request. Refresh and try again."})

    def get_saved(session: Session, analysis_id: str) -> SavedAnalysis:
        row = session.get(SavedAnalysis, analysis_id)
        if row is None:
            raise HTTPException(404, "Analysis not found")
        return row

    @api.get("/auth/chatgpt/status")
    def connection_status():
        return {**connection.status(), "enabled": local_chatgpt}

    @api.get("/auth/chatgpt/start")
    def start_sign_in(registration_id: str | None = None):
        if not local_chatgpt:
            raise HTTPException(409, "Start backend in local ChatGPT mode")
        try:
            url, cookie = connection.start(registration_id)
        except ValueError as exc:
            raise HTTPException(429, str(exc)) from None
        response = RedirectResponse(url)
        response.set_cookie(
            "rc_oauth", cookie, httponly=True, samesite="lax", max_age=600, path="/auth/callback"
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @api.get("/auth/callback")
    def auth_callback(request: Request):
        if not local_chatgpt:
            raise HTTPException(409, "Local ChatGPT mode is disabled")
        try:
            connection.finish(request.cookies.get("rc_oauth", ""), dict(request.query_params))
            message = "ChatGPT connected"
            detail = "Return to Reality Compiler to continue."
            status = 200
        except ValueError as exc:
            reason = str(exc)
            allowed_reasons = {
                "Sign-in attempt expired or could not be verified. Try again.",
                "ChatGPT sign-in was not authorized. Try again when ready.",
                "ChatGPT returned an invalid client registration",
                "Could not validate ChatGPT sign-in. Check account eligibility and retry.",
                PLAN_PERMISSION_ERROR,
                WORKSPACE_PERMISSION_ERROR,
            }
            detail = reason if reason in allowed_reasons else "The sign-in response could not be validated."
            message = "ChatGPT sign-in failed"
            status = 400
        response = HTMLResponse(
            f"<h1>{message}</h1><p>{detail}</p>"
            f"<a href='{os.getenv('FRONTEND_URL', 'http://127.0.0.1:5173/connection')}'>Open Connection</a>",
            status_code=status,
        )
        response.delete_cookie("rc_oauth", path="/auth/callback")
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @api.post("/auth/chatgpt/models")
    def available_models():
        return connection.models()

    @api.post("/auth/chatgpt/model")
    def select_model(selection: ModelSelection):
        try:
            connection.select(selection.slug)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        return connection.status()

    @api.post("/auth/chatgpt/disconnect")
    def disconnect():
        connection.disconnect()
        return connection.status()

    @api.get("/health")
    def health():
        with Session(db) as session:
            session.execute(text("SELECT 1"))
            session.execute(select(SavedAnalysis.id).limit(1))
            session.execute(select(SavedDraft.id).limit(1))
        return {"status": "ok"}

    @api.post("/documents/pdf/text")
    async def extract_pdf_text(request: Request):
        """Extract reviewable PDF text before the user asks the model to analyze it."""
        if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/pdf":
            raise HTTPException(415, "Upload the PDF file as application/pdf")
        try:
            content = await request.body()
            pages = pdf_pages(content)
            requested_pages = request.query_params.getlist("page")
            if requested_pages:
                try:
                    selected = {int(number) for value in requested_pages for number in value.split(",")}
                except ValueError:
                    raise HTTPException(422, "Page numbers must be positive integers") from None
                if not selected or min(selected) < 1 or max(selected) > len(pages):
                    raise HTTPException(422, f"Choose page numbers from 1 to {len(pages)}")
                pages = [page for index, page in enumerate(pages, 1) if index in selected]
            source = "\n\n".join(page.strip() for page in pages if page.strip())
            if not source.strip():
                raise HTTPException(422, "The selected PDF pages contain no readable text")
            if len(source) > MAX_SOURCE:
                raise HTTPException(413, f"Extracted text exceeds {MAX_SOURCE:,} characters")
            return {"source": source, "page_count": len(pages), "characters": len(source)}
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None

    def document_view(document):
        stamp = document.created_at
        extraction = document.extraction or {}
        results = sorted(extraction.get("results", {}).values(), key=lambda result: result["order"])
        review_items = []
        with Session(db) as session:
            published = []
            for result in results:
                row = session.get(SavedAnalysis, result['id'])
                if row and row.snapshot.get('quality_status') == 'needs_review':
                    review_items.append({**result, 'reasons': row.snapshot.get('quality_reasons', [])})
                else:
                    published.append(result)
        results = published
        progress = extraction.get("progress")
        if document.status == 'completed' and review_items:
            progress = {**(progress or {}), 'message': f'{len(results)} workflow candidates available; {len(review_items)} results need review'}
        return {
            "id": document.id, "filename": document.filename, "company": document.company,
            "created_at": (stamp.replace(tzinfo=UTC) if stamp.tzinfo is None else stamp).isoformat(),
            "status": document.status, "analysis_id": document.analysis_id, "error": document.error,
            "workflows": results, "review_items": review_items, "progress": progress, "model": extraction.get("model"),
        }

    def analyze_document(document_id: str):
        try:
            with Session(db) as session, session.begin():
                document = session.get(SavedDocument, document_id)
                document.status = "analyzing"
                source, company = document.extracted_text, document.company
                previous = (document.extraction or {}).get("results", {})
                plan = (document.extraction or {}).get("plan")
                failures = (document.extraction or {}).get("progress", {}).get("failures", [])
                retry_titles = [item["title"] for item in failures] if not plan else None
                completed_plan = []
                if retry_titles:
                    for saved in previous.values():
                        snapshot = session.get(SavedAnalysis, saved["id"]).snapshot
                        completed_plan.append({"title": saved["title"], "start": snapshot["sentences"][0]["id"], "end": snapshot["sentences"][-1]["id"]})
            extraction_client = ChatGPTClient(connection, reasoning_effort="low") if local_chatgpt else llm
            if local_chatgpt:
                model = connection.request_credentials()[1]
            else:
                model = os.getenv("LLM_MODEL", "configured provider")

            def progress(value):
                with Session(db) as session, session.begin():
                    document = session.get(SavedDocument, document_id)
                    metadata = {**(document.extraction or {}), "model": model}
                    if "plan" in value:
                        value = dict(value)
                        metadata["plan"] = value.pop("plan")
                    document.extraction = {**metadata, "progress": value}

            def save(key, result):
                result.document_id = document_id
                with Session(db) as session, session.begin():
                    document = session.get(SavedDocument, document_id)
                    results = dict((document.extraction or {}).get("results", {}))
                    if key in results:
                        return
                    row = SavedAnalysis(snapshot=result.model_dump(mode="json"), company=company)
                    session.add(row)
                    session.flush()
                    results[key] = {"id": row.id, "title": result.title, "order": result.workflow_order,
                                    "created_at": row.created_at.replace(tzinfo=UTC).isoformat()}
                    document.extraction = {**(document.extraction or {}), "results": results}
                    document.analysis_id = min(results.values(), key=lambda item: item["order"])["id"]

            compile_workflows(source, extraction_client, progress, save, previous, plan, retry_titles, completed_plan)
            with Session(db) as session, session.begin():
                document = session.get(SavedDocument, document_id)
                order_document_workflows(session, document)
                document.status, document.error = "completed", None
        except Exception as exc:  # noqa: BLE001 -- background jobs must record failure for the UI
            message = str(exc) if isinstance(exc, (ExtractionError, ValueError)) else "Analysis failed. The SOP and completed workflows are saved; retry from the document library."
            with Session(db) as session, session.begin():
                document = session.get(SavedDocument, document_id)
                order_document_workflows(session, document)
                document.status, document.error = "failed", message[:1000]

    @api.on_event("startup")
    def recover_interrupted_uploads():
        with Session(db) as session, session.begin():
            for document in session.scalars(select(SavedDocument).where(SavedDocument.status.in_(["pending", "analyzing"]))):
                document.status = "failed"
                document.error = "Analysis was interrupted by a server restart. Your SOP is saved; retry analysis."

    @api.post("/documents/upload", status_code=202)
    async def upload_document(request: Request, background_tasks: BackgroundTasks):
        company = " ".join(request.query_params.get("company", "").split())
        filename = request.query_params.get("filename", "uploaded-sop.pdf")
        if not company or len(company) > 200 or len(filename) > 255:
            raise HTTPException(422, "Enter a company name (up to 200 characters) and a filename up to 255 characters")
        content = await request.body()
        if len(content) > 25_000_000:
            raise HTTPException(413, "File exceeds 25 MB")
        content_type = request.headers.get("content-type", "").split(";")[0]
        try:
            if content_type == "application/pdf":
                source = "\n\n".join(pdf_pages(content))
            elif content_type == "text/plain":
                source = content.decode("utf-8-sig")
            else:
                raise HTTPException(415, "Upload a PDF or UTF-8 text file")
            if not source.strip() or len(source) > MAX_SOURCE or "\x00" in source:
                raise ValueError(f"SOP must contain 1–{MAX_SOURCE:,} readable characters")
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            existing = session.scalars(select(SavedDocument.company).distinct()).all()
            company = next((name for name in existing if name.casefold() == company.casefold()), company)
            document = SavedDocument(filename=filename, company=company, content=content,
                                     content_type=content_type, extracted_text=source)
            session.add(document)
            session.flush()
            result = document_view(document)
        background_tasks.add_task(analyze_document, result["id"])
        return result

    @api.get("/documents")
    def list_documents():
        with Session(db) as session:
            return [document_view(document) for document in session.scalars(
                select(SavedDocument).order_by(SavedDocument.created_at.desc(), SavedDocument.id))]

    @api.get("/documents/{document_id}/download")
    def download_document(document_id: str):
        from urllib.parse import quote
        with Session(db) as session:
            document = session.get(SavedDocument, document_id)
            if document is None:
                raise HTTPException(404, "SOP not found")
            return Response(document.content, media_type=document.content_type,
                            headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote(document.filename, safe="")})

    @api.post("/documents/{document_id}/retry", status_code=202)
    def retry_document(document_id: str, background_tasks: BackgroundTasks):
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            document = session.get(SavedDocument, document_id)
            if document is None:
                raise HTTPException(404, "SOP not found")
            if document.status in {"pending", "analyzing"}:
                raise HTTPException(409, "Extraction is already running")
            document.status, document.error = "pending", None
            result = document_view(document)
        background_tasks.add_task(analyze_document, document_id)
        return result

    @api.get("/evaluation/cases")
    def evaluation_cases():
        return [{"id": c["id"], "title": c["title"]} for c in CASES]

    @api.post("/evaluation/run")
    def evaluate(request: BenchmarkRequest):
        try:
            return run_benchmark(llm, request.case_ids)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None

    @api.get("/drafts")
    def drafts():
        with Session(db) as session:
            return [draft_view(r.id, r.snapshot) for r in session.scalars(
                select(SavedDraft).order_by(SavedDraft.created_at.desc())
            )]

    @api.post("/drafts", status_code=201)
    def new_draft(request: NewDraft):
        with Session(db) as session, session.begin():
            row = SavedDraft(snapshot={"goal": request.goal, "answers": [], "analysis_id": None})
            session.add(row)
            session.flush()
            return draft_view(row.id, row.snapshot)

    def get_draft(session, identifier):
        row = session.get(SavedDraft, identifier)
        if row is None:
            raise HTTPException(404, "Workflow draft not found")
        return row

    @api.post("/drafts/{draft_id}/answers")
    def answer_draft(draft_id: str, request: DraftAnswer):
        with Session(db) as session, session.begin():
            row = get_draft(session, draft_id)
            answers = row.snapshot["answers"]
            if request.turn < len(answers) and answers[request.turn] == request.answer:
                return draft_view(row.id, row.snapshot)
            if request.turn != len(answers) or row.snapshot.get("analysis_id"):
                raise HTTPException(409, "This question was already answered. Refresh the draft.")
            row.snapshot = {**row.snapshot, "answers": [*answers, request.answer]}
            session.flush()
            return draft_view(row.id, row.snapshot)

    @api.post("/drafts/{draft_id}/compile", response_model=AnalysisResponse)
    def compile_draft(draft_id: str):
        with Session(db) as session:
            draft = get_draft(session, draft_id)
            if draft.snapshot.get("analysis_id"):
                return retrieve(draft.snapshot["analysis_id"])
            snapshot, version = dict(draft.snapshot), draft.version
        try:
            result = compile_sop(draft_source(snapshot), llm, [])
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        result.origin = "guided"
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            draft = get_draft(session, draft_id)
            if draft.version != version:
                raise HTTPException(409, "Draft changed while generating. Refresh and retry.")
            row = SavedAnalysis(snapshot=result.model_dump(mode="json"))
            session.add(row)
            session.flush()
            draft.snapshot = {**snapshot, "analysis_id": row.id}
            session.flush()
            return AnalysisResponse(id=row.id, created_at=row.created_at, company=row.company, analysis=result)

    @api.post("/canvas/chat", response_model=ChatResponse)
    def canvas_chat(request: ChatRequest):
        if is_greeting(request.message):
            return ChatResponse(
                answer="Hi! Ask me what your SOP says, what would happen in a scenario, or for a workflow diagram.",
                visuals=[],
            )
        analysis = None
        company = request.company
        document_id = None
        if request.analysis_id:
            with Session(db) as session:
                selected = get_saved(session, request.analysis_id)
                if company and company != selected.company:
                    raise HTTPException(422, 'Selected workflow does not belong to this company')
                company = selected.company
                analysis = Analysis.model_validate(selected.snapshot)
                document_id = analysis.document_id
                if analysis.quality_status == 'needs_review':
                    return ChatResponse(answer='This extracted result needs source review. Choose an accepted workflow or search the company SOPs.', visuals=[])
        sources = []
        saved_workflow = analysis is not None and request.message.strip().lower().rstrip(".!?") in {
            "show the saved workflow", "show saved workflow", "show the original workflow",
        }
        if company and not saved_workflow:
            analysis_scope = request.analysis_id if not document_id else None
            previous_questions = [m.content for m in request.history if m.role == "user" and not is_greeting(m.content)]
            query = contextual_query(request.message, previous_questions)
            overview = getattr(semantic_search, "overview", None)
            if overview and (is_overview_question(query) or is_generic_visual_request(query)):
                sources = overview(company, document_id, analysis_scope)
            else:
                sources = search_sources(query, company, document_id, analysis_id=analysis_scope, limit=8)
                nearby = getattr(semantic_search, "nearby_sources", None)
                if nearby and requests_workflow(request.message):
                    sources += nearby(company, sources)
            if not sources:
                return ChatResponse(answer='I could not find sufficiently relevant passages in the selected company SOPs. Please specify the procedure or provide more context.', visuals=[])
            for index, source in enumerate(sources, 1):
                source['citation'] = 'R' + str(index)
            if analysis is None:
                workflow_hit = next((hit for hit in sources if hit.get('kind') == 'workflow' and hit.get('analysis_id')), None)
                if workflow_hit:
                    with Session(db) as session:
                        analysis = Analysis.model_validate(get_saved(session, workflow_hit['analysis_id']).snapshot)
        try:
            return respond(request, llm, analysis, sources, saved_workflow=saved_workflow)
        except ValueError:
            raise HTTPException(502, "Provider returned an invalid canvas response") from None

    def search_sources(query, company, document_id=None, workflow_only=False, **options):
        try:
            return semantic_search.search(query, company, document_id, workflow_only=workflow_only, **options)
        except (ImportError, OSError, RuntimeError, ValueError):
            raise HTTPException(503, 'Semantic search is unavailable. Check the local embedding model installation and retry.') from None

    @api.get('/search')
    def search(query: str, company: str, workflow_only: bool = False):
        if not query.strip() or len(query) > 6000 or not company.strip() or len(company) > 200:
            raise HTTPException(422, 'Provide a query and company name')
        return {'results': search_sources(query.strip(), company, workflow_only=workflow_only),
                'method': 'hybrid_keyword_vector_rerank'}

    @api.post("/analyses", response_model=AnalysisResponse, status_code=201)
    def analyze(request: AnalyzeRequest):
        try:
            result = compile_sop(request.source, llm, request.rules)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            row = SavedAnalysis(snapshot=result.model_dump(mode="json"), company=request.company.strip() or "Unassigned")
            session.add(row)
            session.flush()
            return AnalysisResponse(id=row.id, created_at=row.created_at, company=row.company, analysis=result)

    @api.get("/analyses", response_model=list[AnalysisResponse])
    def listing():
        with Session(db) as session:
            return [
                AnalysisResponse(
                    id=row.id,
                    created_at=row.created_at,
                    company=row.company,
                    analysis=Analysis.model_validate(row.snapshot),
                )
                for row in session.scalars(
                    select(SavedAnalysis).order_by(
                        SavedAnalysis.created_at.desc(), SavedAnalysis.id
                    )
                )
            ]

    @api.get("/analyses/{analysis_id}", response_model=AnalysisResponse)
    def retrieve(analysis_id: str):
        with Session(db) as session:
            row = get_saved(session, analysis_id)
            return AnalysisResponse(
                id=row.id, created_at=row.created_at, company=row.company, analysis=Analysis.model_validate(row.snapshot)
            )

    @api.get("/analyses/{analysis_id}/findings")
    def findings(analysis_id: str):
        return retrieve(analysis_id).analysis.findings

    @api.post("/analyses/{analysis_id}/versions", response_model=AnalysisResponse, status_code=201)
    def create_version(analysis_id: str, request: RevisionRequest):
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            parent = get_saved(session, analysis_id)
            original = Analysis.model_validate(parent.snapshot)
            try:
                result = revise(original, analysis_id, request)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
            row = SavedAnalysis(snapshot=result.model_dump(mode="json"), company=parent.company)
            session.add(row)
            session.flush()
            return AnalysisResponse(id=row.id, created_at=row.created_at, company=row.company, analysis=result)

    @api.get("/analyses/{analysis_id}/versions", response_model=list[AnalysisResponse])
    def version_history(analysis_id: str):
        history: list[AnalysisResponse] = []
        with Session(db) as session:
            current: str | None = analysis_id
            while current and len(history) < 100:
                row = get_saved(session, current)
                analysis = Analysis.model_validate(row.snapshot)
                history.append(AnalysisResponse(id=row.id, created_at=row.created_at, company=row.company, analysis=analysis))
                current = analysis.parent_analysis_id
        return history

    @api.post("/analyses/{analysis_id}/scenarios", status_code=201)
    def scenario(analysis_id: str, request: Scenario):
        with Session(db) as session, session.begin():
            lock_workspace_writes(session)
            original = Analysis.model_validate(get_saved(session, analysis_id).snapshot)
            try:
                result = simulate(original, request)
            except ValueError:
                raise HTTPException(422, "Invalid scenario or rule references after edit") from None
            row = SavedScenario(
                analysis_id=analysis_id, definition=request.model_dump(), result=result
            )
            session.add(row)
            session.flush()
            return {"id": row.id, **result}

    @api.get("/analyses/{analysis_id}/report")
    def report(analysis_id: str):
        import networkx as nx

        saved = retrieve(analysis_id)
        with Session(db) as session:
            scenarios = [
                {"id": row.id, "definition": row.definition, "result": row.result}
                for row in session.scalars(
                    select(SavedScenario).where(SavedScenario.analysis_id == analysis_id)
                )
            ]
        return {
            **saved.model_dump(mode="json"),
            "graph": nx.node_link_data(graph(saved.analysis.process)),
            "scenarios": scenarios,
            "methodology": "Draft extraction → AI source review → evidence validation → deterministic directed multigraph checks. Manual revisions rerun evidence and graph checks.",
            "limitations": LIMITATIONS,
        }

    return api


app = create_app()
