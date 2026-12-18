import { Check, Copy } from "lucide-react";
import { useCopy } from "@/components/Term";
import { cn } from "@/lib/utils";

/**
 * The page's one command: a `$` prompt, the command, and a copy button. The
 * hero and the closing Start section show the same `npx testbud audit` in it,
 * so a reader meets the same object in both places.
 */
export function CommandBlock({
  command,
  className,
}: {
  command: string;
  className?: string;
}) {
  const { copied, copy } = useCopy(command);
  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center gap-3 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 font-mono text-[15px]",
        className,
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="select-none text-muted-foreground">$ </span>
        {command}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy command: ${command}`}
        className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden />
        )}
      </button>
    </div>
  );
}
