from pathlib import Path
from uuid import uuid4
from rq import Retry

from job_queue import document_queue
from worker.tasks import process_document, process_topic

from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile, status
from openai import APITimeoutError
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.dialects.postgresql import insert

from datetime import datetime, timezone

from constants import MAX_DAILY_UPLOADS_FREE, MAX_DAILY_UPLOADS_PAID, MAX_DAILY_PROMPTS_FREE, MAX_DAILY_PROMPTS_PAID

from database import get_db
from models import Document, DocumentImage, MockTest, User, Topic, TopicMastery, StudyDay
from schemas import PromptRequest, HelpPrompt, DocumentOrder
from routers.auth import get_current_user
from services.mastery import update_mastery
from services.mock_tests import checkpoint_units, has_final_exam, is_open, unit_topics
from services.document_processing import UPLOAD_PATH, UnreadableDocumentError, extract_text, generate_help_response

##

router = APIRouter(
    prefix="/documents",
    tags=["documents"]
)

MIN_FILE_SIZE = 1 * 1024 # 1 KB
MAX_FILE_SIZE = MIN_FILE_SIZE * 1024 * 35  # 35 MB
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt"}

##

def uploads_today(user):
    today = datetime.now(timezone.utc).date()

    if (user.last_upload.astimezone(timezone.utc).date() != today):
        return 0 


    return user.uploads

def prompts_today(user):
    today = datetime.now(timezone.utc).date()

    if (user.last_prompt.astimezone(timezone.utc).date() != today):
        return 0 


    return user.prompts

def get_topics_and_document_mastery(current_user, document):
    topics = []
    document_mastery = 0 

    for topic in document.topics:
        mastery_record = next(
            (
                record
                for record in topic.mastery_records
                if record.user_id == current_user.id
            ),
            None
        )


        if (not mastery_record):
            continue 


        mastery = mastery_record.mastery
        document_mastery += mastery 

        topics.append({
            "id": topic.id,
            "name": topic.name,
            "order_index": topic.order_index,
            "mastery": mastery,
            "status": mastery_record.status,
            "content_status": topic.content_status
        })


    if (document.topics):
        document_mastery = round(document_mastery / len(topics), 1)


    return topics, document_mastery

def check_includes(include_lesson, include_flashcards, include_questions):
    if (not (include_lesson or include_flashcards or include_questions)):
        raise HTTPException(
            status_code=422,
            detail="Choose at least one of lesson, flashcards or questions."
        )

def generate_topic_content(
    document_id: int,
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Lock the topic so a double click can't queue its generation twice.
    query = (
        select(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id,
            Topic.document_id == document_id,
            Document.user_id == current_user.id
        )
        .with_for_update(of=Topic)
    )

    topic = db.scalar(query)

    if (topic is None):
        raise HTTPException(
            status_code=404,
            detail="Topic not found."
        )


    mastery_record = db.scalar(
        select(TopicMastery)
        .where(
            TopicMastery.topic_id == topic.id,
            TopicMastery.user_id == current_user.id
        )
    )


    # Locked topics can't be generated so AI budget is only spent on topics the user has reached.
    if (mastery_record is None or mastery_record.status == "locked"):
        raise HTTPException(
            status_code=403,
            detail="Topic is locked."
        )


    if (topic.content_status not in ["empty", "failed"]):
        raise HTTPException(
            status_code=409,
            detail="Topic is already generated."
        )


    # User should see that their request actually went through and is processing.
    topic.content_status = "pending"
    db.commit()

    document_queue.enqueue(
        process_topic,
        topic.id,
        job_timeout=300,
        retry=Retry(
            max=3,
            interval=[10, 30, 60]
        )
    )

def finish_lesson(db, current_user, topic_mastery):
    first_time = not topic_mastery.lesson_read
    topic_mastery.lesson_read = True

    topic = topic_mastery.topic

    # The lesson is the last step of a topic without flashcards or questions.
    if (first_time and not topic.flashcards and not topic.questions):
        complete_topic(db, current_user, topic_mastery)

# Called once the topic's last included step is finished.
def complete_topic(db, current_user, topic_mastery):
    # Add a new streak day to the user. Model constraints ensure uniqueness so a check is not needed.
    db.execute(
        insert(StudyDay)
        .values(
            user_id=current_user.id,
            day=datetime.now(timezone.utc).date()
        )
        .on_conflict_do_nothing()
    )


    next_topic_mastery = db.scalar(
        select(TopicMastery)
        .join(Topic)
        .where(
            TopicMastery.user_id == current_user.id,
            Topic.document_id == topic_mastery.topic.document_id,
            Topic.order_index == topic_mastery.topic.order_index + 1
        )
    )


    if (next_topic_mastery and next_topic_mastery.status != "unlocked"):
        next_topic_mastery.status = "unlocked"
        next_topic = next_topic_mastery.topic

        # Topics made before content was generated per topic already have theirs.
        if (next_topic.content_status == "empty"):
            generate_topic_content(next_topic.document_id, next_topic.id, current_user, db)

##

@router.post(
    "/prompt",
    status_code=status.HTTP_201_CREATED
)
def prompt(
    user_prompt: PromptRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    user_uploads_today = uploads_today(current_user)

    if (user_uploads_today >= MAX_DAILY_UPLOADS_FREE):
        raise HTTPException(
            status_code=429,
            detail="You reached your daily upload limit."
        ) 

    check_includes(user_prompt.include_lesson, user_prompt.include_flashcards, user_prompt.include_questions)

    text = user_prompt.user_prompt
    
    document = Document(
        user_id=current_user.id,
        original_filename="[Prompt]",
        text=text,
        source="prompt",
        include_lesson=user_prompt.include_lesson,
        include_flashcards=user_prompt.include_flashcards,
        include_questions=user_prompt.include_questions
    )

    current_user.last_upload = datetime.now(timezone.utc)
    current_user.uploads = user_uploads_today + 1

    try:
        db.add(document)
        db.commit()
        db.refresh(document)

    except Exception:
        db.rollback()

        raise


    # Let AI Document processing be done in the background by a worker as it's expensive.
    document_queue.enqueue(
        process_document,
        document.id,
        job_timeout=300,
        retry=Retry(
            max=3,
            interval=[10, 30, 60]
        )
    )

@router.post(
    "/upload",
    status_code=status.HTTP_201_CREATED
)
def upload(
    file: UploadFile,
    include_lesson: bool = Form(True),
    include_flashcards: bool = Form(True),
    include_questions: bool = Form(True),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    check_includes(include_lesson, include_flashcards, include_questions)

    if (not file.filename):
        raise HTTPException(
            status_code=400,
            detail="File must have a filename."
        )

    # Check that the file is of a valid file type (PDF, DOCX, TXT) before uploading.
    extension = Path(file.filename).suffix.lower()

    if (extension not in ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=400,
            detail="File type is not supported."
        )

    db.refresh(current_user, with_for_update=True)
    user_uploads_today = uploads_today(current_user)

    if (user_uploads_today >= MAX_DAILY_UPLOADS_FREE):
        raise HTTPException(
            status_code=429,
            detail="You reached your daily upload limit."
        ) 

    # Stop users from uploading multiple files at once to reduce server load as document/prompt processing is expensive.
    query = (
        select(Document.id)
        .where(
            Document.user_id == current_user.id,
            Document.status.in_(["pending", "processing"])
        )
    ).limit(1)

    if (db.scalar(query)):
        raise HTTPException(
            status_code=429,
            detail="Wait for your previous upload to finish."
        )

    # Save the file temporarily under a folder named after the user id so its text can be extracted.
    # User folder must be dynamically created if it does not exist (first time uploading).
    # Github does not track empty folders so this is also needed to dynamically create "uploads" folder.
    user_directory = (
        UPLOAD_PATH / str(current_user.id)
    )

    user_directory.mkdir(
        parents=True,
        exist_ok=True
    )

    stored_filename = f"{uuid4()}{extension}"
    file_path = (user_directory / stored_filename)

    # Write the document in chunks of 1 MB to avoid storing entire document on memory.
    size = 0

    try:
        with (file_path.open("wb") as destination):
            while (chunk := file.file.read(1024 * 1024)):
                size += len(chunk)

                if (size > MAX_FILE_SIZE):
                    raise HTTPException(
                        status_code=413,
                        detail="File is too large."
                    )
                

                destination.write(chunk)

    except Exception:
        if (file_path.exists()):
            file_path.unlink()


        raise

    if (size < MIN_FILE_SIZE):
        file_path.unlink()

        raise HTTPException(
            status_code=422,
            detail="File is too small."
        )

    # Reject files without readable text (e.g. scanned PDFs) before they are queued.
    # Only the text is kept, so the file is deleted either way.
    try:
        text, images = extract_text(file_path)

    except UnreadableDocumentError as error:
        raise HTTPException(
            status_code=422,
            detail=str(error)
        )

    finally:
        file_path.unlink()

    document = Document(
        user_id=current_user.id,
        original_filename=file.filename,
        text=text,
        include_lesson=include_lesson,
        include_flashcards=include_flashcards,
        include_questions=include_questions,
        images=[
            DocumentImage(number=number, data=data)
            for number, data in enumerate(images, start=1)
        ]
    )

    current_user.last_upload = datetime.now(timezone.utc)
    current_user.uploads = user_uploads_today + 1

    try:
        db.add(document)
        db.commit()
        db.refresh(document)

    except Exception:
        db.rollback()

        raise

    # Let AI Document processing be done in the background by a worker as it's expensive.
    document_queue.enqueue(
        process_document,
        document.id,
        job_timeout=300,
        retry=Retry(
            max=3,
            interval=[10, 30, 60]
        )
    )

@router.get("")
def get_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Polled every second while a document is processing, so mastery is averaged in the database instead of loading every topic and mastery row.
    query = (
        select(
            Document.id,
            Document.title,
            Document.status,
            func.avg(TopicMastery.mastery).label("mastery")
        )
        .select_from(Document)
        .outerjoin(Topic)
        .outerjoin(
            TopicMastery,
            and_(
                TopicMastery.topic_id == Topic.id,
                TopicMastery.user_id == current_user.id
            )
        )
        .where(Document.user_id == current_user.id)
        .group_by(Document.id)
        .order_by(
            Document.position.asc().nulls_first(),
            Document.uploaded_at.desc()
        )
    )

    documents_data = []

    for document in db.execute(query):
        data = {
            "id": document.id,
            "title": document.title,
            "status": document.status,

            # A document without topics has no mastery to average.
            "mastery": round(document.mastery or 0.0, 1)
        }

        documents_data.append(data)


    return documents_data 

@router.put("/order")
def order_documents(
    order: DocumentOrder,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(Document)
        .where(
            Document.user_id == current_user.id,
            Document.id.in_(order.document_ids)
        )
    )

    positions = {document_id: index for index, document_id in enumerate(order.document_ids)}

    for document in db.scalars(query):
        document.position = positions[document.id]


    db.commit()

@router.get("/{document_id}")
def get_document(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(Document)
        .options(
            selectinload(Document.topics)
            .selectinload(Topic.mastery_records),
            selectinload(Document.units)
        )
        .where(
            Document.user_id == current_user.id,
            Document.id == document_id
        )
    )

    document = db.scalar(query)

    if (document is None):
        raise HTTPException(
            status_code=404,
            detail="Document not found."
        )

    topics, document_mastery = get_topics_and_document_mastery(current_user, document)

    # Best submitted score for each checkpoint, under None for the final exam.
    best_scores = dict(db.execute(
        select(MockTest.unit_id, func.max(MockTest.score))
        .where(
            MockTest.user_id == current_user.id,
            MockTest.document_id == document.id
        )
        .group_by(MockTest.unit_id)
    ).all())

    checkpoints = []

    for unit in checkpoint_units(document):
        unit_topic_list = unit_topics(document, unit)

        checkpoints.append({
            "unit_id": unit.id,
            "name": unit.name,
            "after_topic_id": unit_topic_list[-1].id,
            "open": is_open(unit_topic_list, current_user.id),
            "best_score": best_scores.get(unit.id)
        })


    final_exam = None

    if (has_final_exam(document)):
        final_exam = {
            "open": is_open(document.topics, current_user.id),
            "best_score": best_scores.get(None)
        }


    return {
        "title": document.title,
        "topics": topics,
        "mastery": document_mastery,
        "checkpoints": checkpoints,
        "final_exam": final_exam
    }

@router.get("/{document_id}/images/{number}")
def get_image(
    document_id: int,
    number: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(DocumentImage.data)
        .join(Document)
        .where(
            DocumentImage.document_id == document_id,
            DocumentImage.number == number,
            Document.user_id == current_user.id
        )
    )

    data = db.scalar(query)

    if (data is None):
        raise HTTPException(
            status_code=404,
            detail="Image not found."
        )

    # An image never changes, so the browser can keep it.
    return Response(
        content=data,
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=31536000, immutable"}
    )

@router.get("/{document_id}/topics/{topic_id}/lesson")
def get_lesson(
    document_id: int,
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id,
            Topic.document_id == document_id,
            Topic.content_status == "ready",
            Document.user_id == current_user.id
        )
    )

    topic = db.scalar(query)

    if (topic is None):
        raise HTTPException(
            status_code=404,
            detail="Topic not found."
        )

    topic_mastery = db.scalar(
        select(TopicMastery)
        .where(
            TopicMastery.topic_id == topic.id,
            TopicMastery.user_id == current_user.id
        )
    )

    has_lesson = bool(topic.lesson or topic.lesson_sections)

    return {
        "name": topic.name,
        "lesson": topic.lesson,
        "lesson_sections": topic.lesson_sections,
        "has_lesson": has_lesson,
        "has_flashcards": bool(topic.flashcards),
        "has_questions": bool(topic.questions),

        # A topic without a lesson starts at its flashcards or quiz.
        "read": (
            not has_lesson
            or (topic_mastery is not None and topic_mastery.lesson_read)
        ),
        "sections_completed": (
            topic_mastery.lesson_sections_completed
            if topic_mastery is not None
            else 0
        )
    }

@router.post("/{document_id}/topics/{topic_id}/lesson/answer")
def answer_lesson(
    document_id: int,
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(TopicMastery)
        .join(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id,
            Topic.document_id == document_id,
            Document.user_id == current_user.id,
            TopicMastery.user_id == current_user.id
        )
    )

    topic_mastery = db.scalar(query)

    if (topic_mastery is None):
        raise HTTPException(
            status_code=404,
            detail="Topic not found."
        )

    topic = db.scalar(
        select(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id, 
            Topic.document_id == document_id, 
            Document.user_id == current_user.id
        )
    )

    if (topic is None):
        raise HTTPException(
            status_code=404,
            detail="Topic not found."
        )
    
    if not topic.lesson_sections:
        raise HTTPException(
            status_code=409,
            detail="Interactive lesson unavailable."
        )

    sections = topic.lesson_sections
    section_length = len(sections)
    
    if topic_mastery.lesson_sections_completed >= section_length:
        raise HTTPException(
            status_code=409,
            detail="Lesson is finished."
        )

    topic_mastery.lesson_sections_completed += 1 

    if topic_mastery.lesson_sections_completed == section_length:
        finish_lesson(db, current_user, topic_mastery)

    # A lesson-only topic's mastery is how far through the lesson the user is.
    update_mastery(db, topic_mastery)
    db.commit()

@router.post("/{document_id}/topics/{topic_id}/lesson/read")
def read_lesson(
    document_id: int,
    topic_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(TopicMastery)
        .join(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id,
            Topic.document_id == document_id,
            Document.user_id == current_user.id,
            TopicMastery.user_id == current_user.id
        )
    )

    topic_mastery = db.scalar(query)

    if (topic_mastery is None):
        raise HTTPException(
            status_code=404,
            detail="Topic not found."
        )
    

    finish_lesson(db, current_user, topic_mastery)
    update_mastery(db, topic_mastery)
    db.commit()

@router.delete("/{document_id}")
def deleteDocument(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = (
        select(Document)
        .where(
            Document.id == document_id,
            Document.user_id == current_user.id
        )
    )

    document = db.scalar(query)

    if (document is None):
        raise HTTPException(
            status_code=404,
            detail="Document not found."
        )


    db.delete(document)
    db.commit()

@router.post("/{document_id}/topics/{topic_id}/help")
def help(
    document_id: int,
    topic_id: int,
    request: HelpPrompt,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    user_prompts_today = prompts_today(user)

    if (user_prompts_today >= MAX_DAILY_PROMPTS_FREE):
        raise HTTPException(
            status_code=429,
            detail="You have reached your daily question prompt limit."
        )
    
    query = (
        select(Topic)
        .join(Document)
        .where(
            Topic.id == topic_id,
            Topic.document_id == Document.id,
            Document.user_id == user.id
        )
    )

    topic = db.scalar(query)

    if (topic is None):
        raise HTTPException(
            status_code=403,
            detail="Topic not found."
        )

    context = "Error has occured."

    # The answer is about whatever the learner has on screen.
    if (request.flashcard):
        context = (
            "The flashcard the learner is studying:\n"
            f"Front: {request.flashcard.front}\n"
            f"Back: {request.flashcard.back}"
        )

    elif (request.question):
        options = "\n".join(f"- {option}" for option in request.question.options)

        context = (
            "The multiple-choice question the learner is answering:\n"
            f"{request.question.question}\n\n"
            f"Options:\n{options}"
        )

        if (request.question.answer):
            context += f"\n\nThe learner has answered it. The correct answer is: {request.question.answer}"

    else:
        if topic.lesson:
            # We have to support old lesson system
            context = "The lesson the learner is reading:\n" + topic.lesson

        elif topic.lesson_sections:
            sections = topic.lesson_sections
            index = request.lesson_section_index

            # Without a section the learner is between steps, so the whole lesson is used.
            if index is None:
                context = "The lesson the learner has read:\n" + "\n\n".join(
                    section["content"] for section in sections
                )

            elif index >= len(sections):
                raise HTTPException(
                    status_code=422,
                    detail="Invalid lesson section."
                )

            else:
                question = sections[index]["question"]
                context = (
                    "The lesson section the learner is reading:\n"
                    + sections[index]["content"]
                    + "\n\nAnd the current knowledge check is:\n"+ question["question"]
                )

    try:
        response = generate_help_response(request.user_prompt, context)

    except APITimeoutError:
        raise HTTPException(
            status_code=504,
            detail="The answer took too long. Please try again."
        )

    # Only answered prompts should count towards the daily limit otherwise it feels unfair.
    user.last_prompt = datetime.now(timezone.utc)
    user.prompts = user_prompts_today + 1
    db.commit()

    return response

@router.post("/{document_id}/topics/{topic_id}/regenerate")
def regenerate(
    document_id: int,
    topic_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    document = db.scalar(
        select(Document)
        .where(
            Document.id == document_id,
            Document.user_id == user.id
        )
    )

    if (document is None):
        raise HTTPException(
            status_code=403,
            detail="Document not found."
        )

    # Lock the topic so a double click can't clear and queue it twice.
    topic = db.scalar(
        select(Topic)
        .where(
            Topic.id == topic_id,
            Topic.document_id == document_id
        )
        .with_for_update()
    )

    if (topic is None):
        raise HTTPException(
            status_code=403,
            detail="Topic not found."
        )

    # Clearing the content while the worker is writing it would mix old and new content.
    if (topic.content_status in ["pending", "processing"]):
        raise HTTPException(
            status_code=409,
            detail="Topic is already generating."
        )

    # Deleting the flashcards also deletes their review progress, so the topic's mastery starts over.
    topic.lesson = None
    topic.flashcards.clear()
    topic.questions.clear()
    topic.question_sessions.clear()
    topic.content_status = "empty"

    for record in topic.mastery_records:
        record.mastery = 0
        record.quiz_mastery = 0
        record.lesson_read = False
        record.completed_flashcards = False 
        record.round = 0 


    db.flush()
    generate_topic_content(document_id, topic_id, user, db)
