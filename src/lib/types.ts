export type ModuleId =
  | 'dashboard'
  | 'assistant'
  | 'tasks'
  | 'calendar'
  | 'notes'
  | 'documents'
  | 'memory'
  | 'reminders'
  | 'analytics'
  | 'settings';

export interface User {
  id: number;
  email: string;
  display_name: string;
  created_at?: string;
}

export interface UserSettings {
  id: number;
  user_id: number;
  theme: 'dark' | 'light';
  notifications_enabled: number;
  reminder_lead_minutes: number;
  ai_model: string;
  timezone: string;
  auto_memory_prompt: number;
  updated_at: string;
}

export interface Task {
  id: number;
  user_id: number;
  title: string;
  description: string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  status: 'Pending' | 'In Progress' | 'Completed';
  category: string;
  due_date: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarEvent {
  id: number;
  user_id: number;
  title: string;
  description: string;
  category: string;
  start_time: string;
  end_time: string;
  reminder_minutes: number;
  all_day: number;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: number;
  user_id: number;
  title: string;
  content: string;
  category: string;
  is_pinned: number;
  is_archived: number;
  summary: string;
  created_at: string;
  updated_at: string;
}

export interface DocumentItem {
  id: number;
  user_id: number;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  status: string;
  summary: string;
  chunk_count: number;
  extracted_chars: number;
  error_message: string;
  created_at: string;
  updated_at: string;
}

export interface RetrievedChunk {
  id: number;
  document_id: number;
  document_name: string;
  chunk_index: number;
  content: string;
  score: number;
}

export interface PersonalMemory {
  id: number;
  user_id: number;
  content: string;
  category: string;
  source: string;
  is_approved: number;
  created_at: string;
  updated_at: string;
}

export interface Reminder {
  id: number;
  user_id: number;
  title: string;
  description: string;
  remind_at: string;
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly';
  is_completed: number;
  last_triggered_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  reminder_id: number | null;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface Conversation {
  id: number;
  user_id: number;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface PendingConfirmation {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  description: string;
  kind: 'destructive' | 'memory_approval';
}

export interface ToolTraceEntry {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  requiresConfirmation?: boolean;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  user_id: number;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls_json: string | null;
  pending_confirmation_json: string | null;
  created_at: string;
}

export interface AnalyticsOverview {
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  overdue_tasks: number;
  completion_percentage: number;
  priority_distribution: Record<string, number>;
  upcoming_events: number;
  calendar_categories: Array<{ category: string; count: number }>;
  active_notes: number;
  documents_count: number;
  active_reminders: number;
}

export interface WeeklyAnalytics {
  days: Array<{
    date: string;
    label: string;
    created: number;
    completed: number;
    events: number;
  }>;
}

export interface MonthlyAnalytics {
  weeks: Array<{
    week: string;
    created: number;
    completed: number;
    events: number;
  }>;
}
