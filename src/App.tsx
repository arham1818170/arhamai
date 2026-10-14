import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

type Message = { id: string; role: "user" | "assistant"; content: string; time: string; demo?: boolean };
type Memory = { id: string; text: string; enabled: boolean; createdAt: string };
type Task = { id: string; text: string; done: boolean; createdAt: string };
type Page = "Chat" | "Memory" | "Tasks" | "Research" | "Settings";
type VoiceRecognition = { lang: string; interimResults: boolean; continuous: boolean; onresult: ((event: any) => void) | null; onerror: ((event: any) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void };
type VoiceWindow = Window & { SpeechRecognition?: new () => VoiceRecognition; webkitSpeechRecognition?: new () => VoiceRecognition };

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const stamp = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const readStore = <T,>(key: string, fallback: T): T => {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
};
const navItems: { page: Page; icon: string; note: string }[] = [
  { page: "Chat", icon: "✳", note: "Your conversation" },
  { page: "Memory", icon: "◈", note: "Saved context" },
  { page: "Tasks", icon: "▤", note: "Plans & to-dos" },
  { page: "Research", icon: "⌕", note: "Web research" },
  { page: "Settings", icon: "⚙", note: "Configuration" }
];

export default function App() {
  const [page, setPage] = useState<Page>("Chat");
  const [messages, setMessages] = useState<Message[]>(() => readStore("nova-messages", []));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "listening" | "thinking" | "speaking" | "error">("idle");
  const [error, setError] = useState("");
  const [memories, setMemories] = useState<Memory[]>(() => readStore("nova-memories", []));
  const [memoryDraft, setMemoryDraft] = useState("");
  const [tasks, setTasks] = useState<Task[]>(() => readStore("nova-tasks", []));
  const [taskDraft, setTaskDraft] = useState("");
  const [muted, setMuted] = useState(false);
  const [voiceText, setVoiceText] = useState("");
  const [providerConfigured, setProviderConfigured] = useState<boolean | null>(null);
  const [modelName] = useState("Configured by your Netlify environment");
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<VoiceRecognition | null>(null);

  useEffect(() => { localStorage.setItem("nova-messages", JSON.stringify(messages)); }, [messages]);
  useEffect(() => { localStorage.setItem("nova-memories", JSON.stringify(memories)); }, [memories]);
  useEffect(() => { localStorage.setItem("nova-tasks", JSON.stringify(tasks)); }, [tasks]);
  useEffect(() => {
    fetch("/.netlify/functions/chat", { method: "GET" })
      .then(r => r.json()).then(data => setProviderConfigured(Boolean(data.configured)))
      .catch(() => setProviderConfigured(false));
  }, []);

  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        clearChat();
        setPage("Chat");
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  const enabledMemories = useMemo(() => memories.filter(m => m.enabled).map(m => m.text), [memories]);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    setError("");
    const userMessage: Message = { id: uid(), role: "user", content, time: stamp() };
    setMessages(prev => [...prev, userMessage]);
    setInput("");
    setBusy(true);
    setStatus("thinking");
    try {
      const response = await fetch("/.netlify/functions/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          memories: enabledMemories,
          history: messages.slice(-10).map(({ role, content: text }) => ({ role, content: text }))
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The assistant service is unavailable.");
      if (typeof data.reply !== "string" || !data.reply.trim()) throw new Error("The server returned an empty reply.");
      setMessages(prev => [...prev, { id: uid(), role: "assistant", content: data.reply, time: stamp(), demo: false }]);
      setStatus("idle");
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Request failed.";
      const fallback = "NOVA's AI backend is not connected yet. Configure AI_API_KEY in your Netlify environment variables, then redeploy. Your message is still visible in this conversation.";
      setMessages(prev => [...prev, { id: uid(), role: "assistant", content: fallback, time: stamp(), demo: true }]);
      setError(reason);
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  function startListening() {
    setError("");
    if (busy) return;
    const W = window as VoiceWindow;
    const Speech = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!Speech) { setError("Speech recognition is not supported in this browser. You can type your message instead."); return; }
    try {
      const rec = new Speech();
      rec.lang = navigator.language || "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (event: any) => {
        let text = "";
        for (let i = event.resultIndex; i < event.results.length; i++) text += event.results[i][0].transcript;
        setVoiceText(text.trim());
      };
      rec.onerror = (event: any) => { setError(`Microphone error: ${event.error || "permission or recognition issue"}. You can type instead.`); setStatus("error"); };
      rec.onend = () => setStatus("idle");
      recognitionRef.current = rec;
      setVoiceText("");
      setStatus("listening");
      rec.start();
    } catch { setError("Could not start speech recognition. Check browser microphone permission."); setStatus("error"); }
  }

  function stopSpeaking() { window.speechSynthesis?.cancel(); if (status === "speaking") setStatus("idle"); }
  function speak(text: string) {
    if (muted || !("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onstart = () => setStatus("speaking");
    utterance.onend = () => setStatus("idle");
    utterance.onerror = () => setStatus("idle");
    window.speechSynthesis.speak(utterance);
  }
  function clearChat() {
    setMessages([]);
    setShowClearConfirm(false);
    setError("");
    stopSpeaking();
  }
  function addMemory(event: FormEvent) {
    event.preventDefault();
    const text = memoryDraft.trim();
    if (!text) return;
    setMemories(prev => [{ id: uid(), text, enabled: true, createdAt: stamp() }, ...prev]);
    setMemoryDraft("");
  }
  function addTask(event: FormEvent) {
    event.preventDefault();
    const text = taskDraft.trim();
    if (!text) return;
    setTasks(prev => [{ id: uid(), text, done: false, createdAt: stamp() }, ...prev]);
    setTaskDraft("");
  }
  function handleEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); }
  }
  const statusLabel = ({ idle: "Ready when you are", listening: "Listening · speak now", thinking: "Processing your request", speaking: "Speaking reply", error: "Needs attention" })[status];

  return <div className="app-shell" data-status={status}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><span>✳</span></div><div><strong>NOVA<span> AI</span></strong><small>PERSONAL ASSISTANT</small></div></div>
      <button className="new-chat" onClick={() => { clearChat(); setPage("Chat"); inputRef.current?.focus(); }}><span>＋</span> New conversation <kbd>⌘ K</kbd></button>
      <div className="nav-label">WORKSPACE</div>
      <nav>{navItems.map(item => <button key={item.page} className={`nav-item ${page === item.page ? "active" : ""}`} onClick={() => setPage(item.page)}><span className="nav-icon">{item.icon}</span><span>{item.page}</span>{item.page === "Tasks" && tasks.filter(t => !t.done).length > 0 && <span className="nav-count">{tasks.filter(t => !t.done).length}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="status-card"><span className={`status-dot ${providerConfigured ? "connected" : ""}`}></span><div><strong>{providerConfigured ? "AI backend detected" : "Setup required"}</strong><small>{providerConfigured ? "Checking configuration" : "No provider confirmed"}</small></div></div><div className="profile"><div className="avatar">N</div><div><strong>NOVA workspace</strong><small>Local browser session</small></div><button aria-label="Open settings" onClick={() => setPage("Settings")}>•••</button></div></div>
    </aside>

    <main className="main-panel">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><strong>{page}</strong></div><div className="topbar-right"><span className="privacy-pill"><span className="tiny-lock">◇</span> Private by default</span><button className="icon-button" title="Settings" onClick={() => setPage("Settings")}>⚙</button></div></header>
      {page === "Chat" && <section className="chat-page">
        <div className="chat-heading"><div className="eyebrow"><span className="eyebrow-line"></span> YOUR AI WORKSPACE</div><h1>Make space for <span>what matters.</span></h1><p>A thoughtful assistant for your ideas, plans, and everyday questions.</p></div>
        {messages.length === 0 ? <div className="welcome-area">
          <div className={`orb-wrap ${status}`} aria-label={`Assistant status: ${statusLabel}`}><div className="orb-halo"></div><div className="orb"><div className="orb-core"></div><i></i><b></b></div><div className="orb-ring ring-one"></div><div className="orb-ring ring-two"></div></div>
          <div className="status-line" aria-live="polite"><span className={`status-dot ${status === "idle" ? "connected" : ""}`}></span>{statusLabel}</div>
          <h2>Hey there. I'm NOVA.</h2><p className="welcome-copy">Your space to think out loud, get organized, and explore ideas.<br/>What would you like to work on?</p>
          <div className="suggestions"><button onClick={() => setInput("Help me plan my day")}> <span>◷</span><div><strong>Plan my day</strong><small>Turn priorities into a plan</small></div><span className="suggestion-arrow">↗</span></button><button onClick={() => setInput("Help me understand a difficult topic")}> <span>⌘</span><div><strong>Learn something</strong><small>Break a topic into steps</small></div><span className="suggestion-arrow">↗</span></button><button onClick={() => setInput("Help me brainstorm ideas for a project")}> <span>✧</span><div><strong>Explore an idea</strong><small>Start with a blank page</small></div><span className="suggestion-arrow">↗</span></button></div>
        </div> : <div className="conversation" aria-live="polite">
          {messages.map(m => <article className={`message ${m.role}`} key={m.id}><div className="message-avatar">{m.role === "user" ? "Y" : "✳"}</div><div className="message-body"><div className="message-meta"><strong>{m.role === "user" ? "You" : "NOVA"}</strong><time>{m.time}</time>{m.demo && <span className="demo-tag">Setup notice</span>}</div><p>{m.content}</p>{m.role === "assistant" && !m.demo && <div className="message-actions"><button onClick={() => { void navigator.clipboard?.writeText(m.content); }}>Copy</button><button onClick={() => speak(m.content)}>▶ Listen</button></div>}</div></article>)}
          <div className="chat-end-note">End-to-end provider security depends on your configured AI service.</div>
        </div>}
        <div className="composer-area">
          {error && <div className="inline-error"><span>!</span><div><strong>Something needs attention</strong><small>{error}</small></div><button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          {voiceText && <div className="voice-review"><div><span className="mic-mini">◉</span><strong>Review recognized speech</strong></div><p>{voiceText}</p><div><button className="text-button" onClick={() => setVoiceText("")}>Discard</button><button className="small-primary" onClick={() => { setInput(voiceText); setVoiceText(""); inputRef.current?.focus(); }}>Use text</button><button className="small-primary" onClick={() => { setInput(voiceText); setVoiceText(""); window.setTimeout(() => void sendMessage(), 0); }}>Send it ↗</button></div></div>}
          <form className="composer" onSubmit={sendMessage}><button type="button" className={`mic-button ${status === "listening" ? "listening" : ""}`} title="Speak a message" aria-label="Start speech recognition" onClick={() => status === "listening" ? recognitionRef.current?.stop() : startListening()}>{status === "listening" ? "■" : "♩"}</button><input ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={handleEnter} placeholder="Message NOVA anything..." aria-label="Message NOVA" maxLength={8000}/><button type="button" className="composer-tool" title={muted ? "Unmute voice" : "Mute voice"} onClick={() => { setMuted(!muted); if (!muted) stopSpeaking(); }}> {muted ? "◌" : "◖"} </button><button type="submit" className="send-button" disabled={!input.trim() || busy} aria-label="Send message">{busy ? <span className="spinner"></span> : "↑"}</button></form>
          <div className="composer-footer"><span><kbd>↵</kbd> to send <span className="footer-dot">·</span> <kbd>⇧ ↵</kbd> for a new line</span><span className="ai-disclosure">Voice output uses your browser's AI-assisted speech synthesis.</span><button onClick={() => setShowClearConfirm(true)} className="clear-button">Clear chat</button></div>
          {showClearConfirm && <div className="confirm-row"><span>Clear this conversation from this browser?</span><button onClick={() => setShowClearConfirm(false)}>Cancel</button><button className="danger-button" onClick={clearChat}>Clear conversation</button></div>}
        </div>
      </section>}

      {page === "Memory" && <section className="content-page"><div className="page-eyebrow">PERSONAL CONTEXT</div><h1>Your <span>memory.</span></h1><p className="page-lede">Choose what NOVA can use as context in future conversations.</p><div className="warning-banner"><span>◇</span><div><strong>Stored in this browser only</strong><p>These non-sensitive notes use local storage on this device. They are not synced to an account and are not secure cloud storage.</p></div></div><form className="add-row" onSubmit={addMemory}><input value={memoryDraft} onChange={e => setMemoryDraft(e.target.value)} placeholder="Add a preference, goal, or useful note…" maxLength={1000}/><button className="primary-button" disabled={!memoryDraft.trim()}>＋ Save memory</button></form><div className="section-heading"><h2>Saved memories <span>{memories.length}</span></h2><p>Toggle whether each note is included in future AI requests.</p></div>{memories.length === 0 ? <div className="empty-card"><div className="empty-icon">◈</div><strong>No memories saved yet</strong><p>Add a note above. Only save information you are comfortable keeping in this browser.</p></div> : <div className="memory-list">{memories.map(m => <MemoryCard key={m.id} memory={m} onToggle={() => setMemories(prev => prev.map(x => x.id === m.id ? {...x, enabled: !x.enabled} : x))} onEdit={(text) => setMemories(prev => prev.map(x => x.id === m.id ? {...x, text} : x))} onDelete={() => setMemories(prev => prev.filter(x => x.id !== m.id))}/>)}</div>}<button className="danger-outline" disabled={!memories.length} onClick={() => { if (confirm("Delete all saved memories from this browser?")) setMemories([]); }}>Clear all memories</button></section>}

      {page === "Tasks" && <section className="content-page"><div className="page-eyebrow">STAY ON TRACK</div><h1>Small steps, <span>big momentum.</span></h1><p className="page-lede">Keep your plans and to-dos in one calm place.</p><form className="add-row" onSubmit={addTask}><input value={taskDraft} onChange={e => setTaskDraft(e.target.value)} placeholder="Add a task or study goal…" maxLength={500}/><button className="primary-button" disabled={!taskDraft.trim()}>＋ Add task</button></form><div className="task-stats"><div><small>ALL TASKS</small><strong>{tasks.length}</strong></div><div><small>COMPLETED</small><strong>{tasks.filter(t => t.done).length}</strong></div><div><small>TO DO</small><strong>{tasks.filter(t => !t.done).length}</strong></div></div><div className="section-heading"><h2>Your list</h2><p>Saved locally in this browser.</p></div>{tasks.length === 0 ? <div className="empty-card"><div className="empty-icon">▤</div><strong>Your next step starts here</strong><p>Add a task above to get your list going.</p></div> : <div className="task-list">{tasks.map(t => <div className={`task-item ${t.done ? "done" : ""}`} key={t.id}><button className={`task-check ${t.done ? "checked" : ""}`} aria-label={t.done ? "Mark incomplete" : "Mark complete"} onClick={() => setTasks(prev => prev.map(x => x.id === t.id ? {...x, done: !x.done} : x))}>{t.done ? "✓" : ""}</button><span>{t.text}</span><time>{t.createdAt}</time><button className="delete-button" aria-label="Delete task" onClick={() => setTasks(prev => prev.filter(x => x.id !== t.id))}>×</button></div>)}</div>}</section>}

      {page === "Research" && <section className="content-page"><div className="page-eyebrow">EXPLORE WITH CONTEXT</div><h1>Curiosity, <span>meet clarity.</span></h1><p className="page-lede">Research with sources you can check—not guesses dressed up as facts.</p><div className="research-card"><div className="research-icon">⌕</div><div><span className="unavailable-pill">NOT CONFIGURED</span><h2>Live web research is not connected</h2><p>NOVA will not claim to have searched the web until a real search provider is configured. No search results or source links are fabricated here.</p><button className="primary-button" onClick={() => setPage("Settings")}>View setup options ↗</button></div></div><div className="research-footnote"><span>◇</span> When configured, research results should include direct source links and retrieval status.</div></section>}

      {page === "Settings" && <section className="content-page"><div className="page-eyebrow">YOUR WORKSPACE</div><h1>Simple, <span>by design.</span></h1><p className="page-lede">Understand what is connected and where your information lives.</p><div className="settings-grid"><div className="setting-card"><div className="setting-top"><span className="setting-icon">✳</span><span className={`connection-badge ${providerConfigured ? "ok" : ""}`}>{providerConfigured ? "Endpoint responds" : "Not configured"}</span></div><h2>AI provider</h2><p>The browser checks whether the Netlify chat function is reachable. This does not guarantee that a model key is valid until a chat request succeeds.</p><div className="setting-detail"><span>Secret variable</span><code>AI_API_KEY</code></div><div className="setting-detail"><span>Model variable</span><code>AI_MODEL</code></div><div className="setting-detail"><span>Model details</span><small>{modelName}</small></div></div><div className="setting-card"><div className="setting-top"><span className="setting-icon">◖</span><span className="connection-badge">Browser feature</span></div><h2>Voice</h2><p>Speech recognition depends on browser support and permission. Spoken replies use browser speech synthesis in this starter version.</p><div className="setting-detail"><span>Speech output</span><code>Browser-based</code></div><div className="setting-detail"><span>Microphone</span><code>On demand only</code></div></div><div className="setting-card"><div className="setting-top"><span className="setting-icon">◈</span><span className="connection-badge">Local only</span></div><h2>Memory & tasks</h2><p>Chat history, memories, and tasks are stored in this browser's local storage. They are not encrypted or synced to a user account.</p><button className="danger-outline" onClick={() => { if (confirm("Clear all NOVA browser data: chat, memories, and tasks?")) { clearChat(); setMemories([]); setTasks([]); } }}>Clear all local data</button></div><div className="setting-card"><div className="setting-top"><span className="setting-icon">⌕</span><span className="connection-badge">Optional</span></div><h2>Live research</h2><p>A real search API and server-side integration are required before live web results can be displayed.</p><button className="secondary-button" onClick={() => setPage("Research")}>Research status ↗</button></div></div><div className="setup-note"><strong>Netlify setup checklist</strong><ol><li>Open your Netlify site's environment variable settings.</li><li>Add <code>AI_API_KEY</code> as a server-side Function variable.</li><li>Optionally set <code>AI_BASE_URL</code> and <code>AI_MODEL</code> for your chosen compatible provider.</li><li>Redeploy the site. Never put private keys in frontend code or any <code>VITE_</code> variable.</li></ol><p>AI provider and speech API usage may incur charges. Check provider pricing and spending controls before enabling them.</p></div></section>}

      <footer className="app-footer"><span>✳ NOVA AI</span><span>Built for focus, designed for calm.</span><span>Demo-ready workspace</span></footer>
    </main>
  </div>;
}

function MemoryCard({ memory, onToggle, onEdit, onDelete }: { memory: Memory; onToggle: () => void; onEdit: (text: string) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memory.text);
  return <div className="memory-item"><div className="memory-symbol">◈</div><div className="memory-content">{editing ? <form onSubmit={e => { e.preventDefault(); if (draft.trim()) onEdit(draft.trim()); setEditing(false); }}><input value={draft} onChange={e => setDraft(e.target.value)} autoFocus/><button className="text-button">Save</button><button type="button" className="text-button" onClick={() => { setDraft(memory.text); setEditing(false); }}>Cancel</button></form> : <p>{memory.text}</p>}<small>Saved {memory.createdAt}</small></div><label className="toggle"><input type="checkbox" checked={memory.enabled} onChange={onToggle}/><span></span><small>{memory.enabled ? "Included" : "Excluded"}</small></label><button className="text-button" onClick={() => setEditing(!editing)}>{editing ? "Close" : "Edit"}</button><button className="delete-button" onClick={onDelete} aria-label="Delete memory">×</button></div>;
}