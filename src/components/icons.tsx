// Small line icons used across the app (24×24, inherit the text colour).
type P = { className?: string; title?: string };

function Svg({ className = "h-5 w-5", title, children }: P & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

export const ChatIcon = (p: P) => (
  <Svg {...p}><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l2-5.5A8.4 8.4 0 1 1 21 11.5z" /></Svg>
);
export const TasksIcon = (p: P) => (
  <Svg {...p}><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></Svg>
);
export const TeamIcon = (p: P) => (
  <Svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></Svg>
);
export const BotIcon = (p: P) => (
  <Svg {...p}><rect x="4" y="8" width="16" height="12" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01M9.5 17h5" /></Svg>
);
export const BrandIcon = (p: P) => (
  <Svg {...p}><path d="M3 9l2-5h14l2 5" /><path d="M4 9v11h16V9" /><path d="M3 9h18" /><path d="M10 20v-5h4v5" /></Svg>
);
export const ProfileIcon = (p: P) => (
  <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2.5" /><path d="M5.5 16a3.5 3.5 0 0 1 7 0M15 9h3M15 13h3" /></Svg>
);
export const TemplateIcon = (p: P) => (
  <Svg {...p}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></Svg>
);
export const TransferIcon = (p: P) => (
  <Svg {...p}><path d="M7 17L17 7M9 7h8v8" /><path d="M4 20h16" /></Svg>
);
export const ArrowUpRightIcon = (p: P) => (
  <Svg {...p}><path d="M7 17L17 7M8 7h9v9" /></Svg>
);
export const CheckIcon = (p: P) => (
  <Svg {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
);
export const LogoutIcon = (p: P) => (
  <Svg {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></Svg>
);
export const PaperclipIcon = (p: P) => (
  <Svg {...p}><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9" /></Svg>
);
export const MicIcon = (p: P) => (
  <Svg {...p}><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" /></Svg>
);
export const SendIcon = (p: P) => (
  <svg viewBox="0 0 24 24" className={p.className ?? "h-5 w-5"} aria-hidden="true" fill="currentColor">
    <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
  </svg>
);
export const PhotoIcon = (p: P) => (
  <Svg {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></Svg>
);
export const DocIcon = (p: P) => (
  <Svg {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></Svg>
);
export const PlayIcon = (p: P) => (
  <svg viewBox="0 0 24 24" className={p.className ?? "h-5 w-5"} aria-hidden="true" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z" /></svg>
);
export const PauseIcon = (p: P) => (
  <svg viewBox="0 0 24 24" className={p.className ?? "h-5 w-5"} aria-hidden="true" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
);
export const DownloadIcon = (p: P) => (
  <Svg {...p}><path d="M12 3v12M7 10l5 5 5-5M4 20h16" /></Svg>
);
export const TrashIcon = (p: P) => (
  <Svg {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>
);
export const CloseIcon = (p: P) => (
  <Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>
);
export const BackIcon = (p: P) => (
  <Svg {...p}><path d="M19 12H5M11 18l-6-6 6-6" /></Svg>
);
export const SearchIcon = (p: P) => (
  <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></Svg>
);
export const FilterIcon = (p: P) => (
  <Svg {...p}><path d="M4 5h16l-6 8v6l-4-2v-4z" /></Svg>
);
export const InfoIcon = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></Svg>
);
export const PhoneIcon = (p: P) => (
  <Svg {...p}><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z" /></Svg>
);
export const LockIcon = (p: P) => (
  <Svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>
);

export const EyeIcon = (p: P) => (
  <Svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Svg>
);
export const EyeOffIcon = (p: P) => (
  <Svg {...p}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /><path d="M4 4l16 16" /></Svg>
);

/** Message ticks: one grey (sent), two grey (delivered), two blue (read), clock (sending). */
export function Ticks({ status }: { status: string }) {
  if (status === "QUEUED") {
    return (
      <svg viewBox="0 0 16 16" className="inline h-3.5 w-3.5" aria-label="Sending" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="8" cy="8" r="5.5" /><path d="M8 5v3l2 1.5" />
      </svg>
    );
  }
  if (status === "FAILED") return <span aria-label="Not sent" className="text-red-600">!</span>;
  const two = status === "DELIVERED" || status === "READ";
  return (
    <svg
      viewBox="0 0 18 12"
      className={`inline h-3 w-[18px] ${status === "READ" ? "text-tick-read" : ""}`}
      aria-label={status === "READ" ? "Read" : two ? "Delivered" : "Sent"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1.5 6.5l3 3 6.5-7" />
      {two && <path d="M7.5 9.5l.5.5 6.5-7.5" />}
    </svg>
  );
}
