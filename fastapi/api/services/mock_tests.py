import random
from datetime import datetime, timedelta, timezone

##

# Units, and documents for the final exam, need this many topics to get a test.
MIN_TEST_TOPICS = 5

# Questions per topic, then the fewest and most questions in a test.
CHECKPOINT_QUESTIONS = (3, 10, 20)
FINAL_EXAM_QUESTIONS = (2, 15, 40)

SECONDS_PER_QUESTION = 90

# Answers arriving this long after the time limit still count, to allow for a slow network.
GRACE_SECONDS = 30

##

def unit_topics(document, unit) -> list:
    return [
        topic
        for topic in document.topics
        if topic.unit_id == unit.id
    ]

# The last unit has no checkpoint, as the final exam comes straight after it.
def checkpoint_units(document) -> list:
    if (not document.include_questions):
        return []


    return [
        unit
        for unit in document.units[:-1]
        if len(unit_topics(document, unit)) >= MIN_TEST_TOPICS
    ]

def has_final_exam(document) -> bool:
    return document.include_questions and len(document.topics) >= MIN_TEST_TOPICS

# A test opens once all of its topics are unlocked and generated.
def is_open(topics, user_id: int) -> bool:
    for topic in topics:
        record = next(
            (
                record
                for record in topic.mastery_records
                if record.user_id == user_id
            ),
            None
        )

        if (record is None or record.status != "unlocked" or topic.content_status != "ready"):
            return False


    return True

# Takes questions from each topic in turn, so every topic is covered about equally.
def pick_questions(questions_by_topic: list[list], final_exam: bool) -> list:
    per_topic, fewest, most = FINAL_EXAM_QUESTIONS if final_exam else CHECKPOINT_QUESTIONS
    total = min(max(per_topic * len(questions_by_topic), fewest), most)

    pools = [
        random.sample(questions, k=len(questions))
        for questions in questions_by_topic
    ]

    picked = []

    while (len(picked) < total and any(pools)):
        for pool in pools:
            if (pool and len(picked) < total):
                picked.append(pool.pop())


    random.shuffle(picked)

    return picked

def deadline(test) -> datetime:
    return test.started_at + timedelta(seconds=test.time_limit_seconds)

def is_expired(test) -> bool:
    return datetime.now(timezone.utc) > deadline(test) + timedelta(seconds=GRACE_SECONDS)

# The same order every time the test is loaded, so option letters don't move around.
def shuffled_options(test, question) -> list[str]:
    return random.Random(f"{test.id}-{question.id}").sample(question.options, k=len(question.options))
