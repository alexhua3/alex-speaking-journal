import { useEffect, useMemo, useRef, useState } from "react";
import { writeClipboard } from "./clipboard";
import { getEntries, migrateLegacyEntries, putEntry, removeEntry } from "./db";
import { createSpeechRecognition, joinTranscript } from "./speechRecognition";

const EMPTY_ENTRY = {
  title: "",
  originalTranscript: "",
  naturalVersion: "",
  usefulExpressions: "",
  errorNotes: "",
  shadowingScript: "",
  personalNotes: "",
};

function formatLegacyExpressions(expressions) {
  if (!Array.isArray(expressions)) return expressions || "";
  return expressions
    .map(
      (item, index) =>
        `${index + 1}. ${item.expression}\n中文：${item.chineseMeaning}\n例句：${item.exampleFromVersion || item.extraExample}`,
    )
    .join("\n\n");
}

function formatLegacyNotes(notes) {
  if (!Array.isArray(notes)) return notes || "";
  return notes
    .map(
      (note) =>
        `[${note.category}]\n${note.original} → ${note.suggestion}\n${note.explanationChinese}`,
    )
    .join("\n\n");
}

export function normalizeEntry(entry = {}) {
  return {
    ...EMPTY_ENTRY,
    ...entry,
    usefulExpressions: formatLegacyExpressions(entry.usefulExpressions),
    errorNotes: formatLegacyNotes(entry.errorNotes),
    personalNotes: entry.personalNotes || "",
  };
}

function formatDate(date) {
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function safeFileName(title) {
  return (title || "speaking-journal")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "speaking-journal";
}

function Section({ id, eyebrow, title, description, children }) {
  return (
    <section className="card" id={id}>
      <div className="section-heading">
        <span>{eyebrow}</span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}

function JournalField({ id, label, value, onChange, placeholder, rows = 7 }) {
  return (
    <label className="journal-field" htmlFor={id}>
      <span>{label}</span>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        rows={rows}
      />
    </label>
  );
}

function ReadableBlock({ title, value, accent = false }) {
  return (
    <section className={`readable-block ${accent ? "accent" : ""}`}>
      <h3>{title}</h3>
      <p>{value || "Nothing added yet."}</p>
    </section>
  );
}

function ReviewMode({ entry, audioUrl, onClose, onCopy }) {
  return (
    <div className="review-overlay" role="dialog" aria-modal="true" aria-label="Review and Shadowing Mode">
      <div className="review-shell">
        <header className="review-header">
          <div>
            <span>Review / Shadowing Mode</span>
            <h2>{entry.title}</h2>
          </div>
          <button className="close-button" onClick={onClose}>Close</button>
        </header>

        {audioUrl ? (
          <audio className="review-audio" controls src={audioUrl} />
        ) : (
          <p className="review-empty">No audio was saved with this entry.</p>
        )}

        <ReadableBlock title="Natural American English" value={entry.naturalVersion} accent />
        <ReadableBlock title="Useful Expressions" value={entry.usefulExpressions} />
        <ReadableBlock title="Shadowing Script" value={entry.shadowingScript} accent />

        <div className="review-actions">
          <button onClick={() => onCopy(entry.shadowingScript, "Shadowing script")}>
            Copy Shadowing Script
          </button>
          <button onClick={() => onCopy(entry.usefulExpressions, "Useful expressions")}>
            Copy Useful Expressions
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [draft, setDraft] = useState(EMPTY_ENTRY);
  const [editingId, setEditingId] = useState(null);
  const [audioBlob, setAudioBlob] = useState(null);
  const [audioName, setAudioName] = useState("");
  const [audioPreview, setAudioPreview] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recognitionStatus, setRecognitionStatus] = useState("idle");
  const [recognitionMessage, setRecognitionMessage] = useState("");
  const [promptCopyStatus, setPromptCopyStatus] = useState("");
  const [promptCopyError, setPromptCopyError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [audioUrls, setAudioUrls] = useState({});
  const [search, setSearch] = useState("");
  const [reviewEntry, setReviewEntry] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const draftAudioUrlRef = useRef("");
  const recognitionRef = useRef(null);
  const recognitionShouldRunRef = useRef(false);
  const recognitionRestartTimerRef = useRef(null);
  const transcriptBeforeRecordingRef = useRef("");
  const finalRecognizedTranscriptRef = useRef("");

  useEffect(() => {
    loadHistory();
    return () => {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      recognitionShouldRunRef.current = false;
      recognitionRef.current?.abort();
      window.clearTimeout(recognitionRestartTimerRef.current);
      if (draftAudioUrlRef.current) URL.revokeObjectURL(draftAudioUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return undefined;
    const timer = window.setInterval(() => setElapsed((time) => time + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(
    () => () => {
      Object.values(audioUrls).forEach((url) => URL.revokeObjectURL(url));
    },
    [audioUrls],
  );

  async function loadHistory() {
    setIsLoading(true);
    try {
      await migrateLegacyEntries(normalizeEntry);
      const entries = (await getEntries()).map(normalizeEntry);
      const nextUrls = {};
      entries.forEach((entry) => {
        if (entry.audioBlob) nextUrls[entry.id] = URL.createObjectURL(entry.audioBlob);
      });
      setHistory(entries);
      setAudioUrls(nextUrls);
    } catch {
      setError("Your browser could not open the journal library.");
    } finally {
      setIsLoading(false);
    }
  }

  function updateField(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    setMessage("");
  }

  function setDraftAudio(blob, name) {
    if (draftAudioUrlRef.current) URL.revokeObjectURL(draftAudioUrlRef.current);
    const nextUrl = blob ? URL.createObjectURL(blob) : "";
    draftAudioUrlRef.current = nextUrl;
    setAudioBlob(blob);
    setAudioName(name || "");
    setAudioPreview(nextUrl);
    setError("");
    setMessage("");
  }

  function updateRecognizedTranscript(interimTranscript = "") {
    const transcript = joinTranscript(
      transcriptBeforeRecordingRef.current,
      finalRecognizedTranscriptRef.current,
      interimTranscript,
    );
    setDraft((current) => ({ ...current, originalTranscript: transcript }));
  }

  function stopSpeechRecognition() {
    recognitionShouldRunRef.current = false;
    window.clearTimeout(recognitionRestartTimerRef.current);
    const recognition = recognitionRef.current;
    recognitionRef.current = null;

    if (recognition) {
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        recognition.abort();
      }
    }

    setRecognitionStatus((current) =>
      current === "unavailable" || current === "error" ? current : "complete",
    );
  }

  function startSpeechRecognition(isRestart = false) {
    const recognition = createSpeechRecognition();
    if (!recognition) {
      setRecognitionStatus("unavailable");
      setRecognitionMessage(
        "Speech recognition is not supported in this browser. You can still record audio and type the transcript manually.",
      );
      return;
    }

    recognitionRef.current = recognition;
    recognitionShouldRunRef.current = true;
    if (!isRestart) {
      transcriptBeforeRecordingRef.current = draft.originalTranscript.trim();
      finalRecognizedTranscriptRef.current = "";
    }

    recognition.onstart = () => {
      setRecognitionStatus("listening");
      setRecognitionMessage("Listening and creating your transcript...");
    };

    recognition.onresult = (event) => {
      let interimTranscript = "";

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const text = event.results[index][0]?.transcript || "";
        if (event.results[index].isFinal) {
          finalRecognizedTranscriptRef.current = joinTranscript(
            finalRecognizedTranscriptRef.current,
            text,
          );
        } else {
          interimTranscript = joinTranscript(interimTranscript, text);
        }
      }

      updateRecognizedTranscript(interimTranscript);
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;

      recognitionShouldRunRef.current = false;
      setRecognitionStatus("error");
      const permissionError =
        event.error === "not-allowed" || event.error === "service-not-allowed";
      setRecognitionMessage(
        permissionError
          ? "Speech recognition permission was not allowed. Your audio is still recording normally."
          : "Live transcription stopped, but your audio is still recording normally.",
      );
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      if (!recognitionShouldRunRef.current) return;

      recognitionRestartTimerRef.current = window.setTimeout(() => {
        if (recognitionShouldRunRef.current) startSpeechRecognition(true);
      }, 250);
    };

    try {
      recognition.start();
    } catch {
      recognitionShouldRunRef.current = false;
      recognitionRef.current = null;
      setRecognitionStatus("error");
      setRecognitionMessage(
        "Live transcription could not start. Your audio will still be recorded and saved.",
      );
    }
  }

  async function startRecording() {
    setError("");
    setMessage("");
    setRecognitionStatus("starting");
    setRecognitionMessage("Starting microphone and live transcription...");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setRecognitionStatus("unavailable");
      setRecognitionMessage(
        "Audio recording is not available in this browser. You can still upload an audio file and type your transcript.",
      );
      setError("Audio recording is not supported in this browser. Please upload a file.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supportedTypes = [
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
      ];
      const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported(type)) || "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      setElapsed(0);

      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const recordedType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: recordedType });
        const extension = recordedType.includes("mp4") ? "m4a" : "webm";
        setDraftAudio(blob, `alex-journal-${Date.now()}.${extension}`);
        stream.getTracks().forEach((track) => track.stop());
      };

      recorder.start();
      setIsRecording(true);
      startSpeechRecognition();
    } catch {
      recognitionShouldRunRef.current = false;
      setRecognitionStatus("idle");
      setRecognitionMessage("");
      setError("Microphone access was not allowed. Please allow it or upload an audio file.");
    }
  }

  function stopRecording() {
    stopSpeechRecognition();
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
    updateRecognizedTranscript();
  }

  function newEntry() {
    setDraft(EMPTY_ENTRY);
    setEditingId(null);
    setDraftAudio(null, "");
    setRecognitionStatus("idle");
    setRecognitionMessage("");
    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function buildChatGptPrompt() {
    const transcript = draft.originalTranscript.trim() || "[insert the Original Transcript field here]";
    return `Please help me improve my spoken English journal.

Please do the following:

1. Rewrite my original transcript into natural, authentic American spoken English.
2. Keep the meaning the same.
3. Make it sound casual and suitable for daily conversation.
4. Extract 5-10 useful expressions.
   For each expression, include:
   - expression
   - Chinese meaning
   - example sentence
5. Explain my main grammar, word choice, and sentence structure mistakes in Chinese.
6. Create a smooth 45-90 second shadowing script that I can read aloud and memorize.

Here is my original transcript:

${transcript}`;
  }

  function copyWithSelectionFallback(text) {
    const textarea = document.createElement("textarea");
    const activeElement = document.activeElement;
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand("copy");
    textarea.remove();
    activeElement?.focus?.();
    return copied;
  }

  async function writeToClipboard(text) {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      return writeClipboard(text);
    }

    const copied = copyWithSelectionFallback(text);
    if (!copied) return false;
    return true;
  }

  async function copyText(text, label) {
    if (!text?.trim()) {
      setError(`${label} is empty.`);
      return false;
    }

    try {
      const copied = await writeToClipboard(text);
      if (!copied) throw new Error("Clipboard copy failed.");

      setMessage(`${label} copied.`);
      setError("");
      return true;
    } catch {
      setError("Could not copy automatically. Please allow clipboard access and try again.");
      return false;
    }
  }

  async function copyPrompt() {
    setPromptCopyStatus("");
    setPromptCopyError("");
    const prompt = buildChatGptPrompt();

    console.log("Copy Prompt for ChatGPT content:\n", prompt);
    window.alert(prompt.slice(0, 100));

    try {
      if (!prompt.trim()) throw new Error("The prompt is empty.");
      const copied = await writeToClipboard(prompt);
      if (!copied) throw new Error("Clipboard copy failed.");
      setPromptCopyStatus("Prompt copied to clipboard.");
      setMessage("Prompt copied to clipboard.");
      setError("");
    } catch {
      const copyError =
        "Could not copy the prompt. Please allow clipboard access and try again.";
      setPromptCopyError(copyError);
      setError(copyError);
    }
  }

  async function saveEntry() {
    const hasText = Object.values(draft).some((value) => value.trim());
    if (!hasText && !audioBlob) {
      setError("Add a recording or write something before saving.");
      return;
    }

    const now = new Date().toISOString();
    const existing = history.find((item) => item.id === editingId);
    const entry = {
      ...draft,
      id: editingId || crypto.randomUUID(),
      date: existing?.date || now,
      updatedAt: now,
      title: draft.title.trim() || `Speaking Journal ${formatDate(now)}`,
      audioBlob: audioBlob || existing?.audioBlob || null,
      audioName: audioName || existing?.audioName || "",
    };

    try {
      await putEntry(entry);
      await loadHistory();
      setEditingId(entry.id);
      setDraft(normalizeEntry(entry));
      setAudioBlob(entry.audioBlob);
      setAudioName(entry.audioName);
      setMessage("Entry saved successfully in your private browser library.");
      setError("");
    } catch {
      setError("The entry could not be saved. Check browser storage and try again.");
    }
  }

  function openHistoryItem(entry) {
    setDraft(normalizeEntry(entry));
    setEditingId(entry.id);
    setAudioBlob(entry.audioBlob || null);
    setAudioName(entry.audioName || "");
    if (draftAudioUrlRef.current) URL.revokeObjectURL(draftAudioUrlRef.current);
    draftAudioUrlRef.current = "";
    setAudioPreview(audioUrls[entry.id] || "");
    setError("");
    setMessage("Entry loaded for editing.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteHistoryItem(id) {
    try {
      await removeEntry(id);
      if (editingId === id) newEntry();
      if (reviewEntry?.id === id) setReviewEntry(null);
      await loadHistory();
      setMessage("Entry deleted.");
    } catch {
      setError("The entry could not be deleted.");
    }
  }

  function exportEntry(entry) {
    const content = `Alex Speaking Journal
Date: ${formatDate(entry.date)}
Title: ${entry.title}

ORIGINAL TRANSCRIPT
${entry.originalTranscript}

NATURAL AMERICAN ENGLISH VERSION
${entry.naturalVersion}

USEFUL EXPRESSIONS
${entry.usefulExpressions}

ERROR NOTES
${entry.errorNotes}

SHADOWING SCRIPT
${entry.shadowingScript}

PERSONAL NOTES
${entry.personalNotes}
`;
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeFileName(entry.title)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Text file exported.");
  }

  const filteredHistory = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return history;
    return history.filter((entry) =>
      [
        entry.title,
        entry.usefulExpressions,
        entry.shadowingScript,
        formatDate(entry.date),
        new Date(entry.date).toLocaleDateString(),
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [history, search]);

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="brand-row">
          <div className="brand-mark">A</div>
          <span className="local-badge">Private · Local · Free</span>
        </div>
        <p className="kicker">Daily speaking practice</p>
        <h1>Alex Speaking Journal</h1>
        <p className="hero-copy">
          Record your real life, improve it with ChatGPT when you choose, and build a personal shadowing library.
        </p>
        <p className="mobile-note">
          Record on your phone. Improve with ChatGPT later. Save and review anytime.
        </p>
      </header>

      <main>
        <Section
          id="record"
          eyebrow="Step 01"
          title="Record / Upload"
          description="Record on your phone or computer. Your original audio stays in this browser."
        >
          <div className={`recorder-panel ${isRecording ? "is-recording" : ""}`}>
            <div className="recording-status">
              <span className="record-dot" />
              <div>
                <strong>
                  {isRecording ? "Recording now" : audioPreview ? "Audio ready" : "Ready when you are"}
                </strong>
                <p>
                  {isRecording
                    ? `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`
                    : audioName || "Talk naturally about your day."}
                </p>
              </div>
            </div>

            <div className="record-actions">
              <button
                className={`record-button ${isRecording ? "stop" : ""}`}
                onClick={isRecording ? stopRecording : startRecording}
              >
                <span>{isRecording ? "■" : "●"}</span>
                {isRecording ? "Stop recording" : "Start recording"}
              </button>
              <label className="upload-button">
                Upload audio
                <input
                  type="file"
                  accept="audio/*"
                  disabled={isRecording}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) setDraftAudio(file, file.name);
                  }}
                />
              </label>
            </div>

            {audioPreview && !isRecording && (
              <audio className="source-audio" controls src={audioPreview} />
            )}
          </div>
          {recognitionMessage && (
            <div
              className={`recognition-message ${recognitionStatus}`}
              role={recognitionStatus === "error" ? "alert" : "status"}
            >
              <span className="recognition-indicator" />
              {recognitionMessage}
            </div>
          )}
        </Section>

        <Section
          id="journal"
          eyebrow="Step 02"
          title="Write Your Journal"
          description="Type your transcript, copy the coaching prompt, then paste ChatGPT's results into the matching fields."
        >
          <label className="title-field" htmlFor="entry-title">
            <span>Entry title</span>
            <input
              id="entry-title"
              value={draft.title}
              onChange={(event) => updateField("title", event.target.value)}
              placeholder="For example: A busy Monday"
            />
          </label>

          <div className="journal-fields">
            <JournalField
              id="original-transcript"
              label="Original Transcript"
              value={draft.originalTranscript}
              onChange={(value) => updateField("originalTranscript", value)}
              placeholder="Listen to your recording and type what you said..."
            />
            <button className="prompt-button" onClick={copyPrompt}>
              Copy Prompt for ChatGPT
            </button>
            {promptCopyStatus && (
              <div className="inline-copy-message success" role="status">
                {promptCopyStatus}
              </div>
            )}
            {promptCopyError && (
              <div className="inline-copy-message error" role="alert">
                {promptCopyError}
              </div>
            )}
            <JournalField
              id="natural-version"
              label="Natural American English Version"
              value={draft.naturalVersion}
              onChange={(value) => updateField("naturalVersion", value)}
              placeholder="Paste the improved natural version here..."
            />
            <JournalField
              id="useful-expressions"
              label="Useful Expressions"
              value={draft.usefulExpressions}
              onChange={(value) => updateField("usefulExpressions", value)}
              placeholder={"Example:\n1. call it a day — 今天就到这里\nExample: Let's call it a day."}
            />
            <JournalField
              id="error-notes"
              label="Error Notes"
              value={draft.errorNotes}
              onChange={(value) => updateField("errorNotes", value)}
              placeholder="Paste grammar, word choice, and sentence structure notes..."
            />
            <JournalField
              id="shadowing-script"
              label="Shadowing Script"
              value={draft.shadowingScript}
              onChange={(value) => updateField("shadowingScript", value)}
              placeholder="Paste a smooth 45-90 second script for reading aloud..."
              rows={9}
            />
            <JournalField
              id="personal-notes"
              label="Personal Notes"
              value={draft.personalNotes}
              onChange={(value) => updateField("personalNotes", value)}
              placeholder="Add reminders, pronunciation notes, or what to practice tomorrow..."
            />
          </div>
        </Section>

        <Section
          id="save"
          eyebrow="Step 03"
          title="Save Entry"
          description="Audio and text are stored together in IndexedDB inside this browser."
        >
          <div className="save-actions">
            <button className="primary-button" onClick={saveEntry}>
              {editingId ? "Update Entry" : "Save Entry"}
            </button>
            <button className="secondary-button" onClick={newEntry}>
              Start a New Entry
            </button>
          </div>
          {message && <div className="success-message" role="status">{message}</div>}
          {error && <div className="error-message" role="alert">{error}</div>}
        </Section>

        <Section
          id="history"
          eyebrow="Your Library"
          title="History"
          description="Search, review, copy, export, or edit any saved practice entry."
        >
          <label className="search-field" htmlFor="history-search">
            <span>Search entries</span>
            <input
              id="history-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, expressions, script, or date..."
            />
          </label>

          {isLoading ? (
            <p className="empty">Loading your journal library...</p>
          ) : filteredHistory.length ? (
            <div className="history-list">
              {filteredHistory.map((entry) => (
                <article className="history-card" key={entry.id}>
                  <header className="history-card-header">
                    <div>
                      <span>{formatDate(entry.date)}</span>
                      <h3>{entry.title || "Untitled entry"}</h3>
                    </div>
                    <button className="review-button" onClick={() => setReviewEntry(entry)}>
                      Review / Shadow
                    </button>
                  </header>

                  {audioUrls[entry.id] ? (
                    <audio className="history-audio" controls src={audioUrls[entry.id]} />
                  ) : (
                    <p className="no-audio">No audio saved.</p>
                  )}

                  <div className="history-content">
                    <ReadableBlock title="Original Transcript" value={entry.originalTranscript} />
                    <ReadableBlock title="Natural American English" value={entry.naturalVersion} accent />
                    <ReadableBlock title="Useful Expressions" value={entry.usefulExpressions} />
                    <ReadableBlock title="Shadowing Script" value={entry.shadowingScript} accent />
                    <ReadableBlock title="Personal Notes" value={entry.personalNotes} />
                  </div>

                  <div className="entry-actions">
                    <button onClick={() => openHistoryItem(entry)}>Edit Entry</button>
                    <button onClick={() => copyText(entry.shadowingScript, "Shadowing script")}>
                      Copy Shadowing Script
                    </button>
                    <button onClick={() => copyText(entry.usefulExpressions, "Useful expressions")}>
                      Copy Useful Expressions
                    </button>
                    <button onClick={() => exportEntry(entry)}>Export .txt</button>
                    <button className="danger-button" onClick={() => deleteHistoryItem(entry.id)}>
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty">
              {search ? "No entries match your search." : "Your saved speaking practice will appear here."}
            </p>
          )}
        </Section>
      </main>

      <footer>
        <strong>Alex Speaking Journal</strong>
        <span>No account. No API key. No paid service.</span>
      </footer>

      {reviewEntry && (
        <ReviewMode
          entry={reviewEntry}
          audioUrl={audioUrls[reviewEntry.id]}
          onClose={() => setReviewEntry(null)}
          onCopy={copyText}
        />
      )}
    </div>
  );
}
