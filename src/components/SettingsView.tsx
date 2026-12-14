import { ExternalLink } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { User, UserSettings } from '../lib/types';

interface SettingsViewProps {
  user: User;
  settings: UserSettings | null;
  onUserUpdated: (user: User) => void;
  onSettingsUpdated: (settings: UserSettings) => void;
}

export function SettingsView({
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(user.display_name);
  const [email, setEmail] = useState(user.email);
  const [emailPassword, setEmailPassword] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [theme, setTheme] = useState<'dark' | 'light'>(settings?.theme || 'dark');
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    settings ? settings.notifications_enabled === 1 : true
  );
  const [leadMinutes, setLeadMinutes] = useState(settings?.reminder_lead_minutes ?? 15);
  const [aiModel, setAiModel] = useState(settings?.ai_model || 'gemini-4-hydrogen');
  const [timezone, setTimezone] = useState(settings?.timezone || 'UTC');
  const [availableModels, setAvailableModels] = useState<string[]>([
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .request<{ user: User; settings: UserSettings; available_models: string[] }>('/api/settings')
      .then((res) => {
        setDisplayName(res.user.display_name);
        setEmail(res.user.email);
        if (res.settings) {
          setTheme(res.settings.theme);
          setNotificationsEnabled(res.settings.notifications_enabled === 1);
          setLeadMinutes(res.settings.reminder_lead_minutes);
          setAiModel(res.settings.ai_model);
          setTimezone(res.settings.timezone);
        }
        if (res.available_models?.length) {
          setAvailableModels(res.available_models);
        }
      })
      .catch(() => {});
  }, []);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await api.request<{ user: User }>('/api/settings/profile', {
        method: 'PUT',
        body: JSON.stringify({
          display_name: displayName,
          email,
          current_password: emailPassword || undefined,
        }),
      });
      onUserUpdated(res.user);
      setEmailPassword('');
      setNotice('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      await api.request('/api/settings/password', {
        method: 'PUT',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Password changed successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    }
  }

  async function savePreferences(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await api.request<{ settings: UserSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          theme,
          notifications_enabled: notificationsEnabled,
          reminder_lead_minutes: Number(leadMinutes),
          ai_model: aiModel,
          timezone,
        }),
      });
      onSettingsUpdated(res.settings);
      setNotice('Preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold">Workspace Settings</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage profile details, security credentials, appearance, notifications, and Gemini model preferences.
          </p>
        </div>
        <a
          href="/docs"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <span>API Docs</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {notice && (
        <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <form
          onSubmit={saveProfile}
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <h2 className="font-display text-base font-semibold">Profile</h2>
          <div>
            <label className="block text-xs font-medium mb-1">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          {email.trim().toLowerCase() !== user.email && (
            <div>
              <label className="block text-xs font-medium mb-1">
                Confirm Current Password (required for email change)
              </label>
              <input
                type="password"
                required
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
            </div>
          )}
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
          >
            Save Profile
          </button>
        </form>

        <form
          onSubmit={savePassword}
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <h2 className="font-display text-base font-semibold">Security</h2>
          <div>
            <label className="block text-xs font-medium mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
          >
            Update Password
          </button>
        </form>
      </div>

      <form
        onSubmit={savePreferences}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-display text-base font-semibold">Application & AI Preferences</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              <option value="dark">Dark Slate</option>
              <option value="light">Light Editorial</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">AI Model</label>
            <select
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Timezone</label>
            <input
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="UTC or America/Los_Angeles"
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default Reminder Lead (minutes)</label>
            <input
              type="number"
              min={0}
              max={1440}
              value={leadMinutes}
              onChange={(e) => setLeadMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={notificationsEnabled}
            onChange={(e) => setNotificationsEnabled(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Enable reminder and calendar event notifications</span>
        </label>

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
        >
          Save Preferences
        </button>
      </form>
    </div>
  );
}
