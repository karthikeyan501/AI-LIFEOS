class ApiClient {
  private accessToken: string | null = null;
  private unauthorizedHandler: (() => void) | null = null;

  setToken(token: string | null) {
    this.accessToken = token;
  }

  getToken(): string | null {
    return this.accessToken;
  }

  onUnauthorized(handler: () => void) {
    this.unauthorizedHandler = handler;
  }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers || {});
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, {
      ...options,
      headers,
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/register') {
      this.accessToken = null;
      this.unauthorizedHandler?.();
      throw new Error(typeof parsed.error === 'string' ? parsed.error : 'Session expired. Please sign in again.');
    }

    if (!res.ok) {
      throw new Error(typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status})`);
    }

    return parsed as T;
  }

  async uploadFile<T>(path: string, file: File): Promise<T> {
    const formData = new FormData();
    formData.append('file', file);
    return this.request<T>(path, {
      method: 'POST',
      body: formData,
    });
  }
}

export const api = new ApiClient();
