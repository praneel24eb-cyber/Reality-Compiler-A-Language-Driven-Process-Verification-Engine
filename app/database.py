"""Portable transactional snapshots; schema is managed only through Alembic."""

import os
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, DateTime, ForeignKey, LargeBinary, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class TextVector(Base):
    __tablename__ = 'text_vectors'
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    model: Mapped[str] = mapped_column(String(200))
    vector: Mapped[list] = mapped_column(JSON)


class SavedAnalysis(Base):
    __tablename__ = "analyses"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    snapshot: Mapped[dict] = mapped_column(JSON)
    company: Mapped[str] = mapped_column(String(200), default="Unassigned", nullable=False)


class SavedDocument(Base):
    __tablename__ = "documents"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(100), default="application/pdf")
    content: Mapped[bytes] = mapped_column(LargeBinary)
    extracted_text: Mapped[str] = mapped_column()
    company: Mapped[str] = mapped_column(String(200), default="Unassigned", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    analysis_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    error: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    extraction: Mapped[dict] = mapped_column(JSON, default=dict)


class SavedScenario(Base):
    __tablename__ = "scenarios"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    analysis_id: Mapped[str] = mapped_column(ForeignKey("analyses.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    definition: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)


class SavedDraft(Base):
    __tablename__ = "drafts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    snapshot: Mapped[dict] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(default=1, nullable=False)
    __mapper_args__ = {"version_id_col": version}  # noqa: RUF012 -- SQLAlchemy declarative configuration


def make_engine():
    """Create a configured engine without changing its schema."""
    return create_engine(os.getenv("DATABASE_URL", "sqlite:///./reality.db"), pool_pre_ping=True)


def order_document_workflows(session, document):
    """Number saved procedures by source position after extraction or partial recovery."""
    metadata = dict(document.extraction or {})
    results = dict(metadata.get("results", {}))
    ordered = []
    for key, result in results.items():
        row = session.get(SavedAnalysis, result["id"])
        if row is None:
            continue
        spans = row.snapshot.get("sentences", [])
        start = min((span["start"] for span in spans if span.get("start") is not None), default=10**12)
        ordered.append((start, result["title"], key, row))
    ordered.sort(key=lambda item: (item[0], item[1], item[2]))
    for number, (_, _, key, row) in enumerate(ordered, 1):
        row.snapshot = {**row.snapshot, "workflow_order": number}
        results[key] = {**results[key], "order": number}
    document.extraction = {**metadata, "results": results}
    if ordered:
        document.analysis_id = ordered[0][3].id
