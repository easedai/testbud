import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Copy `text` to the clipboard; `copied` flips for 1.6s as feedback. */
export function useCopy(text: string): { copied: boolean; copy: () => void } {
  const [copied, setCopied] = useState(false);
  function copy(): void {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        toast("Copied");
        setTimeout(() => setCopied(false), 1600);
      },
      () => toast("Could not copy. Select the text instead."),
    );
  }
  return { copied, copy };
}

/** Small "Copy" pill used in terminal chrome and command boxes. */
export function CopyPill({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const { copied, copy } = useCopy(text);
  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copy"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-[#3f3f46] px-2 py-0.5 font-sans text-xs text-[#a1a1aa] transition-colors hover:text-[#e4e4e7]",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Dark terminal card: chrome dots, a title and, given `copyText`, a Copy
 * button over `children`. Output-only windows pass no `copyText`: copying a
 * tool's printed output is never what a reader wants. */
export function Term({
  title = "~/your-repo",
  copyText,
  children,
  className,
}: {
  title?: string;
  copyText?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("term", className)}>
      <div className="-mt-3.5 mb-5 flex items-center gap-[7px] border-b border-[#27272a] pb-3.5">
        <i className="h-[11px] w-[11px] rounded-full bg-[#3f3f46]" />
        <i className="h-[11px] w-[11px] rounded-full bg-[#3f3f46]" />
        <i className="h-[11px] w-[11px] rounded-full bg-[#3f3f46]" />
        <span className="ml-2.5 min-w-0 truncate text-xs text-[#a1a1aa]">
          {title}
        </span>
        {copyText === undefined ? null : (
          <CopyPill
            text={copyText}
            className="ml-auto shrink-0 whitespace-nowrap"
          />
        )}
      </div>
      {children}
    </div>
  );
}
