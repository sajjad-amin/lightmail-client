export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function detectInitialApiBase(): string {
  const path = window.location.pathname;
  const knownMarkers = ["/login", "/u/"];
  for (const marker of knownMarkers) {
    const idx = path.indexOf(marker);
    if (idx !== -1) {
      const prefix = path.slice(0, idx).replace(/\/+$/, "");
      return prefix ? `${prefix}/api` : "/api";
    }
  }
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") {
    return "/api";
  }
  const firstSegment = "/" + trimmed.split("/").filter(Boolean)[0];
  return `${firstSegment}/api`;
}

let runtimeApiBase = detectInitialApiBase();

export function setRuntimeBasePath(basePath: string) {
  const clean = basePath.replace(/\/+$/, "");
  runtimeApiBase = clean ? `${clean}/api` : "/api";
}

export function getRuntimeApiBase(): string {
  return runtimeApiBase;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${runtimeApiBase}${path}`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let code = "unknown_error";
    let message = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.code) code = errBody.code;
      if (errBody?.message) message = errBody.message;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(res.status, code, message);
  }

  return (await res.json()) as T;
}
