"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import NoticePrompt from "@/components/noticePrompt"
import ProgressBar from "@/components/progressBar"
import FlashcardTask, { type Flashcard } from "@/components/flashcardTask"

//

type ReviewCard = Flashcard & {
    topic: string
    document: string
    remaining: number
}

//

function ReviewComplete({ reviewed }: { reviewed: number }) {
    return (
        <div className="w-full flex flex-col gap-3 items-center text-center">
            <span className="w-14 h-14 rounded-full bg-success/15 text-success text-2xl font-bold flex items-center justify-center">
                ✓
            </span>

            <span className="text-2xl font-bold">
                {reviewed > 0 ? "Done for today" : "Nothing to review"}
            </span>

            <span className="text-accent">
                {reviewed > 0
                    ? `You reviewed ${reviewed} ${reviewed == 1 ? "card" : "cards"}. They'll come back just before you'd forget them.`
                    : "No flashcards are due right now."
                }
            </span>

            <Link href="/home" className="btn btn-primary mt-3">
                Back to documents
            </Link>
        </div>
    )
}

//

export default function Review() {
    const router = useRouter()

    const [card, setCard] = useState<ReviewCard>()
    const [done, setDone] = useState(false)
    const [cardState, setCardState] = useState("hidden")
    const [ready, setReady] = useState(true)
    const [reviewed, setReviewed] = useState(0)
    const [error, setError] = useState("")

    async function getCard(reviewedSoFar: number) {
        try {
            const response = await fetch("/api/review/next", { credentials: "include" })

            if (response.status == 401) {
                router.replace("/login")

                return
            }

            const json = await response.json()

            if (!response.ok) {
                setError("A server error occured.")

                return
            }

            if (json.state == "card") {
                setCard(json)

                return
            }

            setCard(undefined)
            setDone(true)

            // Clearing the review counts towards the streak.
            if (reviewedSoFar > 0) {
                await fetch("/api/review/complete", { method: "POST", credentials: "include" })
            }
        }
        catch {
            setError("A network error occured.")
        }
    }

    async function review(answer: string) {
        setReady(false)

        try {
            const response = await fetch(
                `/api/flashcards/${card!.id}/review`,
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
                setReviewed(reviewed + 1)
                await getCard(reviewed + 1)
                setCardState("hidden")
            }
            else {
                setError("A server error occured.")
            }
        }
        catch {
            setError("A network error occured.")
        }

        setReady(true)
    }

    useEffect(() => {
        async function getFirstCard() {
            await getCard(0)
        }

        getFirstCard()
    }, [])

    const total = reviewed + (card?.remaining ?? 0)
    const progress = done ? 100 : total > 0 ? Math.round(reviewed / total * 1000) / 10 : 0

    return (
        <>
            <div className="h-dvh flex flex-col bg-surface">
                <header className="shrink-0 w-full max-w-2xl mx-auto px-6 pt-6 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-4">
                        <Link href="/home" className="text-accent hover:text-foreground">
                            ← Back
                        </Link>

                        <span className="text-sm text-accent">
                            {card ? `${card.remaining} left` : ""}
                        </span>
                    </div>

                    <ProgressBar progress={progress} />
                </header>

                <main className="flex-1 flex flex-col overflow-y-auto overflow-x-hidden">
                    <div className="flex-1 w-full max-w-2xl mx-auto px-6 py-6 flex flex-col items-center justify-center gap-4">
                        {done ? (
                            <ReviewComplete reviewed={reviewed} />
                        ) : card ? (
                            <>
                                <span className="text-sm text-accent text-center">
                                    {card.document} · {card.topic}
                                </span>

                                <FlashcardTask
                                    card={card}
                                    cardState={cardState}
                                    onReveal={() => setCardState("shown")}
                                    onReview={review}
                                    error={error}
                                    ready={ready}
                                    setError={setError}
                                />
                            </>
                        ) : (
                            <span className="w-8 h-8 border-3 border-border border-t-primary rounded-full animate-spin" />
                        )}
                    </div>
                </main>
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
