import { useEffect, useId, useRef, useState, type Ref } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  SquareTerminal,
} from "lucide-react";
import { cn } from "../designSystem/cn";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../designSystem/tabs";
import { copyText } from "../../utils/copyText";
import {
  CODING_AGENTS,
  agentStepsAsText,
  firstMessageToAgent,
  type CodingAgent,
} from "../../hooks/codingAgents";
import { CardButton, cardButtonClass } from "./SetupStopped";

/** Where the person is: the proposal's own address, which names the site. */
function siteUrlHere(): string {
  return window.location.origin;
}

/**
 * The card when the first version is ready: what the person goes on with.
 * It waits for them, however long.
 */
export function ReadyCard({
  onContinue,
  onTakeTour,
  agentsOpen,
  onAgentsOpen,
}: {
  /** The card goes into the assistant. */
  onContinue: () => void;
  /** `null` where the tour is not offered. */
  onTakeTour: (() => void) | null;
  /** The coding agents' panel is shown in the card, in place of the rest. */
  agentsOpen: boolean;
  onAgentsOpen: (open: boolean) => void;
}) {
  // The panel takes the place of the button that opened it, and back: the
  // focus goes with it, or a keyboard is left at the top of the page.
  const back = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(agentsOpen);
  useEffect(() => {
    if (wasOpen.current === agentsOpen) return;
    wasOpen.current = agentsOpen;
    (agentsOpen ? back : opener).current?.focus();
  }, [agentsOpen]);
  if (agentsOpen) {
    return (
      <div className="flex flex-col gap-3" data-testid="setup-card-ready">
        <div className="-mx-[18px] h-px bg-border-float" />
        <div className="flex items-center gap-3">
          <button
            ref={back}
            type="button"
            onClick={() => onAgentsOpen(false)}
            className="-ml-1.5 inline-flex h-8 items-center gap-1 rounded-lg pl-1 pr-2 text-[13px] text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
          >
            <ChevronLeft size={15} aria-hidden="true" /> Back
          </button>
          <b className="text-sm font-semibold">Use your own coding agent</b>
        </div>
        <CodingAgentSteps />
        <div>
          <CardButton onClick={onContinue}>
            Continue in the assistant
          </CardButton>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5" data-testid="setup-card-ready">
      <div className="-mx-[18px] mb-1 h-px bg-border-float" />
      <div className="flex items-center gap-2.5 text-sm" role="status">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-[#38cd98] text-[#08130e]">
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </span>
        <b className="font-semibold">Your site is ready</b>
      </div>
      <p className="m-0 text-[12.5px] leading-normal text-fg-secondary">
        Nothing is live until you press Publish.
      </p>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
        <CardButton primary onClick={onContinue}>
          Continue in the assistant
        </CardButton>
        {onTakeTour !== null && <TourButton onClick={onTakeTour} />}
      </div>
      <div className="-mx-[18px] mt-1.5 h-px bg-border-float" />
      <AgentsRow ref={opener} onClick={() => onAgentsOpen(true)} />
    </div>
  );
}

function TourButton({ onClick }: { onClick: () => void }) {
  return (
    <CardButton onClick={onClick}>
      Take a tour
      <span className="font-normal text-fg-secondary-alt">1 minute</span>
    </CardButton>
  );
}

/** The quiet way to a coding agent: most people here do not have one. */
function AgentsRow({
  ref,
  onClick,
  open,
}: {
  ref?: Ref<HTMLButtonElement>;
  onClick: () => void;
  /** Given where it folds its panel out below itself. */
  open?: boolean;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className="-mx-2 flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-bg-float-raised"
    >
      <SquareTerminal
        size={16}
        aria-hidden="true"
        className="shrink-0 text-fg-secondary"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13px] font-medium">
          Use your own coding agent
        </span>
        <span className="text-xs text-fg-secondary-alt">
          Claude Code, Codex, Cursor…
        </span>
      </span>
      <ChevronRight
        size={15}
        aria-hidden="true"
        className={cn(
          "shrink-0 text-fg-secondary-alt transition-transform",
          open === true && "rotate-90",
        )}
      />
    </button>
  );
}

/**
 * The same choices in the chat, under "Your site is ready", for the person
 * who closed the card before it was. Going on in the assistant is where they
 * are, so that one is not here.
 */
export function ReadyChoicesInChat({
  onTakeTour,
}: {
  onTakeTour: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      data-testid="setup-ready-choices"
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-primary px-3.5 py-2"
    >
      {onTakeTour !== null && (
        <div className="pt-1">
          <TourButton onClick={onTakeTour} />
        </div>
      )}
      <AgentsRow open={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="pb-2">
          <CodingAgentSteps />
        </div>
      )}
    </div>
  );
}

/** Two steps per agent: connect it to Val Build, and what to ask it first. */
function CodingAgentSteps() {
  const siteUrl = siteUrlHere();
  return (
    <Tabs
      defaultValue={CODING_AGENTS[0].id}
      className="min-w-0"
      data-testid="coding-agents"
    >
      <TabsList className="h-auto max-w-full justify-start gap-0.5 overflow-x-auto rounded-lg bg-bg-float-raised p-0.5">
        {CODING_AGENTS.map((agent) => (
          <TabsTrigger
            key={agent.id}
            value={agent.id}
            className="rounded-md px-2.5 py-1 text-[12.5px] text-fg-secondary data-[state=active]:bg-bg-float data-[state=active]:text-fg-primary"
          >
            {agent.name}
          </TabsTrigger>
        ))}
      </TabsList>
      {CODING_AGENTS.map((agent) => (
        <TabsContent
          key={agent.id}
          value={agent.id}
          className="mt-3 flex min-w-0 flex-col gap-3 data-[state=inactive]:hidden"
        >
          {/* Not done on a phone: the steps go to where they are. */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-fg-secondary sm:hidden">
            Do this on a computer.
            <CopyButton
              label="Copy both steps"
              text={agentStepsAsText(agent, siteUrl)}
            />
          </div>
          <Step number={1} title={agent.connect.title}>
            <Connecting agent={agent} />
          </Step>
          <Step number={2} title={agent.start}>
            <CodeToCopy
              name={`the first message for ${agent.name}`}
              text={firstMessageToAgent(siteUrl)}
            />
          </Step>
          <AgentFoot agent={agent} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

const quiet = "text-xs leading-normal text-fg-secondary";

/** In the agent's own app, and folded under it, without. */
function Connecting({ agent }: { agent: CodingAgent }) {
  const { connect, otherwise } = agent;
  return (
    <>
      {connect.open !== null && (
        <a
          href={connect.open.href}
          target="_blank"
          rel="noreferrer"
          className={cn(cardButtonClass(false), "self-start")}
        >
          {connect.open.label} <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
      <span className={quiet}>{connect.how}</span>
      {connect.address !== null && (
        <CodeToCopy
          name={`the address for ${agent.name}`}
          text={connect.address}
        />
      )}
      {connect.then !== "" && <span className={quiet}>{connect.then}</span>}
      {otherwise !== null && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-fg-secondary hover:text-fg-primary [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={12}
              aria-hidden="true"
              className="transition-transform group-open:rotate-90"
            />
            {otherwise.title}
          </summary>
          <div className="flex min-w-0 flex-col gap-1.5 pt-1.5">
            <CodeToCopy
              name={`the other way for ${agent.name}`}
              text={otherwise.code}
            />
            <span className={quiet}>{otherwise.then}</span>
          </div>
        </details>
      )}
    </>
  );
}

function AgentFoot({ agent }: { agent: CodingAgent }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-fg-secondary-alt">
      Its changes are drafts until they are published.
      {agent.docs !== null && (
        <a
          href={agent.docs.href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-fg-secondary underline-offset-2 hover:underline"
        >
          {agent.docs.label} <ExternalLink size={11} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-2.5">
      <span
        aria-hidden="true"
        className="mt-px grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-bg-float-raised text-[11px] font-semibold tabular-nums text-fg-secondary"
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[13px] [overflow-wrap:anywhere]">{title}</span>
        {children}
      </div>
    </div>
  );
}

function CodeToCopy({ name, text }: { name: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-2 rounded-lg border border-border-float bg-bg-float-raised py-1.5 pl-2.5 pr-1.5">
      <pre className="m-0 min-w-0 flex-1 self-center whitespace-pre-wrap font-mono text-[11.5px] leading-normal [overflow-wrap:anywhere]">
        {text}
      </pre>
      <CopyButton label="Copy" name={`Copy ${name}`} text={text} />
    </div>
  );
}

function CopyButton({
  label,
  name,
  text,
}: {
  label: string;
  /** Which one it is, for a screen reader, where there are several. */
  name?: string;
  text: string;
}) {
  const [copied, setCopied] = useState(false);
  /** The browser refused: the text itself, to copy by hand. */
  const [refused, setRefused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    let ok = false;
    try {
      ok = await copyText(text);
    } catch {
      // Refused, like an answer of `false`.
    }
    setRefused(!ok);
    setCopied(ok);
    if (timer.current !== null) clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(false), 2_000);
  };
  return (
    <>
      <button
        type="button"
        aria-label={copied ? "Copied" : name}
        onClick={() => void copy()}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 self-end rounded-full border border-border-float bg-bg-float px-2.5 text-xs font-medium text-fg-primary hover:brightness-110"
      >
        {copied ? (
          <Check size={12} aria-hidden="true" className="text-[#38cd98]" />
        ) : (
          <Copy size={12} aria-hidden="true" />
        )}
        <span aria-live="polite">{copied ? "Copied" : label}</span>
      </button>
      {refused && <CopyByHand text={text} />}
    </>
  );
}

/** The text, selected, where the browser would not copy it. */
function CopyByHand({ text }: { text: string }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Selected alone, the button keeps the focus, and Ctrl+C copies nothing.
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    // Under what it is in, on a row of its own.
    <div className="flex min-w-0 basis-full flex-col gap-1">
      <label
        htmlFor={id}
        role="alert"
        className="text-xs text-fg-warning-primary-alt"
      >
        Your browser did not let Val copy this. Copy it from here:
      </label>
      <textarea
        ref={field}
        id={id}
        readOnly
        value={text}
        rows={Math.min(6, text.split("\n").length + 1)}
        onFocus={(event) => event.currentTarget.select()}
        className="w-full resize-none rounded-md border border-border-float bg-bg-float px-2 py-1.5 font-mono text-[11.5px] leading-normal text-fg-primary"
      />
    </div>
  );
}
