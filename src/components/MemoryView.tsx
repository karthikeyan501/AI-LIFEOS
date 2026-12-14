import { Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { PersonalMemory } from '../lib/types';

export function MemoryView() {
  const [memories, setMemories] = useState<PersonalMemory[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PersonalMemory | null>(null);
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('Context');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadMemories();
  }, [categoryFilter]);

  async function loadMemories(q = search) {
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      const res = await api.request<{ memories: PersonalMemory[] }>(`/api/memory?${params.toString()}`);
      setMemories(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories.');
    }
  }

  function openAdd() {
    setEditing(null);
    setContent('');
    setCategory('Context');
    setModalOpen(true);
  }

  function openEdit(mem: PersonalMemory) {
    setEditing(mem);
    setContent(mem.content);
    setCategory(mem.category);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setError(null);
    try {
      if (editing) {
        await api.request(`/api/memory/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ content: content.trim(), category }),
        });
      } else {
        await api.request('/api/memory', {
          method: 'POST',
          body: JSON.stringify({ content: content.trim(), category, is_approved: true }),
        });
      }
      setModalOpen(false);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory.');
    }
  }

  async function approveMemory(id: number) {
    try {
      await api.request(`/api/memory/${id}/approve`, { method: 'POST' });
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve memory.');
    }
  }

  async function deleteMemory(id: number) {
    try {
      await api.request(`/api/memory/${id}`, { method: 'DELETE' });
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete memory.');
    }
  }

  const pendingApprovals = memories.filter((m) => m.is_approved === 0);
  const approvedList = memories.filter((m) => m.is_approved === 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Personal AI Memory</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Explicitly approved context and preferences shared with the AI Assistant.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium self-start whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Memory</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              loadMemories(e.target.value);
            }}
            placeholder="Search personal memories..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <option value="">All Categories</option>
          <option value="Preferences">Preferences</option>
          <option value="Work">Work</option>
          <option value="Goals">Goals</option>
          <option value="Health">Health</option>
          <option value="Context">Context</option>
        </select>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {pendingApprovals.length > 0 && (
        <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/70 p-4 space-y-3">
          <h2 className="text-xs font-semibold text-amber-800 dark:text-amber-300">
            Pending User Approval ({pendingApprovals.length})
          </h2>
          <div className="space-y-2">
            {pendingApprovals.map((mem) => (
              <div
                key={mem.id}
                className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="text-sm">
                  <p>{mem.content}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{mem.category} · Proposed by AI</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => approveMemory(mem.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-600 text-white text-xs font-medium"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMemory(mem.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {approvedList.length === 0 ? (
          <div className="md:col-span-2 p-12 text-center rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-sm font-medium">No approved memories stored</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Add preferences or work context so your AI assistant tailors responses to you.
            </p>
          </div>
        ) : (
          approvedList.map((mem) => (
            <div
              key={mem.id}
              className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
            >
              <p className="text-sm leading-relaxed">{mem.content}</p>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {mem.category} · {new Date(mem.updated_at).toLocaleDateString()}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(mem)}
                    aria-label="Edit memory"
                    className="p-1.5 text-slate-400 hover:text-blue-600"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMemory(mem.id)}
                    aria-label="Delete memory"
                    className="p-1.5 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {editing ? 'Edit Memory' : 'Add Personal Memory'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                >
                  <option value="Preferences">Preferences</option>
                  <option value="Work">Work</option>
                  <option value="Goals">Goals</option>
                  <option value="Health">Health</option>
                  <option value="Context">Context</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Memory Content</label>
                <textarea
                  rows={4}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="I prefer deep focus blocks between 9 AM and 12 PM."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
                >
                  Save Memory
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
