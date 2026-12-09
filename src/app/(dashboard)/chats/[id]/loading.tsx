// Shown at once while a chat opens: header and a few message bubbles.
export default function Loading() {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-label="Loading chat">
      <div className="flex items-center gap-3 bg-panel-2 px-3 py-2.5">
        <div className="h-10 w-10 animate-pulse rounded-full bg-panel-3" />
        <div className="space-y-2">
          <div className="h-4 w-40 animate-pulse rounded bg-panel-3" />
          <div className="h-3 w-64 animate-pulse rounded bg-panel-3/70" />
        </div>
      </div>
      <div className="chat-wallpaper flex min-h-0 flex-1 flex-col gap-3 p-6">
        <div className="h-12 w-2/5 animate-pulse self-start rounded-lg bg-bubble-in" />
        <div className="h-16 w-1/2 animate-pulse self-end rounded-lg bg-bubble-out/70" />
        <div className="h-10 w-1/3 animate-pulse self-start rounded-lg bg-bubble-in" />
      </div>
      <div className="h-[62px] bg-panel-2" />
    </div>
  );
}
