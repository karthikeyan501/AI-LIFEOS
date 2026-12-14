import { Archive, FileText, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Note } from '../lib/types';

export function NotesView() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState<Note | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadNotes();
  }, [showArchived]);

  async function loadNotes(query = search) {
    setError(null);
    try {
      const endpoint = query.trim()
        ? `/api/notes/search?q=${encodeURIComponent(query.trim())}`
        : `/api/notes?archived=${showArchived}`;
      const res = await api.request<{ notes: Note[] }>(endpoint);
      const list = query.trim()
        ? res.notes.filter((n) => (showArchived ? n.is_archived === 1 : n.is_archived === 0))
        : res.notes;
      setNotes(list);
      if (selected) {
        const updated = list.find((n) => n.id === selected.id) || null;
        if (updated) {
          setSelected(updated);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notes.');
    }
  }

  function selectNote(note: Note) {
    setSelected(note);
    setTitle(note.title);
    setCategory(note.category);
    setContent(note.content);
  }

  function startNewNote() {
    setSelected(null);
    setTitle('');
    setCategory('General');
    setContent('');
  }

  async function saveNote() {
    if (!title.trim()) {
      setError('Note title is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (selected) {
        const res = await api.request<{ note: Note }>(`/api/notes/${selected.id}`, {
          method: 'PUT',
          body: JSON.stringify({ title: title.trim(), category: category.trim() || 'General', content }),
        });
        setSelected(res.note);
      } else {
        const res = await api.request<{ note: Note }>('/api/notes', {
          method: 'POST',
          body: JSON.stringify({ title: title.trim(), category: category.trim() || 'General', content }),
        });
        setSelected(res.note);
      }
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSaving(false);
    }
  }

  async function togglePin(note: Note) {
    try {
      const res = await api.request<{ note: Note }>(`/api/notes/${note.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_pinned: note.is_pinned === 0 }),
      });
      if (selected?.id === note.id) setSelected(res.note);
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pin.');
    }
  }

  async function toggleArchive(note: Note) {
    try {
      await api.request(`/api/notes/${note.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_archived: note.is_archived === 0 }),
      });
      if (selected?.id === note.id) startNewNote();
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive note.');
    }
  }

  async function summarizeNote() {
    if (!selected) return;
    setSummarizing(true);
    setError(null);
    try {
      const res = await api.request<{ note: Note }>(`/api/notes/${selected.id}/summarize`, {
        method: 'POST',
      });
      setSelected(res.note);
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to summarize note.');
    } finally {
      setSummarizing(false);
    }
  }

  async function deleteNote(noteId: number) {
    try {
      await api.request(`/api/notes/${noteId}`, { method: 'DELETE' });
      if (selected?.id === noteId) startNewNote();
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete note.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Smart Notes</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Write, organize, pin, archive, search, and summarize personal notes with Gemini.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                !showArchived ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                showArchived ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'
              }`}
            >
              Archived
            </button>
          </div>
          <button
            type="button"
            onClick={startNewNote}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Note</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-[300px_1fr] gap-5 min-h-[540px]">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  loadNotes(e.target.value);
                }}
                placeholder="Search notes..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {notes.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-10 px-4">
                No {showArchived ? 'archived' : 'active'} notes found.
              </p>
            ) : (
              notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => selectNote(n)}
                  className={`w-full text-left p-3.5 transition-colors ${
                    selected?.id === n.id
                      ? 'bg-slate-100 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium truncate">{n.title}</p>
                    {n.is_pinned === 1 && <Pin className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {n.content || 'No content'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {n.category} · {new Date(n.updated_at).toLocaleDateString()}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title..."
                className="flex-1 text-base font-display font-semibold bg-transparent focus:outline-none"
              />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category"
                className="w-32 px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {selected && (
                <>
                  <button
                    type="button"
                    onClick={() => togglePin(selected)}
                    title={selected.is_pinned ? 'Unpin' : 'Pin'}
                    className={`p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs ${
                      selected.is_pinned ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500'
                    }`}
                  >
                    <Pin className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleArchive(selected)}
                    title={selected.is_archived ? 'Restore' : 'Archive'}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={summarizeNote}
                    disabled={summarizing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{summarizing ? 'Summarizing...' : 'AI Summarize'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteNote(selected.id)}
                    aria-label="Delete note"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={saveNote}
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? 'Saving...' : selected ? 'Save Note' : 'Create Note'}
              </button>
            </div>
          </div>

          {selected?.summary && (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <p className="font-semibold text-slate-700 dark:text-slate-300">AI Summary</p>
              <p className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
                {selected.summary}
              </p>
            </div>
          )}

          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write your note content here..."
            className="flex-1 min-h-[340px] w-full resize-none bg-transparent text-sm leading-relaxed focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
