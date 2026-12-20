import React from "react";

interface MuxPayMarkProps {
  className?: string;
}

/**
 * Study 03 — "Stepped Prism": Pure monochrome architectural dual-channel conduit.
 * Uses `currentColor` so it adapts instantaneously between Light (#171512) and Dark (#F4F0E6).
 */
export function MuxPayMark({ className = "h-5 w-6" }: MuxPayMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 36 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M2 10.5H16.2L24.5 2H34V10.5H26.4L18.1 19H2V10.5Z"
        fill="currentColor"
      />
      <path
        d="M2 23H10.2L18.5 14.5H34V23H20.4L12.1 31H2V23Z"
        fill="currentColor"
      />
    </svg>
  );
}
