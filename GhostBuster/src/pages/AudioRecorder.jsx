/**
 * "Record audio" for touchpoint notes: live speech-to-text in the browser (Web Speech API, works in
 * Chrome and Edge). Finished phrases are handed to onTranscript as they're recognized, so the note
 * fills in while you talk. Audio isn't uploaded or stored by GhostBuster.
 */
import React, { useEffect, useRef, useState } from "react"
import { Icon, cx } from "./ui"

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null

function mmss(s) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

export default function AudioRecorder({ onTranscript, className = "" }) {
  const [recording, setRecording] = useState(false)
  const [interim, setInterim] = useState("")
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState("")
  const recRef = useRef(null)
  const wantRef = useRef(false)
  const timerRef = useRef(null)
  const onTranscriptRef = useRef(onTranscript)
  onTranscriptRef.current = onTranscript

  useEffect(() => () => stop(), []) // eslint-disable-line react-hooks/exhaustive-deps

  function stop() {
    wantRef.current = false
    clearInterval(timerRef.current)
    try {
      recRef.current?.stop()
    } catch {
      /* already stopped */
    }
    recRef.current = null
    setRecording(false)
    setInterim("")
  }

  function start() {
    setError("")
    if (!Recognition) {
      setError("Audio recording works in Chrome or Edge. In this browser, type the note instead.")
      return
    }
    const rec = new Recognition()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = navigator.language || "en-US"
    rec.onresult = (e) => {
      let live = ""
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        const text = r[0]?.transcript || ""
        if (r.isFinal) {
          const clean = text.trim()
          if (clean) onTranscriptRef.current?.(clean)
        } else {
          live += text
        }
      }
      setInterim(live.trim())
    }
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setError("Microphone access was blocked. Allow it in your browser's site settings, then try again.")
        stop()
      } else if (e.error === "no-speech" || e.error === "aborted") {
        /* keep going; onend restarts */
      } else {
        setError("Recording stopped unexpectedly. Try again.")
        stop()
      }
    }
    // Chrome ends recognition after a pause; restart until the user presses Stop.
    rec.onend = () => {
      if (wantRef.current) {
        try {
          rec.start()
        } catch {
          stop()
        }
      }
    }
    recRef.current = rec
    wantRef.current = true
    try {
      rec.start()
    } catch {
      setError("Couldn't start recording. Try again.")
      return
    }
    setSeconds(0)
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000)
    setRecording(true)
  }

  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={recording ? stop : start}
          aria-pressed={recording}
          className={cx(
            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded border transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary",
            recording
              ? "bg-light-error-container border-light-error-container text-light-error"
              : "bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-lavender-soft hover:border-lavender-border"
          )}
        >
          <Icon name={recording ? "stop_circle" : "mic"} size={18} className={recording ? "" : "text-light-primary"} />
          <span className="text-label-md font-label">{recording ? "Stop Recording" : "Record Audio"}</span>
        </button>
        {recording && (
          <span className="inline-flex items-center gap-1.5 text-label-md font-label text-light-error tabular-nums">
            <span className="w-2 h-2 rounded-full bg-light-error animate-pulse" aria-hidden="true" />
            Listening · <span className="font-mono text-mono-sm">{mmss(seconds)}</span>
          </span>
        )}
      </div>
      {recording && interim && (
        <p className="text-body-sm font-body text-light-on-surface-variant italic">“{interim}”</p>
      )}
      {error && <p className="text-body-sm font-body text-light-error">{error}</p>}
      {!recording && !error && (
        <p className="text-label-sm font-label text-light-on-surface-variant">
          Speak your recap and it's transcribed into the note. Audio isn't saved.
        </p>
      )}
    </div>
  )
}
