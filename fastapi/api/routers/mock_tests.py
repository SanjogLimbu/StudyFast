from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from database import get_db
from models import Document, MockTest, Question, Topic, User
from schemas import MockTestAnswer, StartMockTest
from routers.auth import get_current_user
from services.mock_tests import (
    SECONDS_PER_QUESTION,
    checkpoint_units,
    deadline,
    has_final_exam,
    is_expired,
    is_open,
    pick_questions,
    shuffled_options,
    unit_topics
)

##

router = APIRouter(
    prefix="/mock-tests",
    tags=["mock-tests"]
)

##

# In the test's order. Questions deleted by regenerating their topic are left out.
def test_questions(db, test) -> list[Question]:
    questions = db.scalars(
        select(Question)
        .options(selectinload(Question.topic).selectinload(Topic.unit))
        .where(Question.id.in_(test.question_ids))
    ).all()

    questions_by_id = {
        question.id: question
        for question in questions
    }

    return [
        questions_by_id[question_id]
        for question_id in test.question_ids
        if question_id in questions_by_id
    ]

def finish(test, questions):
    correct = sum(
        test.answers.get(str(question.id)) == question.answer
        for question in questions
    )

    test.score = round(correct / len(questions) * 100, 1) if questions else 0
    test.submitted_at = datetime.now(timezone.utc)

def get_test(db, current_user, test_id: int, lock: bool = False) -> MockTest:
    query = (
        select(MockTest)
        .where(
            MockTest.id == test_id,
            MockTest.user_id == current_user.id
        )
    )

    if (lock):
        query = query.with_for_update()


    test = db.scalar(query)

    if (test is None):
        raise HTTPException(
            status_code=404,
            detail="Test not found."
        )


    return test

def test_response(db, test) -> dict:
    questions = test_questions(db, test)

    # A test left open past its time limit is marked with the answers saved so far.
    if (test.submitted_at is None and is_expired(test)):
        finish(test, questions)
        db.commit()


    response = {
        "id": test.id,
        "document_id": test.document_id,
        "unit_id": test.unit_id,
        "title": test.unit.name if test.unit else "Final exam",
        "submitted": test.submitted_at is not None
    }

    if (test.submitted_at is None):
        time_left = (deadline(test) - datetime.now(timezone.utc)).total_seconds()

        return response | {
            "time_left": max(int(time_left), 0),
            "answers": test.answers,
            "questions": [
                {
                    "id": question.id,
                    "question": question.question,
                    "options": shuffled_options(test, question)
                }
                for question in questions
            ]
        }


    # Checkpoints are broken down by topic, and the final exam by unit when the document has them.
    sections = {}

    for question in questions:
        topic = question.topic
        group = topic.unit if (test.unit_id is None and topic.unit) else topic

        section = sections.setdefault(group.order_index, {"name": group.name, "correct": 0, "total": 0})
        section["total"] += 1
        section["correct"] += test.answers.get(str(question.id)) == question.answer


    return response | {
        "score": test.score,
        "sections": [sections[order] for order in sorted(sections)],
        "questions": [
            {
                "id": question.id,
                "question": question.question,
                "options": shuffled_options(test, question),
                "chosen": test.answers.get(str(question.id)),
                "answer": question.answer,
                "solution": question.solution
            }
            for question in questions
        ]
    }

##

@router.post("", status_code=status.HTTP_201_CREATED)
def start_mock_test(
    body: StartMockTest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Lock the document so a double click can't start two tests.
    document = db.scalar(
        select(Document)
        .options(
            selectinload(Document.topics).selectinload(Topic.mastery_records),
            selectinload(Document.units)
        )
        .where(
            Document.id == body.document_id,
            Document.user_id == current_user.id
        )
        .with_for_update(of=Document)
    )

    if (document is None):
        raise HTTPException(
            status_code=404,
            detail="Document not found."
        )


    if (body.unit_id is None):
        topics = document.topics if has_final_exam(document) else None

    else:
        unit = next(
            (
                unit
                for unit in checkpoint_units(document)
                if unit.id == body.unit_id
            ),
            None
        )

        topics = unit_topics(document, unit) if unit else None


    if (topics is None):
        raise HTTPException(
            status_code=404,
            detail="Test not found."
        )


    if (not is_open(topics, current_user.id)):
        raise HTTPException(
            status_code=403,
            detail="Test is locked."
        )


    # Carry on with an unfinished test rather than starting another.
    unfinished = db.scalar(
        select(MockTest)
        .where(
            MockTest.user_id == current_user.id,
            MockTest.document_id == document.id,
            MockTest.unit_id == body.unit_id,
            MockTest.submitted_at.is_(None)
        )
        .order_by(MockTest.id.desc())
    )

    if (unfinished):
        if (not is_expired(unfinished)):
            return {"id": unfinished.id}


        finish(unfinished, test_questions(db, unfinished))


    questions = db.scalars(
        select(Question)
        .where(Question.topic_id.in_([topic.id for topic in topics]))
    ).all()

    questions_by_topic = [
        [
            question
            for question in questions
            if question.topic_id == topic.id
        ]
        for topic in topics
    ]

    picked = pick_questions(questions_by_topic, body.unit_id is None)

    if (not picked):
        raise HTTPException(
            status_code=409,
            detail="This test has no questions."
        )


    test = MockTest(
        user_id=current_user.id,
        document_id=document.id,
        unit_id=body.unit_id,
        question_ids=[question.id for question in picked],
        answers={},
        started_at=datetime.now(timezone.utc),
        time_limit_seconds=len(picked) * SECONDS_PER_QUESTION
    )

    db.add(test)
    db.commit()

    return {"id": test.id}

@router.get("/{test_id}")
def get_mock_test(
    test_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    test = get_test(db, current_user, test_id)

    return test_response(db, test)

@router.put("/{test_id}/answers")
def answer_mock_test(
    test_id: int,
    body: MockTestAnswer,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Locked so quick answers in a row can't overwrite each other.
    test = get_test(db, current_user, test_id, lock=True)

    if (test.submitted_at is not None or is_expired(test)):
        raise HTTPException(
            status_code=409,
            detail="Test is already finished."
        )


    question = db.get(Question, body.question_id)

    if (body.question_id not in test.question_ids or question is None or body.answer not in question.options):
        raise HTTPException(
            status_code=400,
            detail="Invalid answer."
        )


    # A new dict, as changing the JSONB dict in place isn't saved.
    test.answers = test.answers | {str(question.id): body.answer}
    db.commit()

@router.post("/{test_id}/submit")
def submit_mock_test(
    test_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    test = get_test(db, current_user, test_id, lock=True)

    if (test.submitted_at is None):
        finish(test, test_questions(db, test))
        db.commit()


    return test_response(db, test)
