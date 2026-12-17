"""Persist local embedding vectors with model/content fingerprints."""
import sqlalchemy as sa
from alembic import op

revision = '0005'
down_revision = '0004'


def upgrade():
    op.create_table('text_vectors',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('model', sa.String(200), nullable=False),
        sa.Column('vector', sa.JSON(), nullable=False))


def downgrade():
    op.drop_table('text_vectors')
