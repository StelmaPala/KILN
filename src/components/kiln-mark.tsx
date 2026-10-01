import { cn } from "@/lib/utils";

export function KilnMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-9", className)}
      aria-hidden="true"
    >
      <rect
        x="2.5"
        y="2.5"
        width="27"
        height="27"
        rx="8"
        className="fill-card stroke-border"
        strokeWidth="1.2"
      />
      <rect x="8" y="18" width="2.4" height="6" rx="1.2" className="fill-primary" />
      <rect x="12.2" y="12" width="2.4" height="12" rx="1.2" className="fill-primary" />
      <rect x="16.4" y="8" width="2.4" height="16" rx="1.2" className="fill-primary" />
      <rect x="20.6" y="14" width="2.4" height="10" rx="1.2" className="fill-primary" />
    </svg>
  );
}
