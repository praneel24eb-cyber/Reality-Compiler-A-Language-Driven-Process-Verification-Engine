"""Persist source PDFs and associate analyses with companies."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.add_column("analyses", sa.Column("company", sa.String(200), nullable=False, server_default="Unassigned"))
    op.create_table(
        "documents",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("content_type", sa.String(100), nullable=False, server_default="application/pdf"),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("extracted_text", sa.Text(), nullable=False),
        sa.Column("company", sa.String(200), nullable=False, server_default="Unassigned"),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("analysis_id", sa.String(36), nullable=True),
        sa.Column("error", sa.String(1000), nullable=True),
    )


def downgrade():
    op.drop_table("documents")
    op.drop_column("analyses", "company")
