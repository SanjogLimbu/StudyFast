"use client"

import { type ReactNode, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { getDocument } from "@/lib/document"
import Link from "next/link"
import ProgressBar from "@/components/progressBar"
import NoticePrompt from "@/components/noticePrompt"
import LabeledText from "@/components/labeledText"
import ConfirmationPrompt from "@/components/confirmationPrompt"

//

type TopicData = {
    id: number
    name: string
    order_index: number
    mastery: number
    status: string
    content_status: string
}


type TestScore = {
    open: boolean
    best_score: number | null
}

type CheckpointData = TestScore & {
    unit_id: number
    name: string
    after_topic_id: number
}

// A checkpoint on one unit, or the final exam when unitId is null.
type TestData = TestScore & {
    unitId: number | null
    name: string
}

type DocumentData = {
    title: string
    topics: TopicData[]
    mastery: number
    checkpoints: CheckpointData[]
    final_exam: TestScore | null
}

const positions = [
    0,
    72,
    0,
    -72
]

//

// One step of the winding path, with the line leading to the next step.
function PathStep({
    index,
    isLast,
    locked,
    children
}: {
    index: number,
    isLast: boolean,
    locked: boolean,
    children: ReactNode
}) {
    const currentX = positions[index % positions.length]
    const nextX = positions[(index + 1) % positions.length]

    const differenceX = nextX - currentX

    return (
        <div
            className="flex flex-col gap-1.5 relative w-52"
            style={{
                transform: `translateX(${currentX}px)`
            }}
        >
            {!isLast && (
                <div
                    className={`
                        absolute top-[calc(100%-3.5rem)] left-1/2 w-1.5 h-48 rounded-full origin-top
                        ${locked ? "bg-border" : "bg-primary/40"}
                    `}
                    style={{
                        transform: `
                            translateX(-50%)
                            rotate(${differenceX > 0 ? "-22deg" : differenceX < 0 ? "22deg" : "0deg"})
                        `
                    }}
                />
            )}

            {children}
        </div>
    )
}

function Topic({
    topic,
    index,
    isLast,
    documentId,
    onRetry,
}: {
    topic: TopicData,
    index: number,
    isLast: boolean,
    documentId: string,
    onRetry: () => void,
}) {
    const locked = topic.status == "locked"
    const generating = topic.content_status == "pending" || topic.content_status == "processing"

    return (
        <PathStep index={index} isLast={isLast} locked={locked}>
            <ProgressBar progress={topic.mastery} />

            {locked ? (
                <div className="
                    min-h-28 py-2 rounded-2xl bg-background border-2 border-dashed border-border text-accent/70
                    flex flex-col justify-center items-center text-center px-3 select-none z-2
                ">
                    <p className="font-bold">
                        <LabeledText text={topic.name} />
                    </p>
                </div>
            ) : topic.content_status != "ready" ? (
                <div className="
                    card min-h-28 px-3 py-2 flex flex-col gap-2 justify-center items-center text-center z-2
                    border-2 border-primary/30
                ">
                    <p className="font-bold">
                        <LabeledText text={topic.name} />
                    </p>

                    {generating ? (
                        <span className="flex items-center gap-2 text-accent text-xs font-bold">
                            <span className="w-4 h-4 border-2 border-border border-t-primary rounded-full animate-spin" />
                            Generating...
                        </span>
                    ) : topic.content_status == "failed" ? (
                        <button className="btn btn-ghost h-8 px-3 text-xs" onClick={onRetry}>
                            Failed. Retry
                        </button>
                    ) : (
                        <span className="flex items-center gap-2 text-accent text-xs font-bold">
                            <span className="w-4 h-4 border-2 border-border border-t-primary rounded-full animate-spin" />
                            ...
                        </span>
                    )}
                </div>
            ) : (
                <>
                    <Link
                        href={`/documents/${documentId}/topics/${topic.id}`}
                        className="
                            card min-h-28 px-3 py-2 flex justify-center items-center text-center font-bold z-2
                            border-2 border-primary/30 transition-all
                            hover:-translate-y-1 hover:shadow-lg hover:border-primary hover:text-primary
                        "
                    >
                        <LabeledText text={topic.name} />
                    </Link>
                </>
            )}
        </PathStep>
    )
}

function TestCard({
    test,
    index,
    isLast,
    onOpen
}: {
    test: TestData,
    index: number,
    isLast: boolean,
    onOpen: () => void
}) {
    const label = (
        <>
            <span className="text-xs font-bold uppercase tracking-wide">
                {test.unitId == null ? "Final exam" : "Checkpoint"}
            </span>

            <span className="font-bold">
                <LabeledText text={test.name} />
            </span>
        </>
    )

    return (
        <PathStep index={index} isLast={isLast} locked={!test.open}>
            <ProgressBar progress={test.best_score ?? 0} />

            {test.open ? (
                <button
                    onClick={onOpen}
                    className="
                        card min-h-28 px-3 py-2 flex flex-col gap-1 justify-center items-center text-center z-2 cursor-pointer
                        border-2 border-primary/30 text-primary transition-all
                        hover:-translate-y-1 hover:shadow-lg hover:border-primary
                    "
                >
                    {label}
                </button>
            ) : (
                <div className="
                    min-h-28 py-2 rounded-2xl bg-background border-2 border-dashed border-border text-accent/70
                    flex flex-col gap-1 justify-center items-center text-center px-3 select-none z-2
                ">
                    {label}
                </div>
            )}
        </PathStep>
    )
}

//

export default function Home() {
    const params = useParams()
    const router = useRouter()
    const documentId = params.documentId as string

    const [document, setDocument] = useState<DocumentData>()
    const [error, setError] = useState("")
    const [testPrompt, setTestPrompt] = useState<TestData | null>(null)

    useEffect(() => {
        loadDocument()
    }, [documentId])

    // Poll every second while topics are generating so they open up without a page refresh.
    useEffect(() => {
        const generating = document?.topics.some(
            (topic) =>
                topic.content_status == "pending" ||
                topic.content_status == "processing"
        )


        if (!generating) {
            return
        }


        const timeout = setTimeout(() => {
            loadDocument()
        }, 1000)


        return () => clearTimeout(timeout)
    }, [document])

    async function loadDocument() {
        const data = await getDocument(documentId)

        if (data) {
            setDocument(data)
        }
    }

    async function retryTopic(topicId: number) {
        try {
            const response = await fetch(
                `/api/documents/${documentId}/topics/${topicId}/regenerate`,
                {
                    method: "POST",
                    credentials: "include"
                }
            )

            if (!response.ok) {
                const data = await response.json().catch(() => ({}))
                setError(data.detail || "A server error occured.")
            }
        }
        catch {
            setError("A network error occured.")
        }

        loadDocument()
    }

    async function startTest(test: TestData) {
        setTestPrompt(null)

        try {
            const response = await fetch(
                "/api/mock-tests",
                {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        document_id: Number(documentId),
                        unit_id: test.unitId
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

    // Tests sit in the path after the topics they cover.
    const steps: ({ topic: TopicData } | { test: TestData })[] = []

    for (const topic of document?.topics ?? []) {
        steps.push({ topic })

        const checkpoint = document?.checkpoints.find((checkpoint) => checkpoint.after_topic_id == topic.id)

        if (checkpoint) {
            steps.push({ test: { ...checkpoint, unitId: checkpoint.unit_id } })
        }
    }


    if (document?.final_exam) {
        steps.push({ test: { ...document.final_exam, unitId: null, name: "Whole course" } })
    }


    return (
        <>
            <header className="
                fixed top-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-3xl
                card bg-surface/90 backdrop-blur px-4 py-3 flex items-center gap-4
            ">
                <Link href="/home" className="btn btn-ghost h-9 px-3 shrink-0">
                    ← Back
                </Link>

                <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <span className="text-sm font-bold truncate">
                        {document?.title}
                    </span>

                    <ProgressBar progress={document?.mastery || 0} />
                </div>
            </header>

            {document && (
                <div className="w-full min-h-screen flex justify-center pt-32 pb-20 overflow-x-hidden">
                    <div className="flex flex-col items-center gap-10">
                        {steps.map((step, index) => "topic" in step ? (
                            <Topic
                                key={step.topic.id}
                                topic={step.topic}
                                index={index}
                                isLast={index==steps.length-1}
                                documentId={documentId}
                                onRetry={() => retryTopic(step.topic.id)}
                            />
                        ) : (
                            <TestCard
                                key={`test-${step.test.unitId}`}
                                test={step.test}
                                index={index}
                                isLast={index==steps.length-1}
                                onOpen={() => setTestPrompt(step.test)}
                            />
                        ))}
                    </div>
                </div>
            )}

            {testPrompt && (
                <ConfirmationPrompt
                    message={
                        testPrompt.unitId == null
                            ? "Take the final mock exam on the whole course? It's optional, so you can skip it."
                            : `Take the checkpoint test on ${testPrompt.name}? It's optional, so you can skip it.`
                    }
                    yesText="Start test"
                    noText="Skip"
                    danger={false}
                    onYes={() => startTest(testPrompt)}
                    onNo={() => setTestPrompt(null)}
                />
            )}

            {error && (
                <NoticePrompt
                    message={error}
                    onOkay={() => setError("")}
                />
            )}
        </>
    )
}
