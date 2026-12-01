import { ApiError, apiFetch, getRuntimeApiBase } from "./client";
import type {
  ComposeAttachment,
  DraftRequest,
  DraftResponse,
  IdentityItem,
  SendMessageRequest,
  SendMessageResponse,
  UpdateIdentityRequest,
} from "./types";

export async function fetchIdentities(slot: number): Promise<IdentityItem[]> {
  const data = await apiFetch<{ identities: IdentityItem[] }>(
    `/u/${slot}/identities`
  );
  return data.identities;
}

export async function uploadBlob(
  slot: number,
  file: File
): Promise<ComposeAttachment> {
  const res = await fetch(
    `${getRuntimeApiBase()}/u/${slot}/blobs?name=${encodeURIComponent(file.name)}`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    }
  );

  if (!res.ok) {
    let code = "upload_failed";
    let message = `Upload failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.code) code = errBody.code;
      if (errBody?.message) message = errBody.message;
    } catch {
      // ignore non-JSON
    }
    throw new ApiError(res.status, code, message);
  }

  return (await res.json()) as ComposeAttachment;
}

export async function saveDraft(
  slot: number,
  payload: DraftRequest
): Promise<DraftResponse> {
  return apiFetch<DraftResponse>(`/u/${slot}/drafts`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteDraft(
  slot: number,
  emailId: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/u/${slot}/drafts/${encodeURIComponent(emailId)}`,
    {
      method: "DELETE",
    }
  );
}

export async function sendMessage(
  slot: number,
  payload: SendMessageRequest
): Promise<SendMessageResponse> {
  return apiFetch<SendMessageResponse>(`/u/${slot}/messages/send`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateIdentity(
  slot: number,
  identityId: string,
  payload: UpdateIdentityRequest
): Promise<IdentityItem> {
  const data = await apiFetch<{ identity: IdentityItem }>(
    `/u/${slot}/identities/${encodeURIComponent(identityId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
  return data.identity;
}
