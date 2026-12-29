import { IconButton } from "@infinitary/ui";

// The small Refresh icon in the panel's top right corner. Its label is the accessible name
// and the words the app shows while the pointer or the keyboard rests on it.
export function RefreshButton({ onClick, label = "Refresh", off }: { onClick: () => void; label?: string; off?: boolean }) {
  return (
    <IconButton label={label} size={24} tone="quiet" off={off} onClick={onClick}>
      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
      </svg>
    </IconButton>
  );
}

// Holds the button at the top right of the body, level with the first line.
export const corner = { position: "absolute", top: -4, right: 0 } as const;
