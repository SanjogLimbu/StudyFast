import math
import os
import traceback

from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import resend
from dotenv import load_dotenv
from sqlalchemy import func, select

from database import SessionLocal
from models import FlashcardProgress, StudyDay, User

##

load_dotenv()

APP_URL = os.environ["APP_URL"]
resend.api_key = os.environ["RESEND_API_KEY"]

REVIEW_REMINDER_HTML = (Path(__file__).resolve().parent.parent / "emails" / "review_reminder.html").read_text(encoding="utf-8")

SECONDS_PER_CARD = 20

# Reminders go out at 6pm local time, and only when enough cards are due to be worth an email.
REMINDER_HOUR = 18
MIN_REMINDER_CARDS = 5

##

def due_count(db, user_id: int, now: datetime) -> int:
    return db.scalar(
        select(func.count())
        .select_from(FlashcardProgress)
        .where(
            FlashcardProgress.user_id == user_id,
            FlashcardProgress.due <= now
        )
    )

def review_minutes(count: int) -> int:
    return max(1, math.ceil(count * SECONDS_PER_CARD / 60))

def unsubscribe_url(user: User) -> str:
    return f"{APP_URL}/api/review/unsubscribe?token={user.email_token}"

def send_review_reminder(user: User, count: int):
    html = (
        REVIEW_REMINDER_HTML
        .replace("{{count}}", str(count))
        .replace("{{minutes}}", str(review_minutes(count)))
        .replace("{{review_url}}", f"{APP_URL}/review")
        .replace("{{unsubscribe_url}}", unsubscribe_url(user))
    )

    params: resend.Emails.SendParams = {
        "from": "StudyFast <onboarding@studyfast.now>",
        "to": user.email,
        "subject": f"{count} flashcards are ready to review",
        "html": html,

        # Lets email clients show their own unsubscribe button.
        "headers": {
            "List-Unsubscribe": f"<{unsubscribe_url(user)}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
        }
    }

    resend.Emails.send(params)

# Run every hour, so each user is checked once in their own reminder hour.
def send_review_reminders():
    db = SessionLocal()
    now = datetime.now(timezone.utc)

    try:
        users = db.scalars(
            select(User)
            .where(
                User.review_emails,
                User.email_verified,
                User.timezone.is_not(None)
            )
        ).all()

        for user in users:
            local_now = now.astimezone(ZoneInfo(user.timezone))

            if (local_now.hour != REMINDER_HOUR or user.last_review_email == local_now.date()):
                continue


            # Study days are UTC dates, like the streak calendar.
            studied_today = db.scalar(
                select(StudyDay.id)
                .where(
                    StudyDay.user_id == user.id,
                    StudyDay.day == now.date()
                )
            )

            count = due_count(db, user.id, now)

            if (studied_today or count < MIN_REMINDER_CARDS):
                continue


            # One failed email shouldn't stop everyone else's.
            try:
                send_review_reminder(user, count)

            except Exception:
                traceback.print_exc()

                continue


            user.last_review_email = local_now.date()
            db.commit()

    finally:
        db.close()
