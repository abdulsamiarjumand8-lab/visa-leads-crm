// Normal scrolling pages (Tasks, Team, Brands, Templates) with page padding.
export default function PagesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-7xl px-4 py-6">{children}</div>
    </div>
  );
}
