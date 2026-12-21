"use client"

import Link from "next/link"
import Title from "@/components/title"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { validatePassword, validateEmail } from "@/lib/credential_validation"

//

export default function ForgotPassword() {
  const router = useRouter()

  const [email, setEmail] = useState("")
  const [emailError, setEmailError] = useState("")
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const canSendCode = emailError == "" && email.length > 0 && email.length <= 320
  const canReset = code.length == 8 && validatePassword(password) == "" && password.length >= 5

  async function sendCode(event: React.SubmitEvent) {
    event.preventDefault()
    setLoading(true)

    try {
      const response = await fetch(
        `/api/auth/forgot-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email,
          }),
        }
      )

      if (response.ok) {
        setCodeSent(true)
      }
      else if (response.status == 429) {
        setEmailError("Too many attempts. Try again in a minute.")
      }
      else {
        setEmailError("A server error occured.")
      }
    }
    catch {
      setEmailError("A server error occured.")
    }

    setLoading(false)
  }


  async function resetPassword(event: React.SubmitEvent) {
    event.preventDefault()
    setLoading(true)

    try {
      const response = await fetch(
        `/api/auth/reset-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            code,
            password,
          }),
        }
      )

      if (response.ok) {
        router.push("/home")
        return
      }
      else if (response.status == 409) {
        const data = await response.json()

        setCode("")
        setError(data.detail)
      }
      else if (response.status == 429) {
        setError("Too many attempts. Try again in a minute.")
      }
      else {
        setError("A server error occured.")
      }
    }
    catch {
      setError("A server error occured.")
    }

    setLoading(false)
  }


  function updateEmail(event: React.ChangeEvent<HTMLInputElement>) {
    const newEmail = event.target.value
    setEmail(newEmail)
    setEmailError(validateEmail(newEmail))
  }


  function updatePassword(event: React.ChangeEvent<HTMLInputElement>) {
    const newPassword = event.target.value
    setPassword(newPassword)
    setError(validatePassword(newPassword))
  }


  function updateCode(event: React.ChangeEvent<HTMLInputElement>) {
    setCode(event.target.value.trim().toUpperCase())
    setError("")
  }


  if (codeSent) {
    return (
      <>
        <div className="flex flex-col md:flex-row justify-center items-center gap-10 md:gap-16 w-full min-h-screen p-6">
          <Title />

          <form
            className="card flex flex-col gap-3 w-full max-w-sm p-7"
            onSubmit={resetPassword}
          >
              <h2 className="text-2xl font-extrabold mb-1">
                Check your email
              </h2>

              <p className="text-sm text-accent break-words">
                If {email} has a StudyFast account, we sent it a code.
              </p>

              <div className="flex flex-col gap-1.5 group">
                  <label
                    htmlFor="code"
                    className="text-sm font-bold text-accent group-focus-within:text-primary transition-colors"
                  >
                      Code
                  </label>

                  <input
                      id="code"
                      type="text"
                      autoComplete="one-time-code"
                      maxLength={8}
                      required
                      autoFocus
                      value={code}
                      onChange={updateCode}
                      className="input"
                  />
              </div>

              <div className="flex flex-col gap-1.5 group">
                  <label
                    htmlFor="password"
                    className="text-sm font-bold text-accent group-focus-within:text-primary transition-colors"
                  >
                      New password
                  </label>

                  <input
                      id="password"
                      type="password"
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={updatePassword}
                      className={`input ${error != "" ? "input-error" : ""}`}
                  />

                  <p className="text-xs text-danger min-h-4">
                    {error}
                  </p>
              </div>

              <button
                type="submit"
                className="btn btn-primary w-full"
                disabled={!canReset || loading}
              >
                  {loading ? "Resetting..." : "Reset password"}
              </button>

              <button
                type="button"
                className="btn btn-ghost w-full"
                onClick={() => setCodeSent(false)}
              >
                  Back
              </button>
          </form>
        </div>
      </>
    )
  }


  return (
    <>
      <div className="flex flex-col md:flex-row justify-center items-center gap-10 md:gap-16 w-full min-h-screen p-6">
        <Title />

        <form
          className="card flex flex-col gap-3 w-full max-w-sm p-7"
          onSubmit={sendCode}
        >
            <h2 className="text-2xl font-extrabold mb-1">
              Reset your password
            </h2>

            <div className="flex flex-col gap-1.5 group">
                <label
                  htmlFor="email"
                  className="text-sm font-bold text-accent group-focus-within:text-primary transition-colors"
                >
                    Email
                </label>

                <input
                    id="email"
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={updateEmail}
                    className={`input ${emailError != "" ? "input-error" : ""}`}
                />

                <p className="text-xs text-danger min-h-4">
                  {emailError}
                </p>
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full"
              disabled={!canSendCode || loading}
            >
                {loading ? "Sending..." : "Send code"}
            </button>

            <p className="text-sm text-center text-accent mt-2">
              Remembered it?{" "}
              <Link href="/login" className="font-bold text-primary hover:underline">
                Login
              </Link>
            </p>
        </form>
      </div>
    </>
  )
}
