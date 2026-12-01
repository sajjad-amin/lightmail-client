export interface PublicConfig {
  app_name: string;
  base_path: string;
  logo_url: string | null;
  favicon_url?: string | null;
  admin_panel_url: string | null;
  max_upload_mb?: number;
}

export interface SessionAccount {
  slot_index: number;
  email: string;
  display_name: string;
  jmap_account_id: string;
}

export interface MailboxItem {
  id: string;
  name: string;
  role: string | null;
  parentId: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  totalThreads: number;
  unreadThreads: number;
}

export interface QuotaSummary {
  used: number;
  limit: number | null;
  resourceType: string;
}

export interface MailboxesResponse {
  mailboxes: MailboxItem[];
  quota: QuotaSummary | null;
}

export interface EmailAddress {
  name: string | null;
  email: string | null;
}

export interface ThreadSummary {
  threadId: string;
  subject: string;
  participants: EmailAddress[];
  snippet: string;
  latestReceivedAt: string;
  messageCount: number;
  unreadCount: number;
  isStarred: boolean;
  hasAttachment: boolean;
  totalSize: number;
  emailIds: string[];
  mailboxIds: string[];
}

export interface ThreadsPageResponse {
  threads: ThreadSummary[];
  total: number;
  position: number;
  limit: number;
  hasMore: boolean;
}

export interface AttachmentPart {
  blobId: string;
  name: string;
  type: string;
  size: number;
  cid: string | null;
  disposition: string | null;
}

export interface MessageSecurityInfo {
  returnPath: string | null;
  mailedBy: string | null;
  signedBy: string | null;
  spf: string;
  dkim: string;
  dmarc: string;
  tlsEncrypted: boolean;
  receivedHops: string[];
  authenticationResults: string | null;
  mailer: string | null;
}

export interface ThreadMessage {
  id: string;
  blobId: string;
  threadId: string;
  mailboxIds: Record<string, boolean>;
  keywords: Record<string, boolean>;
  size: number;
  receivedAt: string;
  sentAt: string | null;
  messageId: string[];
  inReplyTo: string[];
  references: string[];
  from: EmailAddress[];
  to: EmailAddress[];
  cc: EmailAddress[];
  replyTo: EmailAddress[];
  subject: string;
  preview: string;
  hasAttachment: boolean;
  textBody: string | null;
  htmlBody: string | null;
  inlineParts: AttachmentPart[];
  attachments: AttachmentPart[];
  securityInfo?: MessageSecurityInfo;
}

export interface ThreadDetailResponse {
  threadId: string;
  subject: string;
  mailboxIds: string[];
  messages: ThreadMessage[];
}

export type MailActionType =
  | "mark_read"
  | "mark_unread"
  | "star"
  | "unstar"
  | "archive"
  | "trash"
  | "spam"
  | "move"
  | "add_mailbox"
  | "remove_mailbox"
  | "delete_forever"
  | "empty_mailbox";

export interface ActionRequest {
  action: MailActionType;
  emailIds?: string[];
  threadIds?: string[];
  targetMailboxId?: string;
  mailboxId?: string;
}

export interface ActionResponse {
  ok: boolean;
  affectedEmails: number;
}

export interface IdentityItem {
  id: string;
  name: string;
  email: string;
  replyTo: EmailAddress[];
  bcc: EmailAddress[];
  textSignature: string;
  htmlSignature: string;
  mayDelete: boolean;
}

export interface ComposeAttachment {
  blobId: string;
  name: string;
  type: string;
  size: number;
  cid?: string;
  disposition?: "attachment" | "inline";
}

export interface DraftRequest {
  draftId?: string;
  identityId?: string;
  from: EmailAddress[];
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc: EmailAddress[];
  subject: string;
  htmlBody?: string;
  textBody?: string;
  inReplyTo?: string[];
  references?: string[];
  attachments: ComposeAttachment[];
}

export interface DraftResponse {
  draftId: string;
  threadId: string | null;
}

export interface SendMessageRequest {
  draftId?: string;
  identityId: string;
  from?: EmailAddress[];
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc: EmailAddress[];
  subject: string;
  htmlBody?: string;
  textBody?: string;
  inReplyTo?: string[];
  references?: string[];
  attachments: ComposeAttachment[];
}

export interface SendMessageResponse {
  ok: boolean;
  emailId: string;
  submissionId: string;
}

export interface AccountUnreadItem {
  slotIndex: number;
  inboxUnreadThreads: number | null;
  inboxUnreadEmails: number | null;
}

export interface FetchThreadsParams {
  mailboxId?: string;
  q?: string;
  from?: string;
  to?: string;
  subject?: string;
  before?: string;
  after?: string;
  unreadOnly?: boolean;
  readOnly?: boolean;
  starredOnly?: boolean;
  hasAttachment?: boolean;
  minSize?: number;
  maxSize?: number;
  scope?: "mailbox" | "all";
  position?: number;
  limit?: number;
}

export interface UpdateIdentityRequest {
  name?: string;
  replyTo?: EmailAddress[];
  textSignature?: string;
  htmlSignature?: string;
}
