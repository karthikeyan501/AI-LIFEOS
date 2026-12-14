import { Bell, Check, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { Reminder } from '../lib/types';

export function RemindersView() {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [remindAt, setRemindAt] = useState('');
  const [recurrence, setRecurrence] = useState<Reminder['recurrence']>('none');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadReminders();
  }, []);

  async function loadReminders() {
    try {
      const res = await api.request<{ reminders: Reminder[] }>('/api/reminders?include_completed=true');
      setReminders(res.reminders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reminders.');
    }
  }

  function openCreate() {
    const dt = new Date(Date.now() + 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const local = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    setEditing(null);
    setTitle('');
    setDescription('');
    setRemindAt(local);
    setRecurrence('none');
    setModalOpen(true);
  }

  function openEdit(rem: Reminder) {
    const dt = new Date(rem.remind_at);
    const pad = (n: number) => String(n).padStart(2, '0');
    const local = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    setEditing(rem);
    setTitle(rem.title);
    setDescription(rem.description);
    setRemindAt(local);
    setRecurrence(rem.recurrence);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !remindAt) return;
    setError(null);
    try {
      const payload = {
        title: title.trim(),
        description,
        remind_at: new Date(remindAt).toISOString(),
        recurrence,
      };
      if (editing) {
        await api.request(`/api/reminders/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await api.request('/api/reminders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadReminders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save reminder.');
    }
  }

  async function toggleComplete(rem: Reminder) {
    try {
      await api.request(`/api/reminders/${rem.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_completed: rem.is_completed === 0 }),
      });
      await loadReminders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reminder.');
    }
  }

  async function deleteReminder(id: number) {
    try {
      await api.request(`/api/reminders/${id}`, { method: 'DELETE' });
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete reminder.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Smart Reminders</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Persistent one-time and recurring reminders backed by the server scheduler.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium self-start whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Reminder</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {reminders.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Bell className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium">No reminders scheduled</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create one-time or recurring reminders that persist across server restarts.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {reminders.map((rem) => {
              const done = rem.is_completed === 1;
              return (
                <li key={rem.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleComplete(rem)}
                      className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                        done
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {done && <Check className="w-3.5 h-3.5" />}
                    </button>
                    <div className="min-w-0">
                      <p className={`text-sm font-medium ${done ? 'line-through text-slate-400' : ''}`}>
                        {rem.title}
                      </p>
                      {rem.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{rem.description}</p>
                      )}
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {new Date(rem.remind_at).toLocaleString()} ·{' '}
                        {rem.recurrence === 'none' ? 'One-time' : `Repeats ${rem.recurrence}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleComplete(rem)}
                      title={done ? 'Reactivate' : 'Mark complete'}
                      className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {done ? <RotateCcw className="w-4 h-4" /> : <Check className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(rem)}
                      aria-label="Edit reminder"
                      className="p-2 text-slate-400 hover:text-blue-600"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteReminder(rem.id)}
                      aria-label="Delete reminder"
                      className="p-2 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {editing ? 'Edit Reminder' : 'New Reminder'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Submit weekly report"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={remindAt}
                    onChange={(e) => setRemindAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Recurrence</label>
                  <select
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as Reminder['recurrence'])}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="none">One-time</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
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
                  Save Reminder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
