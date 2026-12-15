import secrets

from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.dialects.postgresql import insert

from database import get_db
from models import Document, Flashcard, FlashcardProgress, StudyDay, Topic, User
from schemas import ReminderSettings
from routers.auth import get_current_user
from services.review import due_count, review_minutes

##

router = APIRouter(
    prefix="/review",
    tags=["review"]
)

##

# Only cards the user has already studied are reviewed here. New cards are learned inside their topic.
@router.get("/summary")
def summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    count = due_count(db, current_user.id, now)

    next_due = db.scalar(
        select(func.min(FlashcardProgress.due))
        .where(
            FlashcardProgress.user_id == current_user.id,
            FlashcardProgress.due > now
        )
    )

    return {
        "due": count,
        "minutes": review_minutes(count),
        "next_due": next_due.isoformat() if next_due else None
    }

# The most overdue card from any of the user's documents. It is graded with POST /flashcards/{id}/review.
@router.get("/next")
def next_card(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)

    row = db.execute(
        select(Flashcard, Topic.name, Document.title)
        .join(FlashcardProgress, FlashcardProgress.flashcard_id == Flashcard.id)
        .join(Topic, Flashcard.topic_id == Topic.id)
        .join(Document, Topic.document_id == Document.id)
        .where(
            FlashcardProgress.user_id == current_user.id,
            Document.user_id == current_user.id,
            FlashcardProgress.due <= now
        )
        .order_by(FlashcardProgress.due)
        .limit(1)
    ).first()

    if (row is None):
        return {
            "state": "done"
        }


    flashcard, topic_name, document_title = row

    return {
        "state": "card",
        "id": flashcard.id,
        "front": flashcard.front,
        "back": flashcard.back,
        "topic": topic_name,
        "document": document_title,
        "remaining": due_count(db, current_user.id, now)
    }

# Called when the user clears their review, which counts as a study day for the streak.
@router.post("/complete")
def complete(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)

    if (due_count(db, current_user.id, now) > 0):
        raise HTTPException(
            status_code=409,
            detail="Cards are still due."
        )


    db.execute(
        insert(StudyDay)
        .values(
            user_id=current_user.id,
            day=now.date()
        )
        .on_conflict_do_nothing()
    )

    db.commit()

@router.get("/reminders")
def get_reminders(current_user: User = Depends(get_current_user)):
    return {
        "enabled": current_user.review_emails
    }

@router.put("/reminders")
def set_reminders(
    settings: ReminderSettings,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if (settings.enabled):
        try:
            ZoneInfo(settings.timezone)

        except (ZoneInfoNotFoundError, ValueError):
            raise HTTPException(
                status_code=422,
                detail="Unknown timezone."
            )


        current_user.timezone = settings.timezone

        if (current_user.email_token is None):
            current_user.email_token = secrets.token_urlsafe(32)


    current_user.review_emails = settings.enabled
    db.commit()

    return {
        "enabled": current_user.review_emails
    }

# Linked from each reminder. POST is the one-click unsubscribe that email clients send.
@router.get("/unsubscribe", response_class=HTMLResponse)
@router.post("/unsubscribe", response_class=HTMLResponse)
def unsubscribe(
    token: str,
    db: Session = Depends(get_db)
):
    user = db.scalar(
        select(User)
        .where(User.email_token == token)
    )

    if (user is None):
        raise HTTPException(
            status_code=404,
            detail="Link not found."
        )


    user.review_emails = False
    db.commit()

    return "<p style=\"font-family: sans-serif; text-align: center; margin-top: 80px\">You won't get review reminders anymore. You can turn them back on from your account page.</p>"
