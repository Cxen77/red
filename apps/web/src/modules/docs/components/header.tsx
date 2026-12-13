import { ArrowUpRightIcon, GithubLogoIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { LogoMark } from "@/components/common/logo";
import { cn } from "@/lib/utils";
import { StartLink } from "@/modules/landing/components/start-link";
import { GITHUB_URL } from "@/modules/marketing/constants";
import { Search } from "./search";

const LINK =
  "flex h-16 items-center px-3 text-[14px] text-[#a1a1a1] transition-colors duration-150 hover:text-[#ededed]";

/** The docs header, laid out like nextjs.org's: brand, sections, then search and actions. */
export function DocsHeader() {
  return (
    <header className="sticky top-0 z-40 bg-[#0a0a0a]">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center px-4 md:px-6">
        <Link href="/" aria-label="IncidentLens home" className="flex items-center gap-2 pr-2">
          <LogoMark className="size-5" />
          <span className="text-[15px] font-medium tracking-[-0.02em] text-[#ededed]">IncidentLens</span>
        </Link>
        <span aria-hidden className="px-1 text-[#3d3d3d] max-sm:hidden">
          /
        </span>
        <nav aria-label="Site" className="ml-2 flex items-center max-sm:hidden">
          <Link href="/docs" aria-current="page" className={cn(LINK, "text-[#ededed]")}>
            Docs
          </Link>
          <Link href="/" className={LINK}>
            Product
          </Link>
          <a
            href={`${GITHUB_URL}/issues`}
            target="_blank"
            rel="noreferrer"
            className={cn(LINK, "gap-0.5")}
          >
            Issues
            <ArrowUpRightIcon aria-hidden className="size-3" />
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Search />
          <StartLink
            bare
            signedInLabel="Dashboard"
            className="flex h-8 items-center rounded-md bg-[#ededed] px-3 text-[14px] font-medium text-[#0a0a0a] transition-[background-color,scale] duration-150 hover:bg-white active:scale-[0.97]"
          >
            Get started
          </StartLink>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="IncidentLens on GitHub"
            className="flex size-8 items-center justify-center rounded-md text-[#ededed] transition-colors duration-150 hover:bg-white/[0.08]"
          >
            <GithubLogoIcon aria-hidden weight="fill" className="size-5" />
          </a>
        </div>
      </div>
    </header>
  );
}
