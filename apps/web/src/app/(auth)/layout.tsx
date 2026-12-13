/** Auth on the landing page's ground: one plain card, centered, nothing else. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="landing flex min-h-screen items-center justify-center bg-[#0a0a0a] px-5 py-16 text-[var(--l-text)]">
      <div className="flex w-full max-w-[440px] flex-col items-center">{children}</div>
    </div>
  );
}
