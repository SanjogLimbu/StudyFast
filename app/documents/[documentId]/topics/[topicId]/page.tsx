"use client"

import { useParams, useRouter } from "next/navigation"
import React, { useEffect, useState } from "react"

import Link from "next/link"
import NoticePrompt from "@/components/noticePrompt"
import ConfirmationPrompt from "@/components/confirmationPrompt"
import HelpResponse from "@/components/helpResponse"
import Lesson from "@/components/lesson"
import FlashcardTask, { type Flashcard } from "@/components/flashcardTask"
import QuestionTask, { type QuestionData, type QuestionResponse } from "@/components/questionTask"

import { LessonData } from "@/lib/sharedTypes"

//

type Data = {
    completion: number, 
    seconds_left: number
}

type CardData = Flashcard & {
    completion: number
}

const STEPS = ["Lesson", "Flashcards", "Quiz"]

//

function roundToPercentage(x: number) {
    return Math.round(x * 1000) / 10
}

function StepBar({
    steps,
    step,
    progress,
    documentId,
    oldLesson,
    onOpenLesson,
    onNext,
    setConfirm
}: {
    steps: string[]
    step: number
    progress: number
    documentId: string
    oldLesson?: string | null
    onOpenLesson?: () => void
    onNext?: () => void
    setConfirm: () => void 
}) {
    return (
        <header className="shrink-0">
            <div className="max-w-2xl mx-auto px-6 h-16 flex items-center gap-4 sm:gap-5">
                <Link
                    href={`/documents/${documentId}/topics`}
                    aria-label="Back to topics"
                    className="btn btn-ghost h-9 w-9 px-0 shrink-0"
                >
                    ✕
                </Link>

                <ol className={`flex-1 grid ${steps.length == 1 ? "grid-cols-1" : steps.length == 2 ? "grid-cols-2" : "grid-cols-3"} gap-2`}>
                    {steps.map((name, i) => (
                        <li key={name} aria-current={i == step ? "step" : undefined} className="flex flex-col gap-1.5 min-w-0">
                            <span className={`text-xs font-semibold truncate ${i == step ? "text-foreground" : "text-accent"}`}>
                                {name}
                            </span>

                            <span className="h-1 rounded-full bg-border overflow-hidden">
                                <span
                                    className="block h-full bg-primary transition-all duration-500"
                                    style={{
                                        width: `${i < step ? 100 : i == step ? progress : 0}%`
                                    }}
                                />
                            </span>
                        </li>
                    ))}
                </ol>

                {onOpenLesson && (
                    <button className="btn btn-ghost h-9 px-3 text-sm shrink-0" onClick={onOpenLesson}>
                        Lesson
                    </button>
                )}

                {onNext && (
                    <button className="btn btn-primary h-9 px-4 text-sm shrink-0" onClick={onNext}>
                        {oldLesson ? "Next" : "Skip"}
                    </button>
                )}

                <button 
                    className="btn btn-ghost h-9 px-3 text-sm shrink-0" 
                    onClick={() => {
                        setConfirm()
                    }}
                >
                    Regenerate
                </button>
            </div>
        </header>
    )
}

// Opens over the task, so the user can look something up without losing their place.
function LessonPanel({
    lesson,
    onClose
}: {
    lesson: string
    onClose: () => void
}) {
    return (
        <>
            <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} />

            <aside className="fixed inset-y-0 right-0 z-40 w-full sm:max-w-lg bg-surface border-l border-border shadow-xl flex flex-col">
                <div className="shrink-0 h-16 px-6 flex items-center justify-between border-b border-border">
                    <span className="font-bold">
                        Lesson
                    </span>

                    <button aria-label="Close lesson" className="btn btn-ghost h-9 w-9 px-0" onClick={onClose}>
                        ✕
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-8 text-[15px] sm:text-base">
                    <Lesson lesson={lesson} />
                </div>
            </aside>
        </>
    )
}

function RestingPeriod({
    timeLeft,
    documentId
}: {
    timeLeft: string
    documentId: string
}) {
    return (
        <div className="w-full flex flex-col gap-2 items-center text-center">
            <span className="text-2xl font-bold">
                Break Time
            </span>

            <span className="text-accent">
                Your next cards will be ready in
            </span>

            <span className="text-5xl font-semibold tabular-nums my-4">
                {timeLeft}
            </span>

            <Link href={`/documents/${documentId}/topics`} className="btn btn-ghost mt-3">
                Back to topics
            </Link>
        </div>
    )
}


function TopicComplete({ documentId }: { documentId: string }) {
    return (
        <div className="w-full flex flex-col gap-3 items-center text-center">
            <span className="w-14 h-14 rounded-full bg-success/15 text-success text-2xl font-bold flex items-center justify-center">
                ✓
            </span>

            <span className="text-2xl font-bold">
                Topic Complete
            </span>

            <span className="text-accent">
                Nice work! Head back to continue with the next topic.
            </span>

            <Link href={`/documents/${documentId}/topics`} className="btn btn-primary mt-3">
                Back to topics
            </Link>
        </div>
    )
}


function QuestionPromptBar(
{ 
    onAsk 
}: { 
    onAsk: (prompt: string) => Promise<boolean> 
}) {
    const [prompt, setPrompt] = useState("")
    const [sending, setSending] = useState(false)

    async function submit() {
        setSending(true)

        const success = await onAsk(prompt)

        setSending(false)

        // We should only clear prompt if request was actually succesful otherwise it would be annoying having to re-type the prompt.
        if (success) {
            setPrompt("")
        }
    }

    return (
        <div className="w-full h-15 flex items-center justify-center border-t border-border">
            <form 
                className="flex gap-2"
                onSubmit={(event) => {
                    event.preventDefault()
                    submit()
                }}
            >
                <input
                    id="prompt"
                    required
                    autoFocus
                    placeholder="Can you explain this more?"
                    className="input w-70 text-sm" 
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                />

                <button 
                    className="btn btn-primary w-6 disabled:cursor-wait"
                    type="submit"
                    disabled={sending}
                >
                    {sending ? (
                        <span className="w-4 h-4 shrink-0 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                        "→"
                    )}
                </button>
            </form>
        </div>
    )
}

//

export default function Topic() {
    const router = useRouter()
    const params = useParams()
    const documentId = params.documentId as string 
    const topicId = params.topicId as string 

    // States - flashcards, questions, complete
    const [state, setState] = useState("flashcards")

    // Card states - hidden, shown
    const [cardState, setCardState] = useState("hidden")

    // Request states - ready, waiting
    const [requestState, setRequestState] = useState("ready")

    const [confirm, setConfirm] = useState("")
    const [confirmSkip, setConfirmSkip] = useState("")
    const [error, setError] = useState("")
    const [promptResponse, setPromptResponse] = useState<{ question: string, answer: string }>()
    const [waiting, setWaiting] = useState(false)

    const [currentCard, setCurrentCard] = useState<CardData>()
    const [breakData, setBreakData] = useState<Data>()
    const [breakTimeLeft, setBreakTimeLeft] = useState<string>("")

    const [questions, setQuestions] = useState<QuestionData[]>()
    const [currentQuestion, setCurrentQuestion] = useState<number>(0)
    const [questionResponse, setQuestionResponse] = useState<QuestionResponse>()
    const [selectedAnswer, setSelectedAnswer] = useState("")

    const [lessonData, setLessonData] = useState<LessonData>()
    const [lessonOpen, setLessonOpen] = useState(false)
    const [completedSections, setCompletedSections] = useState(0)

    const lessonSections = lessonData?.lesson_sections
    const currentSection = lessonSections?.[completedSections]
    const fullLessonContent = lessonSections?.slice(0, completedSections + 1)
        .map(section => section.content)
        .join("\n\n") ?? ""

    useEffect(() => {
        getLesson()
    }, [])

    useEffect(() => {
        if (lessonData?.read) {
            getFlashcard()
        }
    }, [lessonData?.read])

    useEffect(() => {
        if (state == "questions") { 
            getQuestions()
        }
    }, [state])

    {/* Client calculated break timer that switches back to showing flashcards after period ends. */}
    useEffect(() => {
        if (!breakData) {
            return 
        }


        // Deadline is built from the browser's own clock so a server/browser clock difference can't end the break early.
        const due = Date.now() + breakData.seconds_left * 1000

        function calcBreakTime() {
            const now = Date.now()
            const timeLeft = Math.round((due - now) / 1000)
            
            if (timeLeft < 0) {
                setBreakTimeLeft("")
                setBreakData(undefined)
                getFlashcard()

                return 
            }


            const hours = Math.floor(timeLeft / 3600)
            const minutes = Math.floor((timeLeft % 3600) / 60)
            const seconds = timeLeft % 60

            setBreakTimeLeft(
                `${String(hours).padStart(2, "0")}:` +
                `${String(minutes).padStart(2, "0")}:` +
                `${String(seconds).padStart(2, "0")}`
            )
        }


        calcBreakTime()

        const interval = setInterval(calcBreakTime, 1000)

        return () => clearInterval(interval)
    }, [breakData])


    async function regenerate() {
        setConfirm("")

        try {
            const response = await fetch(
                `/api/documents/${documentId}/topics/${topicId}/regenerate`,
                {
                    method: "POST",
                    credentials: "include"
                }
            )


            if (response.ok) {
                router.replace(`/documents/${documentId}/topics`)
            }
            else {
                const data = await response.json().catch(() => ({}))
                setError(data.detail || "A server error occured.")
            }
        }
        catch {
            setError("A network error occured.")
        }
    }


    async function submitAnswer(user_answer: string) {
        if (questionResponse?.correct || waiting) {
            return
        }

        if (selectedAnswer != "") {
            setQuestionResponse(undefined)
            setSelectedAnswer("")

            if (questionResponse?.finished) { 
                setQuestions(undefined)
                setState("complete")
                setCurrentQuestion(0)
            }
            else {
                setCurrentQuestion(Math.min(questions!.length - 1, currentQuestion + 1))
            }

            return 
        }

        try {
            setWaiting(true)

            const response = await fetch(
                `/api/questions/${topicId}/${questions![currentQuestion].id}/answer`,
                {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        user_answer
                    })
                }
            )

            if (response.ok) {
                const json = await response.json()
                setQuestionResponse(json)
                setSelectedAnswer(user_answer)

                if (json.correct) {
                    new Audio("/sfx/question_correct.mp3").play()

                    setTimeout(() => {
                        setQuestionResponse(undefined)
                        setSelectedAnswer("")
                        setCurrentQuestion(Math.min(questions!.length - 1, currentQuestion + 1))
                    }, 1500)

                    if (json.finished) {
                        setCurrentQuestion(questions!.length)

                        setTimeout(() => {
                            setQuestionResponse(undefined)
                            setSelectedAnswer("")
                            setCurrentQuestion(0)
                            setQuestions(undefined)
                            setState("complete")
                        }, 1500)
                    }
                }
                else {
                    new Audio("/sfx/question_wrong.mp3").play()
                }
            }
        }
        catch {
            setError("A network error occured.")
        }


        setWaiting(false)
    }

    async function getQuestions() {
        try {
            const response = await fetch(
                `/api/questions/${topicId}`,
                {
                    credentials: "include"
                }
            )


            if (response.ok) {
                const json = await response.json()
                setQuestions(json["questions"])
                setCurrentQuestion(json["current_question_index"])
            }
            else if (response.status == 409) {
                setState("complete")
            }
        }
        catch {
            setError("A network error occured.")
        }
    }

    async function getLesson() {
        try {
            const response = await fetch(
                `/api/documents/${documentId}/topics/${topicId}/lesson`,
                {
                    credentials: "include"
                }
            )


            const data = await response.json()

            if (response.ok) {
                setLessonData(data)
                setCompletedSections(data.sections_completed)
            }
            else {
                setError(data.detail || "A server error occured.")
            }
        }
        catch {
            setError("A network error occured.")
        }
    }

    async function readLesson() {
        if (!lessonData?.lesson && !confirmSkip) {
            setConfirmSkip("Are you sure you want to skip?")

            return 
        }


        setLessonData({ ...lessonData!, read: true })

        try {
            await fetch(
                `/api/documents/${documentId}/topics/${topicId}/lesson/read`,
                {
                    method: "POST",
                    credentials: "include"
                }
            )
        }
        catch {
            setError("A network error occured.")
        }
    }

    async function getFlashcard() {
        try {
            const response = await fetch(
                `/api/flashcards/${topicId}`,
                {
                    credentials: "include"
                }
            )

            if (response.ok) {
                const json = await response.json() 

                if (!("state" in json)) {
                    setCurrentCard(undefined)
                    setBreakData(undefined)

                    return 
                }

                const responseState = json["state"]
                
                if (responseState == "card") {
                    setCurrentCard(json)
                    setBreakData(undefined)
                }
                else if (responseState == "break") {
                    setCurrentCard(undefined)
                    setBreakData(json)
                }
                else if (responseState == "complete") {
                    setCurrentCard(undefined)
                    setBreakData(undefined)
                    setState(lessonData?.has_questions === false ? "complete" : "questions")
                }
            }
            else if (response.status == 403 || response.status == 409) {
                router.replace(`/documents/${documentId}/topics`)
            }
        }
        catch {
            setError("A network error occured.")
        }
    }

    async function review(answer: string) {
        setRequestState("waiting")

        try {
            const response = await fetch(
                `/api/flashcards/${currentCard!.id}/review`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    credentials: "include",
                    body: JSON.stringify({
                        response: answer
                    })
                }
            )

            if (response.ok) {
                await getFlashcard()
                setCardState("hidden")
            }
            else {
                setError("A server error occured.")
            }

            setRequestState("ready")
        }
        catch {
            setError("A server error occured.")
            setRequestState("ready")
        }
    }

    async function askQuestion(prompt: string) {
        if (prompt.length < 5) {
            setError("Enter at least 5 characters.")

            return false
        }
        else if (prompt.length >= 10000) {
            setError("Prompt is too long.")

            return false
        }

        // Checked in the same order as the page picks what to show, so the help is about what is on screen.
        // The server uses the lesson when neither a flashcard nor a question is sent.
        const question = questions?.[Math.min(currentQuestion, questions.length - 1)]

        const onScreen = unreadLesson ? (lessonSections?.length ? { lesson_section_index: completedSections } : {})
        : currentCard ? {
            flashcard: {
                front: currentCard.front,
                back: currentCard.back
            }
        }
        : !breakData && question ? {
            question: {
                question: question.question,
                options: question.options,
                answer: questionResponse?.answer
            }
        }
        : {}

        try {
            const response = await fetch(
                `/api/documents/${documentId}/topics/${topicId}/help`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        user_prompt: prompt,
                        ...onScreen
                    })
                }
            )

            const data = await response.json()

            if (response.ok) {
                setPromptResponse({
                    question: prompt,
                    answer: data.response
                })

                return true
            }
            else {
                setError(data.detail || "A server error occured.")
            }
        }
        catch {
            setError("A network error occured.")
        }

        return false
    }

    const unreadLesson = !lessonData?.read
    const fitLesson = unreadLesson && !!lessonData && typeof lessonData.lesson !== "string"

    // 0 is the lesson, 1 the flashcards, 2 the quiz and 3 a finished topic.
    const step = unreadLesson ? 0 : state == "questions" ? 2 : state == "complete" ? 3 : 1

    // Steps the topic doesn't have are dropped from the bar.
    const included = [lessonData?.has_lesson ?? true, lessonData?.has_flashcards ?? true, lessonData?.has_questions ?? true]
    const barSteps = STEPS.filter((_, i) => included[i])
    const barStep = step == 3 ? barSteps.length : barSteps.indexOf(STEPS[step])

    const progress = unreadLesson
    ? lessonSections?.length
        ? roundToPercentage(completedSections / lessonSections.length)
        : 0
    : questions
        ? questions.length
        ? roundToPercentage(currentQuestion / questions.length)
        : 0
        : breakData
        ? (breakData.completion ?? 0)
        : (currentCard?.completion ?? 0)

    // The step whose content is on screen, or null while the next one loads.
    const shownStep = unreadLesson
        ? (lessonData ? 0 : null)
        : currentCard || breakData ? 1 : questions ? 2 : state == "complete" ? 3 : null

    // Each move to a new step slides its content in, but not the first one shown on load.
    const [lastShownStep, setLastShownStep] = useState<number | null>(null)
    const [stepSlides, setStepSlides] = useState(0)

    if (shownStep !== null && shownStep !== lastShownStep) {
        if (lastShownStep !== null) {
            setStepSlides(stepSlides + 1)
        }

        setLastShownStep(shownStep)
    }

    return (
        <>
            <div className="h-dvh flex flex-col bg-surface">
                <StepBar
                    steps={barSteps}
                    step={barStep}
                    progress={progress}
                    documentId={documentId}
                    oldLesson={lessonData?.lesson}
                    onOpenLesson={
                        lessonData?.read &&
                        (typeof lessonData.lesson === "string" ||
                            (lessonData.lesson_sections?.length ?? 0) > 0)
                            ? () => setLessonOpen(true)
                            : undefined
                    }
                    onNext={unreadLesson ? readLesson : undefined}
                    setConfirm={() => setConfirm("Are you sure you want to regenerate this topic?")}
                />

                <main className="flex-1 flex flex-col overflow-y-auto overflow-x-hidden">
                    <div key={stepSlides} className={`${stepSlides ? "animate-step-in" : ""} flex-1 ${fitLesson ? "min-h-0" : ""} w-full max-w-2xl mx-auto px-6 py-6 flex flex-col items-center justify-center`}>
                        {unreadLesson && lessonData ? (
                            typeof lessonData.lesson === "string" ? (
                                <div className="w-full text-[17px] sm:text-lg">
                                    <Lesson lesson={lessonData.lesson} />
                                </div>
                            ) : currentSection && (
                                <div className="w-full flex-1 min-h-0 flex flex-col text-[17px] sm:text-lg">
                                    <Lesson 
                                        key={completedSections}
                                        lesson={currentSection.content}
                                        question={currentSection.question}
                                        documentId={documentId}
                                        topicId={topicId}
                                        setError={setError}
                                        completedSections={completedSections}
                                        setCompletedSections={setCompletedSections}
                                        lessonData={lessonData}
                                        setLessonData={setLessonData}
                                     />
                                </div>       
                            )
                        ) : currentCard ? (
                            <FlashcardTask
                                card={currentCard}
                                cardState={cardState}
                                onReveal={() => setCardState("shown")}
                                onReview={review}
                                error={error} 
                                ready={requestState == "ready"}
                                setError={setError}
                            />
                        ) : breakData ? (
                            <RestingPeriod timeLeft={breakTimeLeft} documentId={documentId} />
                        ) : questions ? (
                            <QuestionTask
                                question={questions[Math.min(currentQuestion, questions.length - 1)]}
                                selectedAnswer={selectedAnswer}
                                questionResponse={questionResponse}
                                onAnswer={submitAnswer}
                            />
                        ) : state == "complete" && (
                            <TopicComplete documentId={documentId} />
                        )}
                    </div>
                </main>

                {lessonOpen && lessonData && (
                    <LessonPanel
                        lesson={fullLessonContent}
                        onClose={() => setLessonOpen(false)}
                    />
                )}

                {error && (
                    <NoticePrompt 
                        message={error}
                        onOkay={() => setError("")}
                    />
                )}

                {confirm && (
                    <ConfirmationPrompt 
                        message={confirm}
                        yesText="Regenerate"
                        onYes={regenerate}
                        onNo={() => {
                            setConfirm("")
                        }}
                    />
                )}

                {confirmSkip && (
                    <ConfirmationPrompt 
                        message={confirmSkip}
                        yesText="Yes"
                        onYes={() => {
                            readLesson()
                            setConfirmSkip("")
                        }}
                        onNo={() => {
                            setConfirmSkip("")
                        }}
                    />
                )}

                {promptResponse && (
                    <HelpResponse
                        question={promptResponse.question}
                        answer={promptResponse.answer}
                        onClose={() => setPromptResponse(undefined)}
                    />
                )}

                {!breakData && state != "complete" && (
                    <QuestionPromptBar onAsk={askQuestion} />
                )}
            </div>
        </>
    )
}
