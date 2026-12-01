import type { RefObject } from "react";
import {
  Bold,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  RemoveFormatting,
  Underline,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface ComposerToolbarProps {
  inlineImageInputRef: RefObject<HTMLInputElement | null>;
  uploadingInlineCount: number;
  onExecFormat: (command: string) => void;
  onInsertLink: () => void;
  onInsertInlineImage: (file: File) => void;
}

export function ComposerToolbar({
  inlineImageInputRef,
  uploadingInlineCount,
  onExecFormat,
  onInsertLink,
  onInsertInlineImage,
}: ComposerToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 px-2 py-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Bold"
        onClick={() => onExecFormat("bold")}
      >
        <Bold className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Italic"
        onClick={() => onExecFormat("italic")}
      >
        <Italic className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Underline"
        onClick={() => onExecFormat("underline")}
      >
        <Underline className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Bullet list"
        onClick={() => onExecFormat("insertUnorderedList")}
      >
        <List className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Numbered list"
        onClick={() => onExecFormat("insertOrderedList")}
      >
        <ListOrdered className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Insert link"
        onClick={onInsertLink}
      >
        <Link2 className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Clear formatting"
        onClick={() => onExecFormat("removeFormat")}
      >
        <RemoveFormatting className="h-3.5 w-3.5" />
      </Button>
      <input
        ref={inlineImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onInsertInlineImage(file);
            e.target.value = "";
          }
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Insert inline image"
        onClick={() => inlineImageInputRef.current?.click()}
      >
        <ImageIcon className="h-3.5 w-3.5" />
      </Button>
      {uploadingInlineCount > 0 && (
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground pr-1">
          <Loader2 className="h-3 w-3 animate-spin" />
          Uploading image...
        </span>
      )}
    </div>
  );
}
