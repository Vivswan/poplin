// The command that logs a computer in at this dashboard, with the way to copy it: shown where a token is added, and where no token is yet.

import { CopyIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { AccessActions } from "@/access/access-actions";
import { Button } from "@/components/ui/button";

/**
 * Draw the command, with a button with its word: it stands under other words, where a hint would lie over them, and the dialog opens on Name, not here.
 *
 * The address is the one this page was answered from. The space between its two parts is text, so a selection copies the command whole.
 */
export function LoginCommand({ onCopy }: { readonly onCopy: AccessActions["copyCommand"] }): ReactNode {
  const [run, server] = ["npx poplin login", `--server ${window.location.origin}`];
  const command = `${run} ${server}`;

  return (
    <span className="flex min-w-0 items-center gap-1">
      <code className="flex min-w-0 flex-1 flex-wrap rounded-md border bg-muted/40 px-2.5 py-1.5 text-left font-mono text-xs" title={command}>
        <span className="whitespace-pre">{run} </span>
        <span className="min-w-0 wrap-anywhere">{server}</span>
      </code>
      <Button type="button" variant="ghost" size="sm" aria-label="Copy the command" className="shrink-0 pointer-coarse:min-h-10" onClick={() => void onCopy(command)}>
        <CopyIcon data-icon="inline-start" />
        Copy
      </Button>
    </span>
  );
}
