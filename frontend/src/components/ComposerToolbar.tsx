import { useState, type RefObject } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Palette,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export type BlockStyleTag = "div" | "h1" | "h2" | "h3" | "blockquote" | "pre";
export type FontSizeOption = "12px" | "14px" | "18px" | "24px";

interface ComposerToolbarProps {
  inlineImageInputRef: RefObject<HTMLInputElement | null>;
  uploadingInlineCount: number;
  onSaveSelection: () => void;
  onExecFormat: (command: string, value?: string) => void;
  onApplyBlockStyle: (tag: BlockStyleTag) => void;
  onApplyFontSize: (size: FontSizeOption) => void;
  onApplyTextColor: (color: string | null) => void;
  onApplyHighlightColor: (color: string | null) => void;
  onInsertLink: () => void;
  onInsertInlineImage: (file: File) => void;
}

const TEXT_COLORS = [
  { label: "Black", value: "#18181b" },
  { label: "Gray", value: "#52525b" },
  { label: "Red", value: "#dc2626" },
  { label: "Orange", value: "#ea580c" },
  { label: "Amber", value: "#d97706" },
  { label: "Green", value: "#16a34a" },
  { label: "Blue", value: "#2563eb" },
  { label: "Indigo", value: "#4f46e5" },
  { label: "Purple", value: "#9333ea" },
];

const HIGHLIGHT_COLORS = [
  { label: "Yellow", value: "#fef08a" },
  { label: "Green", value: "#bbf7d0" },
  { label: "Cyan", value: "#a5f3fc" },
  { label: "Blue", value: "#bfdbfe" },
  { label: "Purple", value: "#e9d5ff" },
  { label: "Pink", value: "#fbcfe8" },
  { label: "Orange", value: "#fed7aa" },
  { label: "Gray", value: "#e4e4e7" },
];

const BLOCK_STYLES: Array<{ label: string; tag: BlockStyleTag }> = [
  { label: "Normal", tag: "div" },
  { label: "Heading 1", tag: "h1" },
  { label: "Heading 2", tag: "h2" },
  { label: "Heading 3", tag: "h3" },
  { label: "Quote", tag: "blockquote" },
  { label: "Code block", tag: "pre" },
];

const FONT_SIZES: Array<{ label: string; value: FontSizeOption }> = [
  { label: "Small", value: "12px" },
  { label: "Normal", value: "14px" },
  { label: "Large", value: "18px" },
  { label: "Huge", value: "24px" },
];

export function ComposerToolbar({
  inlineImageInputRef,
  uploadingInlineCount,
  onSaveSelection,
  onExecFormat,
  onApplyBlockStyle,
  onApplyFontSize,
  onApplyTextColor,
  onApplyHighlightColor,
  onInsertLink,
  onInsertInlineImage,
}: ComposerToolbarProps) {
  const [openMenu, setOpenMenu] = useState<
    "style" | "size" | "color" | "align" | null
  >(null);

  const toggleMenu = (menu: "style" | "size" | "color" | "align") => {
    onSaveSelection();
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  return (
    <div className="relative flex flex-wrap items-center gap-0.5 border-b bg-muted/30 px-2 py-1">
      {openMenu && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setOpenMenu(null)}
        />
      )}

      {/* Undo / Redo */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Undo"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("undo")}
      >
        <Undo2 className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Redo"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("redo")}
      >
        <Redo2 className="h-3.5 w-3.5" />
      </Button>

      <span className="mx-1 h-4 w-px bg-border" />

      {/* Block Style Dropdown */}
      <div className="relative">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs gap-1"
          title="Text style"
          onMouseDown={(e) => {
            e.preventDefault();
            toggleMenu("style");
          }}
        >
          <span>Style</span>
          <ChevronDown className="h-3 w-3 opacity-70" />
        </Button>
        {openMenu === "style" && (
          <div className="absolute left-0 top-full z-40 mt-1 w-36 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
            {BLOCK_STYLES.map((item) => (
              <button
                key={item.tag}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onApplyBlockStyle(item.tag);
                  setOpenMenu(null);
                }}
                className="flex w-full items-center rounded px-2 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Font Size Dropdown */}
      <div className="relative">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs gap-1"
          title="Font size"
          onMouseDown={(e) => {
            e.preventDefault();
            toggleMenu("size");
          }}
        >
          <span>Size</span>
          <ChevronDown className="h-3 w-3 opacity-70" />
        </Button>
        {openMenu === "size" && (
          <div className="absolute left-0 top-full z-40 mt-1 w-32 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
            {FONT_SIZES.map((item) => (
              <button
                key={item.value}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onApplyFontSize(item.value);
                  setOpenMenu(null);
                }}
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-accent cursor-pointer"
              >
                <span>{item.label}</span>
                <span className="text-[10px] text-muted-foreground">
                  {item.value}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <span className="mx-1 h-4 w-px bg-border" />

      {/* Inline Formatting */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Bold"
        onMouseDown={(e) => e.preventDefault()}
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
        onMouseDown={(e) => e.preventDefault()}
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
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("underline")}
      >
        <Underline className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Strikethrough"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("strikeThrough")}
      >
        <Strikethrough className="h-3.5 w-3.5" />
      </Button>

      {/* Text & Highlight Color Popover */}
      <div className="relative">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Text & highlight color"
          onMouseDown={(e) => {
            e.preventDefault();
            toggleMenu("color");
          }}
        >
          <Palette className="h-3.5 w-3.5" />
        </Button>
        {openMenu === "color" && (
          <div className="absolute left-0 top-full z-40 mt-1 w-56 rounded-lg border bg-popover p-2.5 text-popover-foreground shadow-xl space-y-2.5 text-xs">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                <span>Text color</span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onApplyTextColor(null);
                    setOpenMenu(null);
                  }}
                  className="hover:text-foreground underline cursor-pointer"
                >
                  Default
                </button>
              </div>
              <div className="grid grid-cols-9 gap-1">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onApplyTextColor(c.value);
                      setOpenMenu(null);
                    }}
                    className="h-5 w-5 rounded border border-border/60 cursor-pointer hover:scale-110 transition-transform"
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            </div>
            <div className="border-t pt-2">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Highlighter className="h-3 w-3" />
                  Highlight
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onApplyHighlightColor(null);
                    setOpenMenu(null);
                  }}
                  className="hover:text-foreground underline cursor-pointer"
                >
                  None
                </button>
              </div>
              <div className="grid grid-cols-8 gap-1">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onApplyHighlightColor(c.value);
                      setOpenMenu(null);
                    }}
                    className="h-5 w-5 rounded border border-border/60 cursor-pointer hover:scale-110 transition-transform"
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <span className="mx-1 h-4 w-px bg-border" />

      {/* Alignment Dropdown */}
      <div className="relative">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Alignment"
          onMouseDown={(e) => {
            e.preventDefault();
            toggleMenu("align");
          }}
        >
          <AlignLeft className="h-3.5 w-3.5" />
        </Button>
        {openMenu === "align" && (
          <div className="absolute left-0 top-full z-40 mt-1 flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Align left"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onExecFormat("justifyLeft");
                setOpenMenu(null);
              }}
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Align center"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onExecFormat("justifyCenter");
                setOpenMenu(null);
              }}
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Align right"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onExecFormat("justifyRight");
                setOpenMenu(null);
              }}
            >
              <AlignRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {/* Lists & Indentation */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Bullet list"
        onMouseDown={(e) => e.preventDefault()}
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
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("insertOrderedList")}
      >
        <ListOrdered className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Decrease indent"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("outdent")}
      >
        <IndentDecrease className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Increase indent"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("indent")}
      >
        <IndentIncrease className="h-3.5 w-3.5" />
      </Button>

      <span className="mx-1 h-4 w-px bg-border" />

      {/* Insert & Clear */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Insert link"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onInsertLink}
      >
        <Link2 className="h-3.5 w-3.5" />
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
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => inlineImageInputRef.current?.click()}
      >
        <ImageIcon className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        title="Clear formatting"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onExecFormat("removeFormat")}
      >
        <RemoveFormatting className="h-3.5 w-3.5" />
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
