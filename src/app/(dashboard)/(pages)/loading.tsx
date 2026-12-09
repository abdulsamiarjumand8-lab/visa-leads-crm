// Shown at once while a page (Tasks, Team, Bot, Transfers…) loads.
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-48 rounded-lg bg-panel-2" />
      <div className="h-4 w-96 max-w-full rounded bg-panel-2" />
      <div className="h-40 rounded-2xl bg-panel-2/70" />
      <div className="h-40 rounded-2xl bg-panel-2/70" />
    </div>
  );
}
