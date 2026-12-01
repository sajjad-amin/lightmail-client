import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ApiError,
  fetchIdentities,
  updateIdentity,
  type IdentityItem,
} from "@/lib/api";

interface IdentitySettingsDialogProps {
  open: boolean;
  slot: number;
  accountEmail: string;
  onClose: () => void;
}

export function IdentitySettingsDialog({
  open,
  slot,
  accountEmail,
  onClose,
}: IdentitySettingsDialogProps) {
  const queryClient = useQueryClient();
  const identitiesQuery = useQuery({
    queryKey: ["identities", slot],
    queryFn: () => fetchIdentities(slot),
    enabled: open,
  });

  const identities = identitiesQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<string>("");
  const [name, setName] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [signature, setSignature] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  const activeIdentity: IdentityItem | undefined =
    identities.find((i) => i.id === selectedId) ?? identities[0];

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavedOk(false);
  }, [open, slot]);

  useEffect(() => {
    if (activeIdentity) {
      setSelectedId(activeIdentity.id);
      setName(activeIdentity.name || "");
      setReplyTo(activeIdentity.replyTo.map((r) => r.email).filter(Boolean).join(", "));
      setSignature(activeIdentity.htmlSignature || activeIdentity.textSignature || "");
    }
  }, [activeIdentity]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeIdentity) return;
    setSaving(true);
    setError(null);
    setSavedOk(false);
    try {
      const replyToAddrs = replyTo
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((email) => ({ name: null, email }));

      const plainSig = signature.replace(/<[^>]+>/g, "").trim();
      await updateIdentity(slot, activeIdentity.id, {
        name: name.trim(),
        replyTo: replyToAddrs,
        htmlSignature: signature,
        textSignature: plainSig,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["identities", slot] }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
      ]);
      setSavedOk(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update identity."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border bg-card p-5 text-card-foreground shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b pb-2.5">
          <div>
            <h3 className="text-sm font-semibold">Identity Settings</h3>
            <p className="text-xs text-muted-foreground">{accountEmail}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {identitiesQuery.isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : identitiesQuery.isError ? (
          <div className="space-y-2 py-4 text-xs text-destructive">
            <p>Failed to load identities.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void identitiesQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-3.5 text-sm">
            {identities.length > 1 && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Identity
                </label>
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none"
                >
                  {identities.map((id) => (
                    <option key={id.id} value={id.id}>
                      {id.email}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                Display Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your Name"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                Reply-To (optional, comma-separated)
              </label>
              <Input
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="reply@example.com"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                Signature (HTML or plain text)
              </label>
              <textarea
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                rows={4}
                placeholder="Best regards,&#10;Your Name"
                className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            {error && <p className="text-xs text-destructive">{error}</p>}
            {savedOk && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                Identity updated.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={saving || !activeIdentity}>
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
