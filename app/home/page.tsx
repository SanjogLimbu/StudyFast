"use client"

import NavBar from "@/components/navbar"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import ProgressBar from "@/components/progressBar"
import ConfirmationPrompt from "@/components/confirmationPrompt"
import NoticePrompt from "@/components/noticePrompt"
import Link from "next/link"
import { timeUntil } from "@/lib/review"

//

type DocumentData = {
    id: number,
    title: string,
    status: string,
    mastery: number
}

type ReviewSummary = {
    due: number,
    minutes: number,
    next_due: string | null
}

const ACCEPTED_FILES = ".pdf,.docx,.pptx,.txt"

type Includes = {
    lesson: boolean,
    flashcards: boolean,
    questions: boolean
}

const INCLUDE_OPTIONS: { key: keyof Includes, label: string }[] = [
    { key: "lesson", label: "Lesson" },
    { key: "flashcards", label: "Flashcards" },
    { key: "questions", label: "Questions" }
]

//

function PromptBar({
    onPromptUpload,
    prompt,
    setPrompt,
    className
}: {
    onPromptUpload: (prompt: string) => void,
    prompt: string,
    setPrompt: React.Dispatch<React.SetStateAction<string>>,
    className?: string 
}) {
    return (
        <div className={`flex flex-col gap-1.5 group ${className}`}>
            <form 
                onSubmit={(event) => {
                    event.preventDefault()
                    onPromptUpload(prompt)
                }}
                className="relative"
            >
                <input
                    id="prompt"
                    placeholder="I want to learn calculus."
                    className="input pr-10"
                    onChange={(event) => setPrompt(event.target.value)}
                    value={prompt}
                />

                <button
                    type="submit"
                    aria-label="Submit prompt"
                    className={`
                        absolute top-1.5 right-1.5 w-7 h-7 rounded-full text-white flex items-center justify-center 
                        cursor-pointer transition-all hover:brightness-110 active:scale-95 
                        ${prompt.length < 5 || prompt.length > 100000 ? "bg-danger" : "bg-primary"}
                    `}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 19V5M5 12l7-7 7 7" />
                    </svg>
                </button>
            </form>
        </div>
    )
}


// At least one part must stay chosen, so the last one can't be turned off.
function IncludePicker({
    includes,
    setIncludes,
    className
}: {
    includes: Includes,
    setIncludes: React.Dispatch<React.SetStateAction<Includes>>,
    className?: string
}) {
    const chosenCount = Object.values(includes).filter(Boolean).length

    return (
        <div className={`flex flex-wrap items-center gap-2 ${className ?? ""}`}>
            <span className="text-xs font-bold text-accent mr-1">
                Include
            </span>

            {INCLUDE_OPTIONS.map(({ key, label }) => {
                const chosen = includes[key]
                const locked = chosen && chosenCount == 1

                return (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={chosen}
                        disabled={locked}
                        onClick={() => setIncludes(prev => ({ ...prev, [key]: !prev[key] }))}
                        className={`
                            h-8 px-3 rounded-full border text-sm font-semibold transition-colors
                            ${chosen ? "border-primary bg-primary-soft text-primary" : "border-border text-accent hover:border-primary"}
                            ${locked ? "cursor-not-allowed" : "cursor-pointer"}
                        `}
                    >
                        {label}
                    </button>
                )
            })}
        </div>
    )
}

function EmptyUpload(
{ 
    onUpload,
    onPromptUpload,
    prompt,
    setPrompt,
    includes,
    setIncludes,
    waiting
}: { 
    onUpload: (event: React.ChangeEvent<HTMLInputElement>) => void,
    onPromptUpload: (prompt: string) => void,
    prompt: string,
    setPrompt: React.Dispatch<React.SetStateAction<string>>,
    includes: Includes,
    setIncludes: React.Dispatch<React.SetStateAction<Includes>>,
    waiting: boolean
}) {
    return (
        <div className="w-full min-h-screen flex flex-col gap-5 justify-center items-center p-6 pt-24">
            {!waiting && (
                <IncludePicker includes={includes} setIncludes={setIncludes} className="w-full max-w-2xl" />
            )}

            {/* Upload document and turn it into a course */}
            <label
                htmlFor="file-upload"
                className="
                    card w-full max-w-2xl h-96 flex flex-col gap-3 justify-center items-center cursor-pointer
                    border-2 border-dashed transition-all hover:border-primary hover:bg-primary-soft group
                "
            >
                <input
                    id="file-upload"
                    type="file"
                    accept={ACCEPTED_FILES}
                    className="hidden"
                    onChange={onUpload}
                />

                {waiting ? (
                    <>
                        <span className="w-16 h-16 border-2 border-border border-t-primary rounded-full animate-spin" />
                    </>
                ) : (
                    <>
                        <span className="
                            w-14 h-14 rounded-2xl bg-primary-soft text-primary text-3xl font-bold
                            flex items-center justify-center transition-all group-hover:scale-110
                        ">
                            +
                        </span>

                        <p className="text-lg font-bold">
                            Upload your first document
                        </p>

                        <p className="text-accent text-sm">
                            PDF, DOCX, PPTX, or TXT
                        </p>
                    </>
                )}
            </label>

            {/* Enter prompt and turn it into a course */}
            {!waiting && (
                <>
                    <div className="w-full max-w-2xl flex items-center gap-3 my-1 text-accent">
                        <div className="flex-1 border-t border-border" />

                        <span className="text-xs font-bold">
                            OR
                        </span>

                        <div className="flex-1 border-t border-border" />
                    </div>

                    <PromptBar 
                        onPromptUpload={onPromptUpload}
                        prompt={prompt}
                        setPrompt={setPrompt} 
                        className="w-full max-w-2xl"
                    />
                </>
            )}
        </div>
    )
}

function AddDocument({
    setOpenCreate
} : {
    setOpenCreate: React.Dispatch<React.SetStateAction<boolean>>
}
) {
    return (
        <button 
        onClick={() => setOpenCreate(true)}
        className="
            h-40 rounded-2xl border-2 border-dashed border-border bg-surface/60 text-accent
            flex flex-col gap-1 justify-center items-center cursor-pointer transition-all
            hover:border-primary hover:text-primary hover:bg-primary-soft
        ">
            <span className="text-3xl font-bold">
                +
            </span>

            <span className="text-sm font-bold">
                Add document
            </span>
        </button>
    )
}

function Document({
    document,
    dragging,
    onOpen,
    onDelete,
    onDragStart,
    onDragEnter,
    onDragEnd
}: {
    document: DocumentData
    dragging: boolean
    onOpen: () => void
    onDelete: () => void
    onDragStart: () => void
    onDragEnter: () => void
    onDragEnd: () => void
}) {
    const ready = document.status === "ready"
    const failed = document.status === "failed"

    return (
        <div
            draggable
            onDragStart={(event) => {
                // Firefox won't start a drag without data set.
                event.dataTransfer.setData("text/plain", String(document.id))
                event.dataTransfer.effectAllowed = "move"
                onDragStart()
            }}
            onDragEnter={onDragEnter}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => event.preventDefault()}
            onDragEnd={onDragEnd}
            className={`relative group transition-all ${ready ? "hover:-translate-y-1" : ""} ${dragging ? "opacity-40" : ""}`}
        >
            {/* A div rather than a button, as Firefox can't start a drag from inside a button. */}
            <div
                role="button"
                tabIndex={ready ? 0 : -1}
                aria-disabled={!ready}
                onClick={ready ? onOpen : undefined}
                onKeyDown={(event) => {
                    if (ready && event.key === "Enter") {
                        onOpen()
                    }
                }}
                className={`
                    card w-full h-40 p-4 flex flex-col justify-between text-left transition-all
                    ${ready ? "cursor-pointer group-hover:shadow-lg group-hover:border-primary" : failed ? "border-danger/40 cursor-default" : "cursor-wait"}
                `}
            >
                {ready ? (
                    <span className="font-bold leading-snug line-clamp-3 pr-6">
                        {document.title}
                    </span>
                ) : failed ? (
                    <span className="flex flex-col gap-1.5">
                        <span className="flex items-start gap-2 text-danger text-sm font-bold">
                            <svg className="shrink-0 mt-0.5" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 8v5M12 16h.01" />
                            </svg>

                            Course not created
                        </span>

                        <span className="text-xs text-accent leading-snug">
                            An error occured.
                        </span>
                    </span>
                ) : (
                    <span className="flex items-center gap-2 text-accent text-sm font-bold">
                        <span className="w-4 h-4 border-2 border-border border-t-primary rounded-full animate-spin" />
                        
                        Processing...
                    </span>
                )}

                {!failed && (
                    <div className="flex flex-col gap-2 w-full">
                        {ready && <ProgressBar progress={document.mastery} />}
                    </div>
                )}
            </div>


            <button
                onClick={() => onDelete()}
                aria-label="Delete document"
                className={
                    failed ? "btn btn-danger absolute bottom-4 left-4 right-4" : 
                `
                    absolute top-3 right-3 w-7 h-7 rounded-lg flex items-center justify-center
                    text-accent cursor-pointer transition-all opacity-60 group-hover:opacity-100
                    hover:bg-danger/10 hover:text-danger
                `}
            >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                </svg>

                {failed && "Delete"}
            </button>
        </div>
    )
}

function Create(
{
    onUpload,
    onPromptUpload,
    onClose,
    prompt,
    setPrompt,
    includes,
    setIncludes,
    waiting
} : {
    onUpload: (event: React.ChangeEvent<HTMLInputElement>) => void,
    onPromptUpload: (prompt: string) => void,
    onClose: () => void,
    prompt: string,
    setPrompt: React.Dispatch<React.SetStateAction<string>>,
    includes: Includes,
    setIncludes: React.Dispatch<React.SetStateAction<Includes>>,
    waiting: boolean
}
) {
    return (
        <div
            className="fixed inset-0 flex items-center justify-center bg-black/30 backdrop-blur-sm z-50 p-4"
            onClick={onClose}
        >
            <div
                className="card p-6 w-full max-w-150 flex flex-col gap-6 min-h-100"
                onClick={(event) => event.stopPropagation()}
            >
                {!waiting && (
                    <IncludePicker includes={includes} setIncludes={setIncludes} />
                )}

                {/* Upload document and turn it into a course */}
                <label className={`
                    rounded-2xl border-2 border-dashed border-border bg-surface/60 text-accent
                    flex flex-col gap-1 justify-center items-center cursor-pointer transition-all
                    hover:border-primary hover:text-primary hover:bg-primary-soft
                    ${waiting ? "h-full" : "h-60"}
                `}>
                    {waiting ? (
                        <span className="w-16 h-16 border-2 border-border border-t-primary rounded-full animate-spin" />
                    ) : (
                        <>
                            <span className="text-3xl font-bold">
                                +
                            </span>

                            <span className="text-sm font-bold">
                                Upload document
                            </span>
                        </>
                    )}

                    <input
                        type="file"
                        accept={ACCEPTED_FILES}
                        className="hidden"
                        onChange={onUpload}
                    />
                </label>
                
                {/* Enter prompt and turn it into a course */}
                {!waiting && (
                    <>
                        <div className="flex items-center gap-3 my-1 text-accent">
                            <div className="flex-1 border-t border-border" />

                            <span className="text-xs font-bold">
                                OR
                            </span>

                            <div className="flex-1 border-t border-border" />
                        </div>

                        <PromptBar 
                            onPromptUpload={onPromptUpload}
                            prompt={prompt}
                            setPrompt={setPrompt} 
                        />
                    </>
                )}
            </div>
        </div>
    )
}

//

// Due flashcards from every document, so remembered cards don't wait for their topic to be reopened.
function DailyReview() {
    const [summary, setSummary] = useState<ReviewSummary>()

    useEffect(() => {
        async function getSummary() {
            try {
                const response = await fetch("/api/review/summary", { credentials: "include" })

                if (response.ok) {
                    setSummary(await response.json())
                }
            }
            catch {
                // The review card is optional, so the documents still show without it.
            }
        }

        getSummary()
    }, [])

    // Hidden until the user has studied a flashcard, as there is nothing to review before then.
    if (!summary || (summary.due == 0 && !summary.next_due)) {
        return null
    }

    return (
        <div className="card mb-8 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                    Daily review
                </span>

                {summary.due > 0 ? (
                    <span className="text-lg font-semibold">
                        {summary.due} {summary.due == 1 ? "card" : "cards"} due · about {summary.minutes} min
                    </span>
                ) : (
                    <span className="text-lg font-semibold">
                        All caught up. Next card is due {timeUntil(summary.next_due!)}.
                    </span>
                )}
            </div>

            {summary.due > 0 && (
                <Link href="/review" className="btn btn-primary w-full sm:w-40">
                    Start review
                </Link>
            )}
        </div>
    )
}

export default function Home() {
    const router = useRouter()

    const [documents, setDocuments] = useState<DocumentData[]>()
    const [documentToDelete, setDocumentToDelete] = useState<number>()
    const [uploadError, setUploadError] = useState("")
    const [openCreate, setOpenCreate] = useState(false)
    const [prompt, setPrompt] = useState("")
    const [includes, setIncludes] = useState<Includes>({ lesson: true, flashcards: true, questions: true })
    const [draggedId, setDraggedId] = useState<number>()
    const [waiting, setWaiting] = useState(false)

    useEffect(() => {
        getDocuments()
    }, [])
    
    // Poll user's documents every second so they can see the status of their documents live.
    useEffect(() => {
        const processing = documents?.some(
            (document) =>
                document.status == "pending" ||
                document.status == "processing"
        )

        if (!processing || draggedId !== undefined) {
            return
        }

        const timeout = setTimeout(() => {
            getDocuments()
        }, 1000)

        return () => clearTimeout(timeout)

    }, [documents, draggedId])

    // Moves the dragged document into the hovered document's place.
    function moveDocument(targetId: number) {
        if (draggedId === undefined || draggedId === targetId) {
            return
        }

        setDocuments(prev => {
            if (!prev) {
                return prev
            }

            const next = [...prev]
            const from = next.findIndex(document => document.id === draggedId)
            const to = next.findIndex(document => document.id === targetId)

            next.splice(to, 0, next.splice(from, 1)[0])

            return next
        })
    }

    async function saveOrder() {
        setDraggedId(undefined)

        try {
            await fetch(
                "/api/documents/order",
                {
                    "method": "PUT",
                    "headers": {
                        "Content-Type": "application/json"
                    },
                    "credentials": "include",
                    "body": JSON.stringify({ document_ids: documents?.map(document => document.id) })
                }
            )
        }
        catch {
            setUploadError("A network error occured.")
        }
    }

    async function deleteDocument(documentId: number) {
        try {
            const response = await fetch(
                `/api/documents/${documentId}`,
                {
                    method: "DELETE",
                    credentials: "include"
                }
            )

            if (response.ok) {
                setDocuments(prev =>
                    prev?.filter(document => document.id !== documentId)
                )
            }
        }
        catch {
            setUploadError("A network error occured.")
        }
    }

    async function getDocuments() {
        try {
            const response = await fetch(
                `/api/documents`,
                {
                    "credentials": "include"
                }
            )

            if (!response.ok) {
                setDocuments([])
                return
            }

            const data = await response.json()
            setDocuments(data)
        }
        catch {
            setDocuments([])
        }
    }

    async function uploadFile(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0] ?? null

        // Reset so selecting the same file again still triggers onChange.
        event.target.value = ""

        if (!file || waiting) {
            return
        }

        const formData = new FormData()
        formData.append("file", file)
        formData.append("include_lesson", String(includes.lesson))
        formData.append("include_flashcards", String(includes.flashcards))
        formData.append("include_questions", String(includes.questions))

        setUploadError("")
        setWaiting(true)

        try {
            const response = await fetch(
                `/api/documents/upload`,
                {
                    "method": "POST",
                    "credentials": "include",
                    "body": formData
                }
            )

            setOpenCreate(false)

            if (!response.ok) {
                const json = await response.json().catch(() => ({}))
                setUploadError(json.detail ?? "Upload failed.")

                return
            }
        }
        catch {
            setOpenCreate(false)
            setUploadError("Upload failed.")

            return
        }

        getDocuments()
        setWaiting(false)
    }

    async function uploadPrompt(prompt: string) {
        setPrompt("")

        const promptLength = prompt.length

        if (promptLength < 5) {
            setUploadError("Prompt must be at least 5 characters long.")

            return
        }
        else if (promptLength > 100000) {
            setUploadError("Prompt is too long long.")

            return
        }

        try {
            const response = await fetch(
                "/api/documents/prompt",
                {
                    "method": "POST",
                    "headers": {
                        "Content-Type": "application/json"
                    },
                    "credentials": "include",
                    "body": JSON.stringify({
                        user_prompt: prompt,
                        include_lesson: includes.lesson,
                        include_flashcards: includes.flashcards,
                        include_questions: includes.questions
                    })
                }
            )

            const json = await response.json()

            if (response.ok) {
                setOpenCreate(false)
                getDocuments()
            }
            else {
                setUploadError(typeof json.detail === "string" ? json.detail : "Could not submit prompt.")
            }
        }
        catch {
            setUploadError("A network error occured.")
        }
    }

    return (
        <>
            <NavBar />

            {!documents ? (
                <div className="w-full min-h-screen flex items-center justify-center">
                    <span className="w-8 h-8 border-3 border-border border-t-primary rounded-full animate-spin" />
                </div>
            ) : documents.length == 0 ? (
                <EmptyUpload 
                    onUpload={uploadFile} 
                    onPromptUpload={uploadPrompt}
                    prompt={prompt}
                    setPrompt={setPrompt} 
                    includes={includes}
                    setIncludes={setIncludes}
                    waiting={waiting}
                />
            ) : (
                <div className="w-full max-w-5xl mx-auto px-4 pt-28 pb-10">
                    <DailyReview />

                    <h1 className="text-3xl font-extrabold mb-6">
                        Your documents
                    </h1>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        <AddDocument 
                            setOpenCreate={setOpenCreate}
                        />

                        {documents.map((document) => (
                            <Document
                                key={document.id}
                                document={document}
                                dragging={document.id === draggedId}
                                onDragStart={() => setDraggedId(document.id)}
                                onDragEnter={() => moveDocument(document.id)}
                                onDragEnd={saveOrder}
                                onOpen={() => router.push(`/documents/${document.id}/topics`)}
                                onDelete={() => {
                                    if (document.status === "failed") {
                                        deleteDocument(document.id)
                                    }
                                    else {
                                        setDocumentToDelete(document.id)
                                    }
                                }}
                            />
                        ))}
                    </div>
                </div>
            )}

            {uploadError ? (
                <NoticePrompt 
                    message={uploadError}
                    onOkay={() => setUploadError("")}
                />
            ): openCreate && (
                <Create 
                    onUpload={uploadFile} 
                    onPromptUpload={uploadPrompt}
                    onClose={() => setOpenCreate(false)}
                    prompt={prompt}
                    setPrompt={setPrompt} 
                    includes={includes}
                    setIncludes={setIncludes}
                    waiting={waiting}
                />
            )}

            {documentToDelete && (
                <ConfirmationPrompt
                    message="Delete this document?"
                    onNo={() => setDocumentToDelete(undefined)}
                    onYes={() => {
                        deleteDocument(documentToDelete)
                        setDocumentToDelete(undefined)
                    }}
                />
            )}
        </>
    )
}
