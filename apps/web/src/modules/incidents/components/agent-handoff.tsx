"use client";

import type { IncidentDetailDTO } from "@hotfix/shared";
import { CopyIcon, RobotIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/common/copy-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorMessage } from "@/lib/api-client";
import { useAgentPrompt } from "../hooks/use-incidents";

function Command({ value }: { value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 px-3 py-2 font-mono text-[12.5px]">
      <span className="truncate">{value}</span>
      <CopyButton value={value} size="icon-xs" label="Copy command" />
    </div>
  );
}

/** Hand the incident to the user's own coding agent, with IncidentLens's diagnosis as the brief. */
export function AgentHandoff({ incident }: { incident: IncidentDetailDTO }) {
  const [open, setOpen] = useState(false);
  const prompt = useAgentPrompt(incident.id, open);
  const ref = incident.shortId;

  async function copyBrief() {
    if (!prompt.data) return;
    try {
      await navigator.clipboard.writeText(prompt.data);
      toast.success("Brief copied. Paste it into your agent.");
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <RobotIcon /> Hand off
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Hand off to your coding agent</DialogTitle>
          <DialogDescription>
            Your agent gets IncidentLens's diagnosis, the stack trace and the proposed diff, and works in
            your own checkout with your own subscription.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="claude" className="mt-2">
          <TabsList>
            <TabsTrigger value="claude">Claude Code</TabsTrigger>
            <TabsTrigger value="codex">Codex</TabsTrigger>
            <TabsTrigger value="cursor">Cursor & others</TabsTrigger>
          </TabsList>
          <TabsContent value="claude" className="grid gap-2 pt-3 text-sm text-muted-foreground">
            Run in the repository:
            <Command value={`npx hotfix-cli fix ${ref} --agent claude`} />
          </TabsContent>
          <TabsContent value="codex" className="grid gap-2 pt-3 text-sm text-muted-foreground">
            Run in the repository:
            <Command value={`npx hotfix-cli fix ${ref} --agent codex`} />
          </TabsContent>
          <TabsContent value="cursor" className="grid gap-2 pt-3 text-sm text-muted-foreground">
            Copy the brief below and paste it into Cursor's agent, Windsurf, Copilot or any other
            assistant. Or print it from the CLI:
            <Command value={`npx hotfix-cli fix ${ref} --print`} />
          </TabsContent>
        </Tabs>
        <div className="mt-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs text-faint">Brief</span>
            <Button size="sm" variant="ghost" onClick={copyBrief} disabled={!prompt.data}>
              <CopyIcon /> Copy brief
            </Button>
          </div>
          <pre className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground scrollbar-thin">
            {prompt.isPending ? (
              <span className="inline-flex items-center gap-2">
                <Spinner className="size-3" /> Preparing the brief…
              </span>
            ) : prompt.isError ? (
              errorMessage(prompt.error)
            ) : (
              prompt.data
            )}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}
