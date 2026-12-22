from pathlib import Path
import re
import io
import json
import base64
import hashlib
from .generation_schemas import *

from PIL import Image
from pypdf import PdfReader
from docx import Document as DocxDocument
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from openai import OpenAI

##

UPLOAD_PATH = Path(__file__).resolve().parent.parent / "uploads"
client = OpenAI()

# Characters (not tokens) kept per document; the model never sees more, so storing more is waste.
MAX_TEXT_LENGTH = 1_000_000

# Characters per numbered section (about a page), so each topic only stores and sends the sections it needs.
SECTION_LENGTH = 3000

# Topics kept per course, as the outline schema can't limit topics across units.
MAX_TOPICS = 100

# Images kept per document, and shown to the model per topic.
MAX_IMAGES = 100
MAX_TOPIC_IMAGES = 10

MIN_IMAGE_SIDE = 100
MIN_IMAGE_AREA = 200 * 200
MAX_IMAGE_SIDE = 1024

# Left in the text where a PDF image was, and written as ![caption](image:N) in a lesson.
IMAGE_MARKER = re.compile(r"\[image (\d+)\]")
IMAGE_REFERENCE = re.compile(r"!\[([^\]]*)\]\(image:(\d+)\)")

PROMPTS_PATH = Path(__file__).resolve().parent.parent / "prompts"

content_generation = (PROMPTS_PATH / "content_generation.txt").read_text(encoding="utf-8")
content_generation_PROMPT = (PROMPTS_PATH / "content_generation_PROMPT.txt").read_text(encoding="utf-8")

OUTLINE_TASK = (PROMPTS_PATH / "outline_task.txt").read_text(encoding="utf-8")
TOPIC_TASK = (PROMPTS_PATH / "topic_task.txt").read_text(encoding="utf-8")

OUTLINE_TASK_PROMPT = (PROMPTS_PATH / "outline_task_PROMPT.txt").read_text(encoding="utf-8")
TOPIC_TASK_PROMPT = (PROMPTS_PATH / "topic_task_PROMPT.txt").read_text(encoding="utf-8")

HELP_RESPONSE = (PROMPTS_PATH / "help_response.txt").read_text(encoding="utf-8")

# Matches [[native script|romanization]]. A three-part [[kanji|kana|romanization]] keeps only the kana.
ANNOTATION = re.compile(r"\[\[(?:[^|\]]+\|)?([^|\]]+)\|([^|\]]+)\]\]")

# Matches text inside straight or curly double quotation marks.
QUOTED = re.compile(r'["“]([^"”]+)["”]')

# Matches a quoted span, or a run of annotations with only spaces between them.
# A run touching a letter, hyphen, apostrophe or bold marker never matches, such as [[て|te]]-form.
QUOTED_OR_RUN = re.compile(
    QUOTED.pattern + rf"|(?<![\w'’*-])(?P<run>{ANNOTATION.pattern}(?:\s*{ANNOTATION.pattern})*)(?![\w'’*-])"
)

# Matches a letter of a non-Latin script, such as kana, hangul or Cyrillic.
NATIVE = r"[^\W\d_\u0000-\u02ff\u1e00-\u1eff]"

# Matches a word left in native script beside an annotation, with only spaces or a blank between them.
MIXED = re.compile(rf"\]\](?:[^\S\n]|_)*{NATIVE}|{NATIVE}(?:[^\S\n]|_)*\[\[")

# Matches a control character other than a new line or a tab that indents a line.
# The model sometimes writes a LaTeX backslash as a JSON escape, which leaves one in the text.
CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]|(?<=[^\n\t])\t")

##

class UnreadableDocumentError(Exception):
    pass

##

def clean_text(text: str):
    # Postgres text columns can't store NUL characters, which some PDFs produce.
    text = text.replace("\x00", "")

    # Replace repeated spaces/tabs with one space
    text = re.sub(r"[ \t]+", " ", text)

    # Replace 3+ newlines with 2
    text = re.sub(r"\n{3,}", "\n\n", text)

    return text.strip()


def shrink_image(image: Image.Image) -> bytes | None:
    width, height = image.size

    # Icons, bullets and logos are too small to teach anything.
    if (min(width, height) < MIN_IMAGE_SIDE or width * height < MIN_IMAGE_AREA):
        return None


    if (image.mode not in ("RGB", "RGBA")):
        image = image.convert("RGBA" if "A" in image.getbands() else "RGB")


    image.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))
    output = io.BytesIO()
    image.save(output, "WEBP", quality=85)

    return output.getvalue()


# Adds the image unless it is too small, broken or a repeat, and returns its marker or "".
def keep_image(image: Image.Image, images: list[bytes], seen: set) -> str:
    if (len(images) >= MAX_IMAGES):
        return ""


    # A broken image is skipped rather than failing the whole upload.
    try:
        data = shrink_image(image)

    except Exception:
        return ""


    digest = hashlib.sha256(data).digest() if data else None

    if (data is None or digest in seen):
        return ""


    seen.add(digest)
    images.append(data)

    return f"\n[image {len(images)}]"


# Each kept image leaves an [image N] marker after its page's text, so it stays with that page's section.
def extract_pdf(file_path: Path) -> tuple[str, list[bytes]]:
    reader = PdfReader(file_path)

    pages = []
    images = []
    seen = set()

    for page in reader.pages:
        text = page.extract_text() or ""

        try:
            page_images = list(page.images)

        except Exception:
            page_images = []


        for page_image in page_images:
            try:
                text += keep_image(page_image.image, images, seen)

            except Exception:
                continue


        if (text):
            pages.append(text)


    return "\n".join(pages), images


def extract_docx(file_path: Path) -> str:
    document = DocxDocument(file_path)

    paragraphs = []

    for paragraph in document.paragraphs:
        text = paragraph.text.strip()

        if (text):
            paragraphs.append(text)


    return "\n".join(paragraphs)


# Slides keep their text, tables, speaker notes and pictures, like a PDF page.
def extract_pptx(file_path: Path) -> tuple[str, list[bytes]]:
    presentation = Presentation(file_path)

    slides = []
    images = []
    seen = set()

    def read_shapes(shapes, lines):
        for shape in shapes:
            if (shape.shape_type == MSO_SHAPE_TYPE.GROUP):
                read_shapes(shape.shapes, lines)

            elif (shape.shape_type == MSO_SHAPE_TYPE.PICTURE):
                try:
                    marker = keep_image(Image.open(io.BytesIO(shape.image.blob)), images, seen)

                except Exception:
                    marker = ""

                if (marker):
                    lines.append(marker.strip())

            elif (shape.has_text_frame):
                lines.append(shape.text_frame.text)

            elif (shape.has_table):
                for row in shape.table.rows:
                    lines.append(" | ".join(cell.text for cell in row.cells))


    for slide in presentation.slides:
        lines = []
        read_shapes(slide.shapes, lines)

        if (slide.has_notes_slide):
            lines.append(slide.notes_slide.notes_text_frame.text)


        text = "\n".join(line.strip() for line in lines if line.strip())

        if (text):
            slides.append(text)


    return "\n\n".join(slides), images


def extract_txt(file_path: Path) -> str:
    return file_path.read_text(
        encoding="utf-8",
        errors="replace"
    )


# Returns the text and, for a PDF or PowerPoint, its images numbered from 1 in the order of their [image N] markers.
def extract_text(file_path: Path) -> tuple[str, list[bytes]]:
    extension = file_path.suffix.lower()
    extractors = {
        ".pdf": extract_pdf,
        ".docx": extract_docx,
        ".pptx": extract_pptx,
        ".txt": extract_txt
    }

    if (extension not in extractors):
        raise UnreadableDocumentError(
            f"Unsupported file type: {extension}"
        )


    try:
        if (extension in (".pdf", ".pptx")):
            text, images = extractors[extension](file_path)

        else:
            text, images = extractors[extension](file_path), []

    except Exception as error:
        raise UnreadableDocumentError(
            "The file could not be read. It may be corrupted."
        ) from error


    # Scanned PDFs are only images, so they have no extractable text.
    if (not IMAGE_MARKER.sub("", text).strip()):
        raise UnreadableDocumentError(
            "No readable text found in this file. Scanned PDFs and image-only slides are not supported."
        )


    # Clean the text to save on context window and speed up processing time.
    text = clean_text(text)[:MAX_TEXT_LENGTH]

    # Images whose markers were cut off with the text are never used.
    kept = max((number for number in image_numbers(text) if number <= len(images)), default=0)

    return text, images[:kept]

def image_numbers(text: str) -> list[int]:
    return [int(number) for number in IMAGE_MARKER.findall(text)]

def topic_text_fields(content: dict) -> list[str]:
    texts = []

    for section in content.get("lesson_sections", []):
        texts.extend([
            section["title"],
            section["content"],
            section["question"]["question"],
            section["question"]["explanation"],
            *section["question"]["options"]
        ])

    for flashcard in content.get("flashcards", []):
        texts.extend([
            flashcard["front"],
            flashcard["back"]
        ])

    for question in content.get("question_bank", []):
        texts.extend([
            question["question"],
            question["solution"],
            question["answer"],
            *question["options"]
        ])

    return texts

def split_into_sections(text: str) -> list[str]:
    sections = []
    current = ""

    # Split between lines so no line is cut in half.
    for line in text.splitlines(keepends=True):
        if (current and len(current) + len(line) > SECTION_LENGTH):
            sections.append(current)
            current = ""


        current += line


    if (current):
        sections.append(current)


    return sections

# Each image follows its [image N] label, so the model can match it to the marker in the material.
def generate(instructions, material: str, task: str, schema_name: str, schema: dict, images: dict[int, bytes] | None = None) -> dict:
    content = material

    if (images):
        content = [{"type": "input_text", "text": material}]

        for number, data in images.items():
            content += [
                {
                    "type": "input_text",
                    "text": f"[image {number}]"
                },
                {
                    "type": "input_image",
                    "image_url": "data:image/webp;base64," + base64.b64encode(data).decode(),
                    "detail": "low"
                }
            ]


    response = client.responses.create(
        model="gpt-5.6-luna",

        instructions=instructions,

        input=[
            {
                "role": "user",
                "content": content
            },
            {
                "role": "developer",
                "content": task
            }
        ],

        text={
            "format": {
                "type": "json_schema",
                "name": schema_name,
                "strict": True,
                "schema": schema
            }
        }
    )


    return json.loads(response.output_text)

# Keeps the first MAX_TOPICS topics, dropping units left empty, and gives each topic its material.
def capped_units(units: list[dict], topic_material) -> list[dict]:
    capped = []
    count = 0

    for unit in units:
        topics = []

        for topic in unit["topics"][:MAX_TOPICS - count]:
            topics.append({
                "name": topic["name"],
                "material": topic_material(topic)
            })


        count += len(topics)

        if (topics):
            capped.append({
                "name": unit["name"],
                "topics": topics
            })


    return capped

def generate_outline_from_prompt(prompt: str) -> dict:
    outline = generate(content_generation_PROMPT, prompt, OUTLINE_TASK_PROMPT, "course_outline", OUTLINE_SCHEMA_PROMPT)

    return {
        "title": outline["title"],
        "units": capped_units(outline["units"], lambda topic: prompt)
    }

def generate_outline(text: str) -> dict:
    if (not text.strip()):
        raise ValueError("No text found.")


    # Also capped here for documents stored before the cap at upload existed.
    text = text[:MAX_TEXT_LENGTH]
    sections = split_into_sections(text)

    numbered_material = "\n\n".join(
        f'<section id="{i}">\n{section.strip()}\n</section>'
        for i, section in enumerate(sections, start=1)
    )

    outline = generate(content_generation, numbered_material, OUTLINE_TASK, "course_outline", OUTLINE_SCHEMA)

    def topic_material(topic):
        # Ignore section ids that don't exist, and fall back to the whole text if none are left.
        ids = []

        for section_id in topic["sections"]:
            if (1 <= section_id <= len(sections)):
                ids.append(section_id)


        ids = sorted(set(ids))

        if (ids):
            selected_sections = []

            for i in ids:
                selected_sections.append(sections[i - 1])


            material = "\n".join(selected_sections)

        else:
            material = text


        return material


    return {
        "title": outline["title"],
        "units": capped_units(outline["units"], topic_material)
    }

def without_spaces(text: str) -> str:
    return "".join(text.split()).casefold()

# A question that quotes one form of its answer, such as How is "neko" written?, gives the answer
# away when the options show both forms. Its options then keep only the form being asked for.
# The quote may be annotated too, such as Which kana is read as "[[さ|sa]]"?, so it keeps only the form it gives.
def hide_quoted_form(question: dict):
    answer = question["answer"]

    # A plain answer shows only one form already.
    if (not ANNOTATION.search(answer)):
        return

    # The quote gives the reading and the options keep the native script, or the other way round.
    for given, kept in [(r"\2", r"\1"), (r"\1", r"\2")]:
        form = without_spaces(ANNOTATION.sub(given, answer))

        def gives_answer(text):
            return without_spaces(ANNOTATION.sub(given, text)) == form

        if (any(gives_answer(text) for text in QUOTED.findall(question["question"]))):
            question["question"] = QUOTED.sub(
                lambda match: ANNOTATION.sub(given, match[0]) if gives_answer(match[1]) else match[0],
                question["question"]
            )

            question["options"] = [
                ANNOTATION.sub(kept, option)
                for option in question["options"]
            ]

            question["answer"] = ANNOTATION.sub(kept, answer)

            return


# A flashcard or question that quotes a word with its reading, such as What sound does "[[さ|sa]]" represent?,
# gives the answer away when the answer says that reading. The quoted word then keeps only its native script.
def hide_quoted_reading(text: str, answer: str) -> str:
    # Annotated words in the answer are examples, so only its other words can say the reading.
    words = re.findall(r"\w+", ANNOTATION.sub("", answer).casefold())

    def hide(match):
        reading = re.findall(r"\w+", ANNOTATION.sub(r"\2", match[1]).casefold())

        if (ANNOTATION.search(match[1]) and all(word in words for word in reading)):
            return ANNOTATION.sub(r"\1", match[0])


        return match[0]


    return QUOTED.sub(hide, text)

# The learner never sees the brackets, so target-language text inside a sentence looks like the
# English around it. Each run of annotations gets quotation marks, unless it already has them.
def quote_annotations(text: str) -> str:
    # Use the same quotation marks as the rest of the text.
    opening, closing = ('"', '"') if ('"' in text) else ("“", "”")

    def quote(match):
        run = match["run"]

        if (run is None):
            return match[0]

        return opening + run + closing

    lines = []

    for line in text.split("\n"):
        rest = ANNOTATION.sub("", line)

        # A table row, and a line of only target-language text, stay as they are.
        if ("|" not in rest and any(character.isalpha() for character in rest)):
            line = QUOTED_OR_RUN.sub(quote, line)

        lines.append(line)

    return "\n".join(lines)

def reject_control_characters(content: dict):
    for text in topic_text_fields(content):
        if CONTROL.search(text):
            raise ValueError(
                "Generated content contains a control character."
            )

def reject_mixed_scripts(content: dict):
    for text in topic_text_fields(content):
        if MIXED.search(text):
            raise ValueError(
                "Generated content mixes annotated and bare native script."
            )

# Only the parts the user chose are in the schema, so the model never writes the others.
def topic_schema(include_lesson: bool, include_flashcards: bool, include_questions: bool) -> dict:
    included = {
        "lesson_sections": include_lesson,
        "flashcards": include_flashcards,
        "question_bank": include_questions
    }

    keys = [key for key, chosen in included.items() if chosen]
    properties = {key: dict(TOPIC_SCHEMA["properties"][key]) for key in keys}

    # Without questions the flashcards are the only way mastery is measured, so there must be some.
    if (include_flashcards and not include_questions):
        properties["flashcards"]["minItems"] = 4


    return {
        **TOPIC_SCHEMA,
        "properties": properties,
        "required": keys
    }

# A lesson may only show images it was given, and never the bare markers from the material.
def keep_given_images(text: str, images: dict[int, bytes]) -> str:
    text = IMAGE_REFERENCE.sub(lambda match: match[0] if int(match[2]) in images else "", text)

    return IMAGE_MARKER.sub("", text)

def generate_topic(material: str, topic: str, outline: str, source: str, include_lesson: bool = True, include_flashcards: bool = True, include_questions: bool = True, images: dict[int, bytes] | None = None) -> dict:
    images = images or {}

    chosen_prompt = TOPIC_TASK 
    chosen_instruct = content_generation

    if (source == "prompt"):
        chosen_prompt = TOPIC_TASK_PROMPT
        chosen_instruct = content_generation_PROMPT

    task = chosen_prompt.format(
        topic=topic,
        outline=outline
    )

    names = {
        "lesson_sections": include_lesson,
        "flashcards": include_flashcards,
        "question_bank": include_questions
    }

    left_out = [name for name, chosen in names.items() if not chosen]

    if (left_out):
        task += (
            "\n\nThe learner chose to leave out: " + ", ".join(left_out) + ". "
            "Ignore every instruction above about generating them, and return only the fields in the schema."
        )


    schema = topic_schema(include_lesson, include_flashcards, include_questions)
    content = generate(chosen_instruct, material, task, "topic_content", schema, images)

    for name in left_out:
        content[name] = []


    reject_control_characters(content)
    reject_mixed_scripts(content)

    for section in content["lesson_sections"]:
        section["content"] = quote_annotations(keep_given_images(section["content"], images))
        section_question = section["question"]
        
        correct_answer = section_question["options"][
            section_question["answer_index"]
        ]

        temporary_question = {
            "question": quote_annotations(
                section_question["question"]
            ),
            "options": list(section_question["options"]),
            "answer": correct_answer
        }

        hide_quoted_form(temporary_question)

        temporary_question["question"] = hide_quoted_reading(
            temporary_question["question"],
            temporary_question["answer"]
        )

        section_question["question"] = temporary_question[
            "question"
        ]

        section_question["options"] = temporary_question[
            "options"
        ]

    for flashcard in content["flashcards"]:
        flashcard["front"] = hide_quoted_reading(quote_annotations(flashcard["front"]), flashcard["back"])
        flashcard["back"] = quote_annotations(flashcard["back"])

    for question in content["question_bank"]:
        # Options stand alone, so only the question itself is changed.
        # Quoting first lets hide_quoted_form find an unquoted annotation, such as read as [[わたし|watashi]]?.
        question["question"] = quote_annotations(question["question"])
        hide_quoted_form(question)

        question["question"] = hide_quoted_reading(question["question"], question["answer"])

    return content


# Answered inside the request, so the call is capped instead of hanging the API process.
def generate_help_response(prompt: str, context: str) -> dict:
    response = client.with_options(timeout=20).responses.create(
        model="gpt-5.6-luna",

        instructions=HELP_RESPONSE,

        # What the learner is looking at comes first, so the question is read against it.
        input=[
            {
                "role": "developer",
                "content": "Answer the user's questions with intuitive explanations.\n\n" + context
            },
            {
                "role": "user",
                "content": prompt
            }
        ],

        text={
            "format": {
                "type": "json_schema",
                "name": "help_response",
                "strict": True,
                "schema": HELP_SCHEMA
            }
        }
    )


    return json.loads(response.output_text) 

