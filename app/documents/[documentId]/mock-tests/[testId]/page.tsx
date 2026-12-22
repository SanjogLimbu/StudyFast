"use client"

import { useParams, useRouter } from "next/navigation"
import { type ReactNode, useEffect, useRef, useState } from "react"

import Link from "next/link"
import NoticePrompt from "@/components/noticePrompt"
import ConfirmationPrompt from "@/components/confirmationPrompt"
import LabeledText from "@/components/labeledText"
import ProgressBar from "@/components/progressBar"
import { LessonMarkdown } from "@/components/lesson"

//

const OPTION_LETTERS = ["A", "B", "C", "D"]

type TestQuestion = {
    id: number
    question: string
    options: string[]
}

type ReviewedQuestion = TestQuestion & {
    chosen: string | null
    answer: string
    solution: string | null
}

type Section = {
    name: string
    correct: number
    total: number
}

type TestBase = {
    id: number
    unit_id: number | null
    title: string
}

type OpenTest = TestBase & {
    submitted: false
    time_left: number
    answers: Record<string, string>
    questions: TestQuestion[]
}

type SubmittedTest = TestBase & {
    submitted: true
    score: number
    sections: Section[]
    questions: ReviewedQuestion[]
}

type TestData = OpenTest | SubmittedTest

//

function formatTime(seconds: number) {
    const minutes = Math.floor(seconds / 60)

    return `${minutes}:${String(seconds % 60).padStart(2, "0")}`
}

function Header({
    documentId,
    title,
    children
}: {
    documentId: string
    title: string
    children?: ReactNode
}) {
    return (
        <header className="shrink-0 border-b border-border">
            <div className="max-w-2xl mx-auto px-6 h-16 flex items-center gap-4 sm:gap-5">
                <Link
                    href={`/documents/${documentId}/topics`}
                    aria-label="Back to topics"
                    className="btn btn-ghost h-9 w-9 px-0 shrink-0"
                >
                    ✕
                </Link>

                <span className="flex-1 min-w-0 font-bold truncate">
                    <LabeledText text={title} />
                </span>

                {children}
            </div>
        </header>
    )
}

function TakeTest({
    test,
    documentId,
    setError,
    onSubmitted
}: {
    test: OpenTest
    documentId: string
    setError: (error: string) => void
    onSubmitted: (test: SubmittedTest) => void
}) {
    const [current, setCurrent] = useState(0)
    const [answers, setAnswers] = useState(test.answers)
    const [deadline] = useState(() => Date.now() + test.time_left * 1000)
    const [timeLeft, setTimeLeft] = useState(test.time_left)
    const [confirmSubmit, setConfirmSubmit] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const autoSubmitted = useRef(false)

    const question = test.questions[current]
    const unanswered = test.questions.filter((question) => !answers[question.id]).length

    async function answer(option: string) {
        setAnswers((answers) => ({ ...answers, [question.id]: option }))

        try {
            const response = await fetch(
                `/api/mock-tests/${test.id}/answers`,
                {
                    method: "PUT",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        question_id: question.id,
                        answer: option
                    })
                }
            )

            if (!response.ok) {
                const data = await response.json().catch(() => ({}))
                setError(data.detail || "Your answer couldn't be saved.")
            }
        }
        catch {
            setError("A network error occured. Your answer couldn't be saved.")
        }
    }

    async function submit() {
        if (submitting) {
            return
        }


        setConfirmSubmit(false)
        setSubmitting(true)

        try {
            const response = await fetch(
                `/api/mock-tests/${test.id}/submit`,
                {
                    method: "POST",
                    credentials: "include"
                }
            )

            const data = await response.json().catch(() => ({}))

            if (!response.ok) {
                setError(data.detail || "A server error occured.")
                setSubmitting(false)
                return
            }


            onSubmitted(data)
        }
        catch {
            setError("A network error occured.")
            setSubmitting(false)
        }
    }

    // Submits by itself, once, when time runs out.
    useEffect(() => {
        const interval = setInterval(() => {
            const left = Math.max(Math.ceil((deadline - Date.now()) / 1000), 0)
            setTimeLeft(left)

            if (left == 0 && !autoSubmitted.current) {
                autoSubmitted.current = true
                submit()
            }
        }, 1000)


        return () => clearInterval(interval)
    }, [deadline])

    return (
        <>
            <Header documentId={documentId} title={test.title}>
                <span className={`tabular-nums text-sm font-semibold shrink-0 ${timeLeft < 60 ? "text-danger" : "text-accent"}`}>
                    {formatTime(timeLeft)}
                </span>

                <button
                    className="btn btn-primary h-9 px-4 text-sm shrink-0 disabled:cursor-wait"
                    disabled={submitting}
                    onClick={() => unanswered ? setConfirmSubmit(true) : submit()}
                >
                    Submit
                </button>
            </Header>

            <main className="flex-1 overflow-y-auto overflow-x-hidden">
                <div className="w-full max-w-2xl mx-auto px-6 py-6 flex flex-col gap-8">
                    <span className="text-sm font-semibold text-accent">
                        Question {current + 1} of {test.questions.length}
                    </span>

                    <div className="text-2xl font-semibold leading-snug">
                        <LabeledText text={question.question} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {question.options.map((option, index) => {
                            const chosen = answers[question.id] == option

                            return (
                                <button
                                    key={index}
                                    onClick={() => answer(option)}
                                    className={`
                                        card min-h-16 px-4 py-3 flex items-center gap-4 text-left text-lg cursor-pointer
                                        transition-colors duration-150 hover:border-primary hover:bg-primary-soft/40
                                        ${chosen ? "border-primary! bg-primary-soft!" : ""}
                                    `}
                                >
                                    <span className={`
                                        w-7 h-7 shrink-0 rounded-md border flex items-center justify-center text-sm font-semibold
                                        ${chosen ? "bg-primary border-primary text-white" : "border-border text-accent"}
                                    `}>
                                        {OPTION_LETTERS[index]}
                                    </span>

                                    <LabeledText text={option} />
                                </button>
                            )
                        })}
                    </div>

                    <div className="flex justify-between gap-3">
                        <button
                            className="btn btn-ghost h-9 px-4 text-sm disabled:opacity-40"
                            disabled={current == 0}
                            onClick={() => setCurrent(current - 1)}
                        >
                            ← Previous
                        </button>

                        <button
                            className="btn btn-ghost h-9 px-4 text-sm disabled:opacity-40"
                            disabled={current == test.questions.length - 1}
                            onClick={() => setCurrent(current + 1)}
                        >
                            Next →
                        </button>
                    </div>

                    {/* Jump to any question. Answered ones are filled in. */}
                    <div className="flex flex-wrap gap-2 pt-6 border-t border-border">
                        {test.questions.map((question, index) => (
                            <button
                                key={question.id}
                                aria-label={`Question ${index + 1}`}
                                onClick={() => setCurrent(index)}
                                className={`
                                    w-9 h-9 rounded-md border text-sm font-semibold tabular-nums cursor-pointer
                                    ${answers[question.id] ? "bg-primary-soft border-primary/40" : "border-border text-accent"}
                                    ${index == current ? "ring-2 ring-primary" : ""}
                                `}
                            >
                                {index + 1}
                            </button>
                        ))}
                    </div>
                </div>
            </main>

            {confirmSubmit && (
                <ConfirmationPrompt
                    message={`You have ${unanswered} unanswered ${unanswered == 1 ? "question" : "questions"}. Submit anyway?`}
                    yesText="Submit"
                    noText="Keep going"
                    danger={false}
                    onYes={submit}
                    onNo={() => setConfirmSubmit(false)}
                />
            )}
        </>
    )
}

function Results({
    test,
    documentId,
    onRetake
}: {
    test: SubmittedTest
    documentId: string
    onRetake: () => void
}) {
    const correct = test.sections.reduce((total, section) => total + section.correct, 0)

    return (
        <>
            <Header documentId={documentId} title={test.title} />

            <main className="flex-1 overflow-y-auto overflow-x-hidden">
                <div className="w-full max-w-2xl mx-auto px-6 py-8 flex flex-col gap-10">
                    <div className="flex flex-col gap-2 items-center text-center">
                        <span className="text-5xl font-semibold tabular-nums">
                            {test.score}%
                        </span>

                        <span className="text-accent">
                            {correct} of {test.questions.length} correct
                        </span>

                        <div className="flex gap-3 mt-3">
                            <Link href={`/documents/${documentId}/topics`} className="btn btn-ghost">
                                Back to topics
                            </Link>

                            <button className="btn btn-primary" onClick={onRetake}>
                                Retake
                            </button>
                        </div>
                    </div>

                    <section className="flex flex-col gap-4">
                        <h2 className="font-bold">
                            {test.unit_id == null ? "By unit" : "By topic"}
                        </h2>

                        {test.sections.map((section) => (
                            <div key={section.name} className="flex flex-col gap-1.5">
                                <div className="flex justify-between gap-4 text-sm">
                                    <span className="font-semibold min-w-0">
                                        <LabeledText text={section.name} />
                                    </span>

                                    <span className="text-accent tabular-nums shrink-0">
                                        {section.correct}/{section.total}
                                    </span>
                                </div>

                                <ProgressBar progress={Math.round(section.correct / section.total * 100)} />
                            </div>
                        ))}
                    </section>

                    <section className="flex flex-col gap-6">
                        <h2 className="font-bold">
                            Answers
                        </h2>

                        {test.questions.map((question, number) => {
                            const right = question.chosen == question.answer

                            return (
                                <div key={question.id} className="card p-5 flex flex-col gap-4">
                                    <div className="flex gap-3">
                                        <span className={`font-semibold tabular-nums shrink-0 ${right ? "text-success" : "text-danger"}`}>
                                            {number + 1}.
                                        </span>

                                        <div className="font-semibold">
                                            <LabeledText text={question.question} />
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-2">
                                        {question.options.map((option, index) => {
                                            const isAnswer = option == question.answer
                                            const choseWrong = option == question.chosen && !isAnswer

                                            return (
                                                <div
                                                    key={index}
                                                    className={`
                                                        rounded-lg border px-3 py-2 flex items-center gap-3
                                                        ${isAnswer ? "border-success bg-success/10" : choseWrong ? "border-danger bg-danger/10" : "border-border"}
                                                    `}
                                                >
                                                    <span className="text-sm font-semibold text-accent shrink-0">
                                                        {OPTION_LETTERS[index]}
                                                    </span>

                                                    <LabeledText text={option} />
                                                </div>
                                            )
                                        })}
                                    </div>

                                    {!question.chosen && (
                                        <span className="text-sm text-danger">
                                            Not answered
                                        </span>
                                    )}

                                    {question.solution && (
                                        <div className="rounded-lg border-l-2 border-primary/60 bg-background px-4 py-3 flex flex-col gap-2">
                                            <p className="font-semibold text-sm">
                                                Solution
                                            </p>

                                            <div className="lesson">
                                                <LessonMarkdown content={question.solution} />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </section>
                </div>
            </main>
        </>
    )
}

//

export default function MockTest() {
    const params = useParams()
    const router = useRouter()
    const documentId = params.documentId as string
    const testId = params.testId as string

    const [test, setTest] = useState<TestData>()
    const [error, setError] = useState("")

    useEffect(() => {
        fetch(`/api/mock-tests/${testId}`, { credentials: "include" })
            .then(async (response) => {
                const data = await response.json().catch(() => ({}))

                if (response.ok) {
                    setTest(data)
                }
                else {
                    setError(data.detail || "A server error occured.")
                }
            })
            .catch(() => setError("A network error occured."))
    }, [testId])

    async function retake() {
        try {
            const response = await fetch(
                "/api/mock-tests",
                {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        document_id: Number(documentId),
                        unit_id: test?.unit_id ?? null
                    })
                }
            )

            const data = await response.json().catch(() => ({}))

            if (!response.ok) {
                setError(data.detail || "A server error occured.")
                return
            }


            router.push(`/documents/${documentId}/mock-tests/${data.id}`)
        }
        catch {
            setError("A network error occured.")
        }
    }

    return (
        <>
            <div className="h-dvh flex flex-col bg-surface">
                {test && (
                    test.submitted ? (
                        <Results test={test} documentId={documentId} onRetake={retake} />
                    ) : (
                        <TakeTest
                            key={test.id}
                            test={test}
                            documentId={documentId}
                            setError={setError}
                            onSubmitted={setTest}
                        />
                    )
                )}
            </div>

            {error && (
                <NoticePrompt
                    message={error}
                    onOkay={() => setError("")}
                />
            )}
        </>
    )
}
