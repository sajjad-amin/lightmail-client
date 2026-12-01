import { ApiError, apiFetch, getRuntimeApiBase } from "./client";
import type {
  ActionRequest,
  ActionResponse,
  FetchThreadsParams,
  ThreadDetailResponse,
  ThreadsPageResponse,
} from "./types";

export async function fetchThreads(
  slot: number,
  params: FetchThreadsParams
): Promise<ThreadsPageResponse> {
  const qs = new URLSearchParams();
  if (params.mailboxId) qs.set("mailboxId", params.mailboxId);
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.from?.trim()) qs.set("from", params.from.trim());
  if (params.to?.trim()) qs.set("to", params.to.trim());
  if (params.subject?.trim()) qs.set("subject", params.subject.trim());
  if (params.before?.trim()) qs.set("before", params.before.trim());
  if (params.after?.trim()) qs.set("after", params.after.trim());
  if (params.unreadOnly) qs.set("unreadOnly", "true");
  if (params.readOnly) qs.set("readOnly", "true");
  if (params.starredOnly) qs.set("starredOnly", "true");
  if (params.hasAttachment) qs.set("hasAttachment", "true");
  if (params.minSize && params.minSize > 0) qs.set("minSize", String(params.minSize));
  if (params.maxSize && params.maxSize > 0) qs.set("maxSize", String(params.maxSize));
  if (params.scope) qs.set("scope", params.scope);
  if (params.position !== undefined) qs.set("position", String(params.position));
  if (params.limit !== undefined) qs.set("limit", String(params.limit));

  return apiFetch<ThreadsPageResponse>(`/u/${slot}/threads?${qs.toString()}`);
}

export async function fetchThreadDetail(
  slot: number,
  threadId: string
): Promise<ThreadDetailResponse> {
  return apiFetch<ThreadDetailResponse>(
    `/u/${slot}/threads/${encodeURIComponent(threadId)}`
  );
}

export async function postAction(
  slot: number,
  payload: ActionRequest
): Promise<ActionResponse> {
  return apiFetch<ActionResponse>(`/u/${slot}/actions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getBlobUrl(
  slot: number,
  blobId: string,
  opts?: { name?: string; type?: string; inline?: boolean }
): string {
  const qs = new URLSearchParams();
  if (opts?.name) qs.set("name", opts.name);
  if (opts?.type) qs.set("type", opts.type);
  if (opts?.inline) qs.set("inline", "1");
  const query = qs.toString();
  return `${getRuntimeApiBase()}/u/${slot}/blobs/${encodeURIComponent(blobId)}${query ? `?${query}` : ""}`;
}

export function getEventsUrl(slot: number): string {
  return `${getRuntimeApiBase()}/u/${slot}/events`;
}

export async function fetchRawMessage(
  slot: number,
  emailId: string
): Promise<string> {
  const res = await fetch(
    `${getRuntimeApiBase()}/u/${slot}/messages/${encodeURIComponent(emailId)}/raw`,
    { credentials: "include" }
  );
  if (!res.ok) {
    throw new ApiError(res.status, "raw_fetch_failed", `Failed to load raw message (${res.status})`);
  }
  return res.text();
}

export function getRawMessageDownloadUrl(slot: number, emailId: string): string {
  return `${getRuntimeApiBase()}/u/${slot}/messages/${encodeURIComponent(emailId)}/raw?download=1`;
}
