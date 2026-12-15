// Says roughly when the next flashcard is due, such as "in 3 hours" or "tomorrow".
export function timeUntil(date: string) {
    const hours = Math.round((Date.parse(date) - Date.now()) / (60 * 60 * 1000))

    if (hours < 1) {
        return "in under an hour"
    }

    if (hours < 24) {
        return hours == 1 ? "in 1 hour" : `in ${hours} hours`
    }

    const days = Math.round(hours / 24)

    return days == 1 ? "tomorrow" : `in ${days} days`
}
