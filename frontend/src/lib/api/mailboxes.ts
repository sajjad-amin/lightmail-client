import { apiFetch } from "./client";
import type { MailboxItem, MailboxesResponse } from "./types";

export async function fetchMailboxes(slot: number): Promise<MailboxesResponse> {
  return apiFetch<MailboxesResponse>(`/u/${slot}/mailboxes`);
}

export async function createMailbox(
  slot: number,
  name: string,
  parentId?: string
): Promise<MailboxItem> {
  const data = await apiFetch<{ mailbox: MailboxItem }>(
    `/u/${slot}/mailboxes`,
    {
      method: "POST",
      body: JSON.stringify({ name, parentId: parentId || undefined }),
    }
  );
  return data.mailbox;
}

export async function renameMailbox(
  slot: number,
  mailboxId: string,
  name: string
): Promise<MailboxItem> {
  const data = await apiFetch<{ mailbox: MailboxItem }>(
    `/u/${slot}/mailboxes/${encodeURIComponent(mailboxId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }
  );
  return data.mailbox;
}

export async function deleteMailbox(
  slot: number,
  mailboxId: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(
    `/u/${slot}/mailboxes/${encodeURIComponent(mailboxId)}`,
    {
      method: "DELETE",
    }
  );
}

export async function reorderMailboxes(
  slot: number,
  orderedIds: string[]
): Promise<{ ok: boolean; persistedOnServer: boolean }> {
  return apiFetch<{ ok: boolean; persistedOnServer: boolean }>(
    `/u/${slot}/mailboxes/reorder`,
    {
      method: "POST",
      body: JSON.stringify({ orderedIds }),
    }
  );
}
