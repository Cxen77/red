import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionConfirm } from "@/modules/actions/components/action-confirm";

export const metadata: Metadata = { title: "Confirm action", robots: { index: false } };

export default function ActionPage() {
  return (
    <Suspense>
      <ActionConfirm />
    </Suspense>
  );
}
