"""Store workflow results and extraction progress for each uploaded SOP."""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.add_column("documents", sa.Column("extraction", sa.JSON(), nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("documents", "extraction")
