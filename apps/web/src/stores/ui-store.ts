import { create } from "zustand";
import { persist } from "zustand/middleware";

interface UiState {
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  /** Dismissed the onboarding checklist on the overview page. */
  checklistDismissed: boolean;
  dismissChecklist: () => void;
  /** Wrap long lines in diff + stack trace viewers. */
  wrapCode: boolean;
  toggleWrapCode: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      commandOpen: false,
      setCommandOpen: (commandOpen) => set({ commandOpen }),
      checklistDismissed: false,
      dismissChecklist: () => set({ checklistDismissed: true }),
      wrapCode: false,
      toggleWrapCode: () => set((s) => ({ wrapCode: !s.wrapCode })),
    }),
    {
      name: "hotfix-ui",
      partialize: (s) => ({ checklistDismissed: s.checklistDismissed, wrapCode: s.wrapCode }),
    },
  ),
);
