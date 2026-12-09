// Re-created when another chat opens, so it fades in softly.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in h-full">{children}</div>;
}
