"""add daily review

Revision ID: 9d3b6f2e8a14
Revises: 4c8e2a9f1b37
Create Date: 2026-12-14 13:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '9d3b6f2e8a14'
down_revision: Union[str, Sequence[str], None] = '4c8e2a9f1b37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('flashcard_progress', sa.Column('due', sa.DateTime(timezone=True), nullable=True))

    # Existing cards keep their due date from the FSRS data.
    op.execute("UPDATE flashcard_progress SET due = (fsrs_data::jsonb ->> 'due')::timestamptz")
    op.alter_column('flashcard_progress', 'due', nullable=False)
    op.create_index(op.f('ix_flashcard_progress_due'), 'flashcard_progress', ['due'], unique=False)

    op.add_column('users', sa.Column('review_emails', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('users', sa.Column('timezone', sa.String(length=64), nullable=True))
    op.add_column('users', sa.Column('last_review_email', sa.Date(), nullable=True))
    op.add_column('users', sa.Column('email_token', sa.String(length=64), nullable=True))
    op.create_unique_constraint('users_email_token_key', 'users', ['email_token'])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('users_email_token_key', 'users', type_='unique')
    op.drop_column('users', 'email_token')
    op.drop_column('users', 'last_review_email')
    op.drop_column('users', 'timezone')
    op.drop_column('users', 'review_emails')

    op.drop_index(op.f('ix_flashcard_progress_due'), table_name='flashcard_progress')
    op.drop_column('flashcard_progress', 'due')
