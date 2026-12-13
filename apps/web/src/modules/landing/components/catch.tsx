import {
  BugIcon,
  ChartLineUpIcon,
  ClockIcon,
  GitMergeIcon,
  MagnifyingGlassIcon,
  StackIcon,
  TelegramLogoIcon,
} from "@phosphor-icons/react/dist/ssr";
import { BrandLogo } from "@/modules/marketing/components/brand-logo";
import { STEPS, STORY } from "../story";
import { Chip, Container, SectionHead, type STATUS, Status } from "./ui";

type Event = {
  icon: React.ReactNode;
  status: string;
  tone: keyof typeof STATUS;
  at: string;
  lines: React.ReactNode[];
};

const ICON = "size-4 text-[#bdbdbd]";
const Code = ({ children }: { children: React.ReactNode }) => (
  <span className="mono text-[13px] text-[#d4d4d4]">{children}</span>
);
const Word = ({ children }: { children: React.ReactNode }) => (
  <span className="text-[var(--l-dim)]">{children}</span>
);

const EVENTS: Event[] = [
  {
    icon: <BugIcon aria-hidden className={ICON} />,
    status: "Error",
    tone: "red",
    at: STEPS[0].at,
    lines: [
      <>
        <Chip mono>TypeError</Chip> <Word>on</Word> <Code>POST {STORY.route}</Code>{" "}
        <Word>from</Word>{" "}
        <Chip>
          <BrandLogo name="vercel" className="size-3 brightness-0 invert" />
          Vercel
        </Chip>
      </>,
      <>
        <Word>in</Word> <Code>calcTotal()</Code> <Word>at</Word> <Code>{STORY.file}:18</Code>
      </>,
    ],
  },
  {
    icon: <StackIcon aria-hidden className={ICON} />,
    status: "Grouped",
    tone: "blue",
    at: STEPS[1].at,
    lines: [
      <>
        <Chip mono>{STORY.events} events</Chip> <Word>became one incident</Word>{" "}
        <Chip mono>{STORY.id}</Chip>
      </>,
      <Word key="how">matched by stack fingerprint, not by message</Word>,
    ],
  },
  {
    icon: <ChartLineUpIcon aria-hidden className={ICON} />,
    status: "Spike",
    tone: "amber",
    at: "03:13:12",
    lines: [
      <>
        <Word>5xx rate on</Word> <Chip mono>{STORY.route}</Chip> <Word>is</Word>{" "}
        <Chip mono className="text-[#ff8f91]">
          {STORY.rateAfter}
        </Chip>
      </>,
      <>
        <Word>same hour last week</Word> <Code>{STORY.rateBefore}</Code> <Word>after deploy</Word>{" "}
        <Code>{STORY.prodSha}</Code>
      </>,
    ],
  },
  {
    icon: <MagnifyingGlassIcon aria-hidden className={ICON} />,
    status: "Diagnosed",
    tone: "blue",
    at: STEPS[2].at,
    lines: [
      <>
        <Chip mono>reduce()</Chip> <Word>has no initial value in</Word> <Code>calcTotal()</Code>
      </>,
      <>
        <Word>checked</Word> <Code>{STORY.file}:18</Code>
      </>,
      <>
        <Word>production</Word> <Code>{STORY.prodSha}</Code> <Word>·</Word> <Chip mono>97%</Chip>{" "}
        <Word>verified</Word>
      </>,
    ],
  },
  {
    icon: <GitMergeIcon aria-hidden className={ICON} />,
    status: "Merged",
    tone: "mint",
    at: STEPS[5].at,
    lines: [
      <>
        <Chip mono>PR #{STORY.pr}</Chip> <Word>merged from</Word>{" "}
        <Chip>
          <TelegramLogoIcon aria-hidden weight="fill" className="size-3.5" />
          Telegram
        </Chip>
      </>,
      <Word key="after">after it reproduced 3/3 and CI passed</Word>,
    ],
  },
];

/** The incident feed as it reads in the product: each event a status, a time and what it saw. */
function EventLog() {
  return (
    <ol
      role="img"
      aria-label={`IncidentLens events: a TypeError on ${STORY.route} from Vercel, ${STORY.events} events grouped into ${STORY.id}, a 5xx spike to ${STORY.rateAfter} against ${STORY.rateBefore} the same hour last week, a diagnosis, and PR #${STORY.pr} merged from Telegram.`}
      className="pointer-events-none relative flex flex-col select-none"
    >
      {EVENTS.map((e, i) => (
        <li key={e.status + e.at} className="relative grid grid-cols-[36px_minmax(0,1fr)] gap-x-5">
          {i < EVENTS.length - 1 && (
            <span
              aria-hidden
              className="absolute top-10 bottom-1 left-[18px] w-px bg-white/[0.09]"
            />
          )}
          <span className="flex size-9 items-center justify-center rounded-lg border border-white/[0.09] bg-[#111111] shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]">
            {e.icon}
          </span>
          <div className={i < EVENTS.length - 1 ? "pb-8 max-sm:pb-7" : ""}>
            <div className="flex h-9 items-center gap-3">
              <Status tone={e.tone}>{e.status}</Status>
              <span className="mono flex items-center gap-1.5 text-[12px] text-[var(--l-faint)] tabular-nums">
                <ClockIcon aria-hidden className="size-3.5" />
                {e.at}
              </span>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              {e.lines.map((l, k) => (
                <p key={k} className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[14px]">
                  {l}
                </p>
              ))}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Catch() {
  return (
    <section id="detection" className="relative l-rule py-24 max-sm:py-20">
      <Container className="grid gap-12 min-[960px]:grid-cols-12 min-[960px]:gap-12">
        <div className="l-sticky self-start min-[960px]:sticky min-[960px]:top-[120px] min-[960px]:col-span-5">
          <SectionHead
            title={
              <>
                Every error,
                <br />
                with its context
              </>
            }
            body="Repeated errors become one incident. Fixed bugs reopen as regressions. Every route is watched for error-rate and latency jumps"
          />
        </div>
        <div className="min-[960px]:col-span-7">
          <EventLog />
        </div>
      </Container>
    </section>
  );
}
