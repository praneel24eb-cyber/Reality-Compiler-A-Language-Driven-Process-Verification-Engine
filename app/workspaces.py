"""Manage company workspaces stored across SOPs and workflow analyses."""

from fastapi import APIRouter, HTTPException, Response
from pydantic import Field
from sqlalchemy import delete, select, text, update
from sqlalchemy.orm import Session

from app.database import SavedAnalysis, SavedDocument, SavedDraft, SavedScenario
from app.models import Contract


class RenameWorkspace(Contract):
    company: str = Field(min_length=1, max_length=200)
    name: str = Field(min_length=1, max_length=200)


class DeleteWorkspace(Contract):
    company: str = Field(min_length=1, max_length=200)
    confirmation: str = Field(min_length=1, max_length=200)


def lock_workspace_writes(session: Session) -> None:
    """Serialize short workspace writes before reading the records they will change."""
    dialect = session.get_bind().dialect.name
    if dialect == "sqlite":
        session.execute(text("BEGIN IMMEDIATE"))
    elif dialect == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(524341, 1)"))


def workspace_analysis_ids(session: Session, company: str) -> list[str]:
    analyses = list(session.scalars(select(SavedAnalysis.id).where(SavedAnalysis.company == company)))
    statuses = list(session.scalars(select(SavedDocument.status).where(SavedDocument.company == company)))
    if not analyses and not statuses:
        raise HTTPException(404, "Workspace not found.")
    if any(status in {"pending", "analyzing"} for status in statuses):
        raise HTTPException(409, "Wait for SOP extraction to finish before changing this workspace.")
    return analyses


def workspace_routes(engine) -> APIRouter:
    router = APIRouter(prefix="/workspaces")

    @router.patch("")
    def rename_workspace(request: RenameWorkspace):
        name = " ".join(request.name.split())
        if not name or any(ord(character) < 32 for character in name):
            raise HTTPException(422, "Enter a valid company name.")
        with Session(engine) as session, session.begin():
            lock_workspace_writes(session)
            workspace_analysis_ids(session, request.company)
            existing = set(session.scalars(select(SavedAnalysis.company).distinct()))
            existing.update(session.scalars(select(SavedDocument.company).distinct()))
            if any(company != request.company and company.casefold() == name.casefold() for company in existing):
                raise HTTPException(409, "A workspace with that company name already exists.")
            for model in (SavedAnalysis, SavedDocument):
                session.execute(update(model).where(model.company == request.company).values(company=name))
        return {"company": name}

    @router.delete("", status_code=204, response_class=Response)
    def delete_workspace(request: DeleteWorkspace):
        if request.confirmation != request.company:
            raise HTTPException(422, "Type the company name exactly to confirm deletion.")
        with Session(engine) as session, session.begin():
            lock_workspace_writes(session)
            analysis_ids = workspace_analysis_ids(session, request.company)
            if analysis_ids:
                owned_ids = set(analysis_ids)
                for draft in session.scalars(select(SavedDraft)):
                    if draft.snapshot.get("analysis_id") in owned_ids:
                        session.delete(draft)
                owned_analyses = select(SavedAnalysis.id).where(SavedAnalysis.company == request.company)
                session.execute(delete(SavedScenario).where(SavedScenario.analysis_id.in_(owned_analyses)))
                session.execute(delete(SavedAnalysis).where(SavedAnalysis.company == request.company))
            session.execute(delete(SavedDocument).where(SavedDocument.company == request.company))
        return Response(status_code=204)

    return router
