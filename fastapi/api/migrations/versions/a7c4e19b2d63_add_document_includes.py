"""add document includes

Revision ID: a7c4e19b2d63
Revises: f3a9c2d81e57
Create Date: 2026-12-12 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a7c4e19b2d63'
down_revision: Union[str, Sequence[str], None] = 'f3a9c2d81e57'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('documents', sa.Column('include_lesson', sa.Boolean(), server_default='true', nullable=False))
    op.add_column('documents', sa.Column('include_flashcards', sa.Boolean(), server_default='true', nullable=False))
    op.add_column('documents', sa.Column('include_questions', sa.Boolean(), server_default='true', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('documents', 'include_questions')
    op.drop_column('documents', 'include_flashcards')
    op.drop_column('documents', 'include_lesson')
