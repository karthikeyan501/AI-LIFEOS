import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { CalendarEvent } from '../lib/types';

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function categoryStyle(cat: string): string {
  if (cat === 'Personal') return 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  if (cat === 'Focus') return 'bg-amber-600/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  if (cat === 'Health') return 'bg-teal-600/15 text-teal-700 dark:text-teal-300 border-teal-500/30';
  return 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border-blue-500/30';
}

const HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 06:00 to 21:00

export function CalendarView() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [dragEventId, setDragEventId] = useState<number | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Work');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(15);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchEvents();
  }, []);

  async function fetchEvents() {
    try {
      const res = await api.request<{ events: CalendarEvent[] }>('/api/calendar/events');
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load calendar events.');
    }
  }

  function shiftDate(dir: -1 | 1) {
    const next = new Date(cursor);
    if (view === 'month') next.setMonth(next.getMonth() + dir);
    else if (view === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setDate(next.getDate() + dir);
    setCursor(next);
  }

  function openCreateAt(date: Date, hour = 9) {
    const start = new Date(date);
    start.setHours(hour, 0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    setEditing(null);
    setTitle('');
    setDescription('');
    setCategory('Work');
    setStartTime(toLocalInputValue(start.toISOString()));
    setEndTime(toLocalInputValue(end.toISOString()));
    setReminderMinutes(15);
    setModalOpen(true);
  }

  function openEdit(ev: CalendarEvent) {
    setEditing(ev);
    setTitle(ev.title);
    setDescription(ev.description);
    setCategory(ev.category);
    setStartTime(toLocalInputValue(ev.start_time));
    setEndTime(toLocalInputValue(ev.end_time));
    setReminderMinutes(ev.reminder_minutes);
    setModalOpen(true);
  }

  async function rescheduleEvent(eventId: number, targetDate: Date, targetHour?: number) {
    const ev = events.find((e) => e.id === eventId);
    if (!ev) return;

    const oldStart = new Date(ev.start_time);
    const oldEnd = new Date(ev.end_time);
    const durationMs = Math.max(30 * 60 * 1000, oldEnd.getTime() - oldStart.getTime());

    const newStart = new Date(targetDate);
    newStart.setHours(
      targetHour !== undefined ? targetHour : oldStart.getHours(),
      targetHour !== undefined ? 0 : oldStart.getMinutes(),
      0,
      0
    );
    const newEnd = new Date(newStart.getTime() + durationMs);

    try {
      const res = await api.request<{ event: CalendarEvent; conflicts: Array<{ title: string }> }>(
        `/api/calendar/events/${eventId}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            start_time: newStart.toISOString(),
            end_time: newEnd.toISOString(),
          }),
        }
      );
      if (res.conflicts && res.conflicts.length > 0) {
        setConflictNotice(
          `Rescheduled event overlaps with: ${res.conflicts.map((c) => c.title).join(', ')}`
        );
      } else {
        setConflictNotice(null);
      }
      await fetchEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reschedule event.');
    } finally {
      setDragEventId(null);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startTime || !endTime) return;
    setSaving(true);
    setError(null);
    setConflictNotice(null);

    try {
      const payload = {
        title: title.trim(),
        description,
        category: category.trim() || 'Work',
        start_time: new Date(startTime).toISOString(),
        end_time: new Date(endTime).toISOString(),
        reminder_minutes: Number(reminderMinutes),
      };

      const res = editing
        ? await api.request<{ event: CalendarEvent; conflicts: Array<{ title: string }> }>(
            `/api/calendar/events/${editing.id}`,
            { method: 'PUT', body: JSON.stringify(payload) }
          )
        : await api.request<{ event: CalendarEvent; conflicts: Array<{ title: string }> }>(
            '/api/calendar/events',
            { method: 'POST', body: JSON.stringify(payload) }
          );

      if (res.conflicts && res.conflicts.length > 0) {
        setConflictNotice(
          `Saved with overlap warning — conflicts with: ${res.conflicts.map((c) => c.title).join(', ')}`
        );
      }

      setModalOpen(false);
      await fetchEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save event.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editing) return;
    try {
      await api.request(`/api/calendar/events/${editing.id}`, { method: 'DELETE' });
      setModalOpen(false);
      await fetchEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete event.');
    }
  }

  // Compute month cells
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = new Date(monthStart);
  gridStart.setDate(monthStart.getDate() - monthStart.getDay());
  const monthCells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d;
  });

  // Compute week days
  const weekStart = new Date(cursor);
  weekStart.setDate(cursor.getDate() - cursor.getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const today = new Date();
  const headerLabel =
    view === 'month'
      ? cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : view === 'week'
      ? `${weekDays[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${weekDays[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : cursor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  function onDragStart(e: DragEvent, eventId: number) {
    setDragEventId(eventId);
    e.dataTransfer.setData('text/plain', String(eventId));
    e.dataTransfer.effectAllowed = 'move';
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Smart Calendar</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click any date or time slot to schedule, click an event to edit, or drag events to reschedule.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreateAt(cursor, 9)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>New Event</span>
        </button>
      </div>

      {conflictNotice && (
        <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{conflictNotice}</span>
          </div>
          <button type="button" onClick={() => setConflictNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              aria-label="Previous period"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursor(new Date())}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => shiftDate(1)}
              aria-label="Next period"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <h2 className="font-display text-base font-semibold ml-2 tabular-nums">{headerLabel}</h2>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                  view === v
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        {/* Month View */}
        {view === 'month' && (
          <div>
            <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-2 px-2 text-xs font-semibold text-slate-500 dark:text-slate-400 text-center">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {monthCells.map((cellDate, idx) => {
                const isCurrentMonth = cellDate.getMonth() === cursor.getMonth();
                const isToday = sameDay(cellDate, today);
                const dayEvents = events.filter((ev) => sameDay(new Date(ev.start_time), cellDate));

                return (
                  <div
                    key={idx}
                    onClick={() => openCreateAt(cellDate, 9)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const rawId = Number(e.dataTransfer.getData('text/plain')) || dragEventId;
                      if (rawId) rescheduleEvent(rawId, cellDate);
                    }}
                    className={`min-h-[108px] p-2 border-b border-r border-slate-100 dark:border-slate-800/80 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/30 ${
                      !isCurrentMonth ? 'opacity-45' : ''
                    } ${isToday ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isToday
                            ? 'px-1.5 py-0.5 rounded bg-blue-600 text-white font-semibold'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {cellDate.getDate()}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          draggable
                          onDragStart={(e) => onDragStart(e, ev.id)}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEdit(ev);
                          }}
                          className={`px-1.5 py-1 rounded border text-[11px] truncate cursor-grab active:cursor-grabbing ${categoryStyle(
                            ev.category
                          )}`}
                        >
                          <span className="font-mono tabular-nums mr-1">
                            {new Date(ev.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span className="font-medium">{ev.title}</span>
                        </div>
                      ))}
                      {dayEvents.length > 3 && (
                        <p className="text-[10px] text-slate-400 pl-1">+{dayEvents.length - 3} more</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Week / Day Hourly Timeline View */}
        {(view === 'week' || view === 'day') && (
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              <div
                className={`grid border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 ${
                  view === 'week' ? 'grid-cols-[72px_repeat(7,1fr)]' : 'grid-cols-[72px_1fr]'
                }`}
              >
                <div className="py-2 px-2 text-xs text-slate-400">Time</div>
                {(view === 'week' ? weekDays : [cursor]).map((d, i) => (
                  <div
                    key={i}
                    className={`py-2 px-3 text-xs font-semibold border-l border-slate-200 dark:border-slate-800 tabular-nums ${
                      sameDay(d, today) ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                  </div>
                ))}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className={`grid ${
                      view === 'week' ? 'grid-cols-[72px_repeat(7,1fr)]' : 'grid-cols-[72px_1fr]'
                    }`}
                  >
                    <div className="py-3 px-2 text-xs font-mono tabular-nums text-slate-400">
                      {String(hour).padStart(2, '0')}:00
                    </div>

                    {(view === 'week' ? weekDays : [cursor]).map((d, colIdx) => {
                      const slotEvents = events.filter((ev) => {
                        const s = new Date(ev.start_time);
                        return sameDay(s, d) && s.getHours() === hour;
                      });
                      return (
                        <div
                          key={colIdx}
                          onClick={() => openCreateAt(d, hour)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const rawId = Number(e.dataTransfer.getData('text/plain')) || dragEventId;
                            if (rawId) rescheduleEvent(rawId, d, hour);
                          }}
                          className="min-h-[48px] p-1 border-l border-slate-100 dark:border-slate-800/80 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/30 space-y-1"
                        >
                          {slotEvents.map((ev) => (
                            <div
                              key={ev.id}
                              draggable
                              onDragStart={(e) => onDragStart(e, ev.id)}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEdit(ev);
                              }}
                              className={`px-2 py-1 rounded border text-xs truncate cursor-grab ${categoryStyle(
                                ev.category
                              )}`}
                            >
                              {ev.title}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                {editing ? 'Edit Event' : 'Schedule Event'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Event Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Product Design Sync"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Start Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  >
                    <option value="Work">Work</option>
                    <option value="Focus">Focus</option>
                    <option value="Personal">Personal</option>
                    <option value="Health">Health</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Reminder (minutes before)</label>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={reminderMinutes}
                    onChange={(e) => setReminderMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  />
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

              <div className="flex items-center justify-between pt-2">
                {editing ? (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : editing ? 'Update Event' : 'Create Event'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
