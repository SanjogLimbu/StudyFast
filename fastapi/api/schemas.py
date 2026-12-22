from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field

##

class RegisterRequest(BaseModel):
    email: EmailStr


class VerifyEmailRequest(BaseModel):
    code: str
    password: str = Field(
        min_length=5,
        max_length=128,

        # No whitespace anywhere in the password.
        pattern=r"^\S+$"
    )


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ReviewRequest(BaseModel):
    response: Literal["again", "good"]


class ReminderSettings(BaseModel):
    enabled: bool

    # The browser's IANA timezone, needed only when turning reminders on.
    timezone: str = Field(default="UTC", max_length=64)


class UserAnswer(BaseModel):
    user_answer: str


class PromptRequest(BaseModel):
    user_prompt: str = Field(
        min_length=5,
        max_length=100000
    )

    include_lesson: bool = True
    include_flashcards: bool = True
    include_questions: bool = True


class DocumentOrder(BaseModel):
    document_ids: list[int] = Field(max_length=1000)


class HelpFlashcard(BaseModel):
    front: str = Field(max_length=2000)
    back: str = Field(max_length=2000)


class HelpQuestion(BaseModel):
    question: str = Field(max_length=2000)
    options: list[Annotated[str, Field(max_length=1000)]] = Field(max_length=4)

    # Only sent once the learner has answered, because the page doesn't know it before then.
    answer: str | None = Field(default=None, max_length=1000)


class HelpPrompt(BaseModel):
    user_prompt: str = Field(
        min_length = 5,
        max_length = 10000
    )

    # What the learner is looking at.
    flashcard: HelpFlashcard | None = None
    question: HelpQuestion | None = None
    lesson_section_index: int | None = Field(
        default=None,
        ge=0
    )


class StartMockTest(BaseModel):
    document_id: int

    # None starts the final exam.
    unit_id: int | None = None


class MockTestAnswer(BaseModel):
    question_id: int
    answer: str = Field(max_length=1000)
