import {
  AlertTriangle,
  Check,
  Loader2,
  MessageSquarePlus,
  Send,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api } from '../lib/api';
import type {
  ChatMessage,
  Conversation,
  PendingConfirmation,
  ToolTraceEntry,
} from '../lib/types';

interface AssistantViewProps {
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  onDataMutated?: () => void;
}

const SUGGESTED_PROMPTS = [
  'Create a task called Complete my Python assignment with High priority',
  'Show my pending tasks',
  'Schedule a meeting tomorrow at 10 AM for 1 hour',
  'Create a note about machine learning fundamentals',
  'Show my productivity this week',
  'Find my upcoming reminders',
];

export function AssistantView({
  initialPrompt,
  onConsumeInitialPrompt,
  onDataMutated,
}: AssistantViewProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [aiAvailable, setAiAvailable] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const consumedPromptRef = useRef<string | null>(null);

  useEffect(() => {
    loadConversations();
    api
      .request<{ aiAvailable: boolean }>('/api/assistant/status')
      .then((res) => setAiAvailable(res.aiAvailable))
      .catch(() => {});
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (initialPrompt && initialPrompt !== consumedPromptRef.current) {
      consumedPromptRef.current = initialPrompt;
      onConsumeInitialPrompt?.();
      sendMessage(initialPrompt, null);
    }
  }, [initialPrompt]);

  async function loadConversations() {
    try {
      const res = await api.request<{ conversations: Conversation[] }>('/api/assistant/conversations');
      setConversations(res.conversations);
      if (res.conversations.length > 0 && activeConvId === null) {
        selectConversation(res.conversations[0].id);
      }
    } catch {
      // ignore initial error
    }
  }

  async function selectConversation(id: number) {
    setActiveConvId(id);
    setError(null);
    try {
      const res = await api.request<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/assistant/conversations/${id}`
      );
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  }

  async function deleteConversation(id: number) {
    try {
      await api.request(`/api/assistant/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete conversation.');
    }
  }

  function startNewConversation() {
    setActiveConvId(null);
    setMessages([]);
    setError(null);
  }

  async function sendMessage(textToSend: string, targetConvId: number | null = activeConvId) {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    setError(null);
    setSending(true);
    setInput('');

    const optimisticUserMsg: ChatMessage = {
      id: Date.now(),
      conversation_id: targetConvId ?? 0,
      user_id: 0,
      role: 'user',
      content: trimmed,
      tool_calls_json: null,
      pending_confirmation_json: null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await api.request<{
        conversationId: number;
        reply: string;
        toolTrace: ToolTraceEntry[];
        pendingConfirmations: PendingConfirmation[];
        aiAvailable: boolean;
      }>('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: targetConvId ?? undefined,
          message: trimmed,
        }),
      });

      setAiAvailable(res.aiAvailable);
      setActiveConvId(res.conversationId);

      const full = await api.request<{ conversation: Conversation; messages: ChatMessage[] }>(
        `/api/assistant/conversations/${res.conversationId}`
      );
      setMessages(full.messages);

      const convList = await api.request<{ conversations: Conversation[] }>('/api/assistant/conversations');
      setConversations(convList.conversations);

      if (res.toolTrace.length > 0) {
        onDataMutated?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmation(confirmationId: string, decision: 'confirm' | 'cancel') {
    if (!activeConvId) return;
    setError(null);
    try {
      await api.request('/api/assistant/confirm', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: activeConvId,
          confirmation_id: confirmationId,
          decision,
        }),
      });
      await selectConversation(activeConvId);
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process confirmation.');
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  }

  return (
    <div className="grid lg:grid-cols-[260px_1fr] gap-6 h-[calc(100vh-140px)] min-h-[540px]">
      {/* Conversations sidebar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={startNewConversation}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8 px-3">
              No saved conversations yet. Start a prompt to create history.
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm cursor-pointer transition-colors ${
                  activeConvId === conv.id
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectConversation(conv.id)}
                  className="flex-1 text-left truncate"
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  onClick={() => deleteConversation(conv.id)}
                  aria-label={`Delete conversation ${conv.title}`}
                  className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-opacity"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main chat canvas */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold">AI LifeOS Orchestrator</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {aiAvailable
                ? 'Connected to Gemini Function Calling · Verified Backend Tools'
                : 'Live AI unavailable — GEMINI_API_KEY not configured'}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 space-y-6">
              <div className="text-center space-y-2">
                <h3 className="font-display text-lg font-semibold">How can I assist your day?</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Ask me to create tasks, schedule events, search notes, query uploaded documents, or inspect analytics.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="text-left p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              let toolCalls: ToolTraceEntry[] = [];
              let confirmations: PendingConfirmation[] = [];
              try {
                if (msg.tool_calls_json) toolCalls = JSON.parse(msg.tool_calls_json);
              } catch {
                // ignore
              }
              try {
                if (msg.pending_confirmation_json) confirmations = JSON.parse(msg.pending_confirmation_json);
              } catch {
                // ignore
              }

              return (
                <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/60'
                    }`}
                  >
                    {msg.content}
                  </div>

                  {toolCalls.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Wrench className="w-3 h-3" />
                      <span>
                        Tools used: {toolCalls.map((t) => `${t.name}${t.ok ? '' : ' (error)'}`).join(' · ')}
                      </span>
                    </div>
                  )}

                  {confirmations.length > 0 && (
                    <div className="mt-2 w-full max-w-xl space-y-2">
                      {confirmations.map((conf) => (
                        <div
                          key={conf.id}
                          className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 space-y-3"
                        >
                          <div className="flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div className="text-xs text-slate-800 dark:text-slate-200">
                              <p className="font-semibold">
                                {conf.kind === 'memory_approval'
                                  ? 'Approval required to save personal memory'
                                  : 'Confirmation required for destructive action'}
                              </p>
                              <p className="mt-0.5">{conf.description}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleConfirmation(conf.id, 'confirm')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Confirm</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmation(conf.id, 'cancel')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <span className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
              <span>Orchestrating Gemini tools and generating response...</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleFormSubmit} className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-end gap-3">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message AI LifeOS (Enter to send, Shift+Enter for new line)..."
            className="flex-1 resize-none rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
