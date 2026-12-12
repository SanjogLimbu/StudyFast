from fsrs import Card
from sqlalchemy import select

from models import FlashcardProgress

##

# A flashcard counts as fully learned once its memory is expected to last this many days.
LEARNED_DAYS = 7

##

# Half of a topic's mastery is how well its flashcards are remembered, and half is its quiz score.
# A topic missing one of them is scored on the other alone, and one missing both on its lesson.
def update_mastery(db, topic_mastery):
    topic = topic_mastery.topic

    flashcard_ids = [
        flashcard.id
        for flashcard in topic.flashcards
    ]


    if (not flashcard_ids and not topic.questions):
        sections = topic.lesson_sections

        if (sections):
            topic_mastery.mastery = round(min(topic_mastery.lesson_sections_completed / len(sections), 1) * 100, 1)

        else:
            topic_mastery.mastery = 100.0 if topic_mastery.lesson_read else 0.0


        return


    # A topic without flashcards is scored on its quiz alone.
    if (not flashcard_ids):
        topic_mastery.mastery = round(topic_mastery.quiz_mastery, 1)

        return


    progress_records = db.scalars(
        select(FlashcardProgress)
        .where(
            FlashcardProgress.user_id == topic_mastery.user_id,
            FlashcardProgress.flashcard_id.in_(flashcard_ids)
        )
    ).all()

    learned = 0

    # A flashcard that was never reviewed has no progress record, so it adds nothing.
    for progress in progress_records:
        stability = Card.from_json(progress.fsrs_data).stability
        learned += min(stability / LEARNED_DAYS, 1)


    memory = learned / len(flashcard_ids) * 100

    if (not topic.questions):
        topic_mastery.mastery = round(memory, 1)

        return


    topic_mastery.mastery = round((memory + topic_mastery.quiz_mastery) / 2, 1)
