import Link from "next/link";
import { Logo } from "@/components/common/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-dots px-4 text-center">
      <Logo />
      <div className="surface-card px-10 py-10">
        <div className="t-13 text-faint">404</div>
        <h1 className="t-28 mt-4 font-medium">Nothing to fix here.</h1>
        <p className="mt-3 text-muted-foreground">
          This page doesn't exist, and no PR can change that.
        </p>
        <Button asChild className="mt-6">
          <Link href="/">Back home</Link>
        </Button>
      </div>
    </div>
  );
}
