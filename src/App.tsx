import {
  BarChart3,
  Bell,
  Bot,
  Brain,
  Calendar,
  CheckSquare,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { AnalyticsView } from './components/AnalyticsView';
import { AssistantView } from './components/AssistantView';
import { AuthScreen } from './components/AuthScreen';
import { CalendarView } from './components/CalendarView';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { MemoryView } from './components/MemoryView';
import { NotesView } from './components/NotesView';
import { RemindersView } from './components/RemindersView';
import { SettingsView } from './components/SettingsView';
import { TasksView } from './components/TasksView';
import { api } from './lib/api';
import type { ModuleId, NotificationItem, User, UserSettings } from './lib/types';

const NAV_ITEMS: Array<{ id: ModuleId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'memory', label: 'AI Memory', icon: Brain },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [isDark, setIsDark] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    api.onUnauthorized(() => {
      setUser(null);
      setSettings(null);
      setSessionNotice('Your session expired. Please sign in again.');
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchNotifications();
    const timer = setInterval(fetchNotifications, 20000);
    return () => clearInterval(timer);
  }, [user]);

  async function fetchNotifications() {
    try {
      const res = await api.request<{ notifications: NotificationItem[] }>(
        '/api/reminders/notifications/list'
      );
      setNotifications(res.notifications);
    } catch {
      // ignore background poll error
    }
  }

  async function handleAuthenticated(authUser: User, token: string) {
    api.setToken(token);
    setSessionNotice(null);
    setUser(authUser);
    try {
      const me = await api.request<{ user: User; settings: UserSettings }>('/api/auth/me');
      setUser(me.user);
      if (me.settings) {
        setSettings(me.settings);
        setIsDark(me.settings.theme !== 'light');
      }
    } catch {
      // fallback to authUser
    }
  }

  async function handleLogout() {
    try {
      await api.request('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      api.setToken(null);
      setUser(null);
      setSettings(null);
      setNotifications([]);
      setActiveModule('dashboard');
    }
  }

  async function toggleTheme() {
    const nextDark = !isDark;
    const nextTheme = nextDark ? 'dark' : 'light';
    setIsDark(nextDark);
    if (user) {
      try {
        const res = await api.request<{ settings: UserSettings }>('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ theme: nextTheme }),
        });
        setSettings(res.settings);
      } catch {
        // ignore
      }
    }
  }

  async function markNotificationRead(id: number) {
    try {
      await api.request(`/api/reminders/notifications/${id}/read`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    } catch {
      // ignore
    }
  }

  function handleQuickPrompt(prompt: string) {
    setPendingPrompt(prompt);
    setActiveModule('assistant');
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} sessionNotice={sessionNotice} />;
  }

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;
  const activeNav = NAV_ITEMS.find((item) => item.id === activeModule);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight">AI LifeOS</span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
          {!avatarBroken ? (
            <img
              src="/src/assets/images/avatar_default_profile_1797238670470.jpg"
              alt={user.display_name}
              referrerPolicy="no-referrer"
              onError={() => setAvatarBroken(true)}
              className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-slate-800 text-white flex items-center justify-center text-xs font-semibold shrink-0">
              {user.display_name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium truncate">{user.display_name}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#0F172A] h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold">AI LifeOS</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm ${
                      active
                        ? 'bg-blue-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
              Workspace / {activeNav?.label}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!globalSearch.trim()) return;
                handleQuickPrompt(`Search my tasks, notes, and documents for: ${globalSearch.trim()}`);
                setGlobalSearch('');
              }}
              className="hidden md:flex items-center relative"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Ask or search workspace..."
                className="w-56 pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </form>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 relative"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 rounded-full bg-blue-600 text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-6">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => markNotificationRead(n.id)}
                          className={`p-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                            n.is_read === 0 ? 'font-medium' : 'opacity-70'
                          }`}
                        >
                          <p>{n.title}</p>
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeModule === 'dashboard' && (
            <DashboardView
              key={refreshTick}
              user={user}
              isDark={isDark}
              onNavigate={setActiveModule}
              onQuickPrompt={handleQuickPrompt}
            />
          )}
          {activeModule === 'assistant' && (
            <AssistantView
              initialPrompt={pendingPrompt}
              onConsumeInitialPrompt={() => setPendingPrompt(null)}
              onDataMutated={() => setRefreshTick((t) => t + 1)}
            />
          )}
          {activeModule === 'tasks' && <TasksView />}
          {activeModule === 'calendar' && <CalendarView />}
          {activeModule === 'notes' && <NotesView />}
          {activeModule === 'documents' && <DocumentsView />}
          {activeModule === 'memory' && <MemoryView />}
          {activeModule === 'reminders' && <RemindersView />}
          {activeModule === 'analytics' && <AnalyticsView isDark={isDark} />}
          {activeModule === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              onUserUpdated={setUser}
              onSettingsUpdated={(s) => {
                setSettings(s);
                setIsDark(s.theme !== 'light');
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
