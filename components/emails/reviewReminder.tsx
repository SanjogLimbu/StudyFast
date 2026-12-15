import { Body, Button, Container, Head, Heading, Html, Link, Preview, Section, Text } from "@react-email/components"

//

type Props = {
    count: string
    minutes: string
    reviewUrl: string
    unsubscribeUrl: string
}

// Email clients don't support CSS variables, so the theme colors from globals.css are repeated here.
const BACKGROUND = "#fafbfc"
const FOREGROUND = "#2f2e33"
const ACCENT = "#6b6a72"
const PRIMARY = "#4f9cf0"
const BORDER = "#e3e5ea"
const SURFACE = "#ffffff"

//

export default function ReviewReminder({
    count,
    minutes,
    reviewUrl,
    unsubscribeUrl
}: Props) {
    return (
        <Html lang="en">
            <Head />

            <Preview>
                {`${count} flashcards are ready to review. About ${minutes} min.`}
            </Preview>

            <Body
                style={{
                    margin: 0,
                    backgroundColor: BACKGROUND,
                    color: FOREGROUND,
                    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
                }}
            >
                <Container style={{ maxWidth: 440, padding: "40px 16px" }}>
                    <Text style={{ margin: "0 0 20px", fontSize: 28, fontWeight: 800, textAlign: "center" }}>
                        Study<span style={{ color: PRIMARY }}>Fast</span>
                    </Text>

                    <Section
                        style={{
                            padding: 28,
                            backgroundColor: SURFACE,
                            border: `1px solid ${BORDER}`,
                            borderRadius: 16
                        }}
                    >
                        <Heading as="h1" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
                            {`${count} flashcards are due`}
                        </Heading>

                        <Text style={{ margin: "12px 0 24px", fontSize: 15, lineHeight: "24px", color: ACCENT }}>
                            {`Reviewing them now, just as you're about to forget, is what makes them stick. It takes about ${minutes} min.`}
                        </Text>

                        <Button
                            href={reviewUrl}
                            style={{
                                display: "block",
                                padding: "14px 0",
                                backgroundColor: PRIMARY,
                                color: "#ffffff",
                                borderRadius: 12,
                                fontSize: 16,
                                fontWeight: 700,
                                textAlign: "center"
                            }}
                        >
                            Start review
                        </Button>
                    </Section>

                    <Text style={{ margin: "20px 0 0", fontSize: 13, lineHeight: "20px", color: ACCENT, textAlign: "center" }}>
                        You turned on review reminders in your StudyFast account.{" "}
                        <Link href={unsubscribeUrl} style={{ color: ACCENT, textDecoration: "underline" }}>
                            Unsubscribe
                        </Link>
                    </Text>
                </Container>
            </Body>
        </Html>
    )
}
