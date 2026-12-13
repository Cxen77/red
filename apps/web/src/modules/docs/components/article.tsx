import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { findPage, href } from "../nav";
import { CONTENT } from "../pages";

/** One docs page: breadcrumb, title, the lead, the body, then the previous and next pages. */
export function DocArticle({ slug }: { slug: string }) {
  const found = findPage(slug);
  const Body = CONTENT[slug];
  if (!found || !Body) return null;
  const { page, prev, next } = found;
  return (
    <article
      id="docs-article"
      data-docs-article={href(slug)}
      tabIndex={-1}
      className="mx-auto flex w-full max-w-[780px] min-w-0 flex-col px-4 outline-none pt-8 pb-12 md:px-8 xl:pt-14"
    >
      <div className="mb-4 flex items-center gap-1.5 text-[14px] leading-5 max-xl:hidden">
        <span className="text-[#a1a1a1]">{page.group}</span>
        <CaretRightIcon aria-hidden className="size-3 text-[#a1a1a1]" />
        <span className="font-medium text-[#ededed]">{page.title}</span>
      </div>
      <h1 className="mb-8 text-[40px] leading-[48px] font-[450] tracking-[-0.05em] text-balance text-[#ededed] max-md:text-[32px] max-md:leading-10">
        {page.title}
      </h1>
      <div className="docs-prose">
        <p>{page.description}</p>
        <Body />
      </div>
      <nav
        aria-label="Pages"
        className="mt-8 grid grid-cols-2 gap-4 border-t border-white/[0.14] pt-6"
      >
        {prev ? (
          <Link
            href={href(prev.slug)}
            className="group grid w-fit grid-cols-[auto_1fr] items-center gap-x-1.5 gap-y-1"
          >
            <span className="col-start-2 text-[14px] leading-5 text-[#a1a1a1]">Previous</span>
            <CaretLeftIcon
              aria-hidden
              className="size-4 text-[#ededed] transition-transform duration-150 group-hover:-translate-x-0.5"
            />
            <span className="font-medium text-[#ededed]">{prev.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link
            href={href(next.slug)}
            className="group grid w-fit grid-cols-[1fr_auto] items-center gap-x-1.5 gap-y-1 justify-self-end text-right"
          >
            <span className="text-[14px] leading-5 text-[#a1a1a1]">Next</span>
            <span />
            <span className="font-medium text-[#ededed]">{next.title}</span>
            <CaretRightIcon
              aria-hidden
              className="size-4 text-[#ededed] transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </Link>
        )}
      </nav>
    </article>
  );
}
