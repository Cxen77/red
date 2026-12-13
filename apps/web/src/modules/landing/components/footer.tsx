import { MARK } from "@/components/common/logo";
import { HOSTED } from "@/lib/hosted";
import { cn } from "@/lib/utils";
import { DOCS_URL, GITHUB_URL } from "@/modules/marketing/constants";
import { Beams } from "./beams";
import { Container } from "./ui";

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";

const COLS = [
  {
    title: "Product",
    links: [
      ["How it works", "#how-it-works"],
      ["Detection", "#detection"],
      ["Proof", "#proof"],
      ["Recovery", "#recovery"],
      ...(HOSTED ? [["Pricing", "/pricing"]] : []),
      ["FAQ", "#faq"],
    ],
  },
  {
    title: "Integrations",
    links: [
      ["Sources", "#sources"],
      ["Models", "#models"],
      ["Delivery", "#delivery"],
    ],
  },
  {
    title: "Resources",
    links: [
      ["Docs", DOCS_URL],
      ["Quick start", `${DOCS_URL}/quick-start`],
      ["Report an issue", `${GITHUB_URL}/issues`],
      ...(HOSTED && CONTACT ? [["Contact", `mailto:${CONTACT}`]] : []),
    ],
  },
  {
    title: "Project",
    links: [
      ["GitHub", GITHUB_URL],
      ["Apache 2.0 license", `${GITHUB_URL}/blob/main/LICENSE`],
      ...(HOSTED
        ? [
            ["Terms", "/terms"],
            ["Privacy", "/privacy"],
            ["Refunds and cancellation", "/refunds"],
          ]
        : []),
    ],
  },
];

/** The pixel H, pressed into the page like the wordmark beside it. */
function EmbossedMark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 10"
      shapeRendering="crispEdges"
      className="mb-[0.02em] size-[0.72em] shrink-0 [filter:drop-shadow(-1px_-1px_0_rgb(255_255_255/0.09))_drop-shadow(2px_2px_2px_rgb(0_0_0/0.65))_drop-shadow(0_2px_6px_rgb(0_0_0/0.6))]"
    >
      {MARK.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#1c1f1d" />
          ),
        ),
      )}
    </svg>
  );
}

/**
 * `base` prefixes the in-page links, so a footer on another page leads back to the landing.
 * `bare` keeps only the link columns, for pages like the docs where the wordmark and the dawn
 * would be too much.
 */
export function Footer({ base = "", bare = false }: { base?: string; bare?: boolean }) {
  return (
    <footer className={cn("relative overflow-hidden", !bare && "l-rule")}>
      <Container
        className={cn(
          "relative z-[1] grid grid-cols-2 gap-x-6 gap-y-10 pt-16 sm:grid-cols-4",
          bare && "pb-16",
        )}
      >
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="inline-block text-[14px] leading-5 text-[#b8b8b8]">
              {c.title}
              <span
                aria-hidden
                className="mt-2 block h-px w-6 bg-[linear-gradient(90deg,#f97316,transparent)]"
              />
            </p>
            <ul className="mt-5 flex flex-col gap-2">
              {c.links.map(([label, href]) => (
                <li key={label}>
                  <a
                    href={href!.startsWith("#") ? base + href : href}
                    {...(href!.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                    className="text-[14px] leading-6 text-[#969696] transition-colors duration-150 hover:text-[var(--l-text)]"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>

      {!bare && (
        <div className="relative mt-24">
          <Container className="relative z-[1]">
            <span className="sr-only">IncidentLens</span>
            {/* Mark plus wordmark fill the container exactly: the pair is 6.8em wide. */}
            <div aria-hidden className="relative translate-y-2 [container-type:inline-size]">
              <div
                className="flex items-end gap-[0.1em] leading-[0.78] select-none"
                style={{ fontSize: "calc(100cqi / 6.8)" }}
              >
                <EmbossedMark />
                <p className="l-emboss font-bold tracking-[-0.04em]" data-text="IncidentLens">
                  <span>IncidentLens</span>
                </p>
              </div>
            </div>
          </Container>
          {/* Dawn: the hero's light again, rising off the bottom of the page. One still frame. */}
          <div
            className="relative z-0 mt-[60px] h-[200px]"
            style={{ background: "linear-gradient(#0a0a0a, #431407 70%, #9a3412)" }}
          >
            <div
              aria-hidden
              className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent,rgb(249_115_22/0.14))]"
            />
            <Beams variant="dawn" still />
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-[120px] bg-[linear-gradient(#0a0a0a,transparent)]"
            />
          </div>
        </div>
      )}
    </footer>
  );
}
