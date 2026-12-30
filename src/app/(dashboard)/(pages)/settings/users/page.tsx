import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { poolWhere, teamQueueProgress } from "@/lib/leads/queue";
import { formatNumber } from "@/lib/leads/summary";
import { getAutoTransferNumber, getQueueBatchSize, getTransferTemplateId, isQueueOn, SETTINGS } from "@/lib/settings";
import {
  addTransferNumber, createUser, releaseAgentQueue, removeTransferNumber, updateQueueSettings, updateTransferSettings, updateUser,
} from "../actions";

import { KeepSelect } from "@/components/keep-select";
import { PasswordInput } from "@/components/password-input";
import { isOnline } from "@/lib/online";
import { NumberPicker } from "./number-picker";
import { OnlineBadge, OnlineProvider } from "./online-badge";
import { QueueSwitch } from "./queue-switch";

export const metadata = { title: "Team · Visa Leads CRM" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireAdmin();
  const tab = (await searchParams).tab === "leads" ? "leads" : "users"; // in the address, so a refresh keeps it
  const [users, brands, batchSize, queueOn, progress, waiting, autoNumber, transferTemplateId, templates, numbers] = await Promise.all([
    db.user.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { brands: true, transferNumbers: { select: { numberId: true } } },
    }),
    db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getQueueBatchSize(),
    isQueueOn(),
    teamQueueProgress(),
    db.lead.count({ where: poolWhere() }),
    getAutoTransferNumber(),
    getTransferTemplateId(),
    db.messageTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, paramCount: true } }),
    db.transferNumber.findMany({
      orderBy: { createdAt: "asc" },
      include: { users: { select: { user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } } },
    }),
  ]);
  const numberOptions = numbers.map((n) => ({ id: n.id, display: formatNumber(n.number), label: n.label }));

  const BrandBoxes = ({ selected }: { selected: string[] }) => (
    <div className="flex flex-wrap gap-3 text-sm">
      {brands.map((b) => (
        <label key={b.id} className="flex items-center gap-1">
          <input type="checkbox" name="brandIds" value={b.id} defaultChecked={selected.includes(b.id)} /> {b.name}
        </label>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Team</h1>
      <nav className="flex w-fit gap-1 rounded-full bg-panel-2 p-1 text-sm font-medium" aria-label="Team sections">
        {([["users", "Users"], ["leads", "Leads settings"]] as const).map(([id, label]) => (
          <Link
            key={id}
            href={id === "users" ? "/settings/users" : `/settings/users?tab=${id}`}
            aria-current={tab === id ? "page" : undefined}
            className={`rounded-full px-4 py-1.5 transition-colors ${tab === id ? "bg-wa/20 text-wa" : "text-ink-2 hover:text-ink"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "leads" && (
      <>
      <section className="card max-w-2xl" aria-label="Queue settings">
        <h2 className="mb-2 font-semibold">Lead queue</h2>
        <QueueSwitch on={queueOn} batchSize={batchSize} />
        <ActionForm action={updateQueueSettings} submitLabel="Save queue settings">
          <label className="flex items-center gap-3 text-sm">
            <span className="w-56">Leads per agent at a time</span>
            <input name="queueBatchSize" type="number" min={SETTINGS.queueBatchSize.min} max={SETTINGS.queueBatchSize.max} defaultValue={batchSize} className="input w-24" aria-label="Batch size" />
          </label>
          <p className="text-xs text-slate-500">
            {waiting} lead{waiting === 1 ? "" : "s"} waiting in the pool now. Unfinished queue leads go back to the pool at midnight (Pakistan time).
          </p>
        </ActionForm>
      </section>

      <section className="card max-w-2xl" aria-label="Chat transfer settings">
        <h2 className="mb-1 font-semibold">Chat transfer</h2>
        <p className="mb-3 text-sm text-slate-500">
          Chats can be moved from the brand&apos;s CRM number to a team WhatsApp number that isn&apos;t connected to the CRM.
          The bot&apos;s automatic transfers (after the Documents step) go to this number:
        </p>
        <ActionForm action={updateTransferSettings} submitLabel="Save transfer settings">
          <label className="flex flex-wrap items-center gap-3 text-sm">
            <span className="w-56">Auto-transfer number</span>
            <input
              name="autoTransferNumber"
              defaultValue={autoNumber}
              className="input w-60"
              placeholder="e.g. 0300 1234567"
              aria-label="Auto-transfer number"
            />
            {autoNumber && <span className="text-xs text-slate-500">{formatNumber(autoNumber)}</span>}
          </label>
          <label className="flex flex-wrap items-center gap-3 text-sm">
            <span className="w-56">Template when the 24h window is closed</span>
            <select name="transferTemplateId" defaultValue={transferTemplateId} className="input w-60" aria-label="Transfer template">
              <option value="">None (don&apos;t tell the client)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-500">
            Inside the 24-hour window the client gets the &ldquo;transfer message&rdquo; from Bot → Messages (free). After it, only a
            Meta-approved template can be sent; its values are filled in order: client name, brand, new number with link.
          </p>
        </ActionForm>
      </section>

      <section className="card max-w-2xl" aria-label="Transfer numbers">
        <h2 className="mb-1 font-semibold">Transfer numbers</h2>
        <p className="mb-3 text-sm text-slate-500">
          Team WhatsApp numbers that chats can be moved to (not connected to the CRM). Add them here, then choose who can use each one
          from the dropdown under that person on the Users tab.
        </p>
        {numbers.length === 0 && <p className="mb-3 text-sm text-slate-500">No numbers yet.</p>}
        <ul className="mb-3 space-y-1" data-testid="number-list">
          {numbers.map((n) => (
            <li key={n.id} className="flex items-center gap-2 rounded-lg bg-panel-2 py-1.5 pl-3 pr-1.5 text-sm">
              <span>{formatNumber(n.number)}</span>
              {n.label && <span className="text-xs text-slate-500">{n.label}</span>}
              <span className="ml-auto text-right text-xs text-slate-500">{n.users.map((x) => x.user.name).join(", ") || "Nobody yet"}</span>
              <form action={removeTransferNumber.bind(null, n.id)}>
                <button className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 hover:bg-panel-3 hover:text-red-600" type="submit" aria-label={`Remove ${formatNumber(n.number)}`} title="Remove from the list and from everyone who has it">×</button>
              </form>
            </li>
          ))}
        </ul>
        <ActionForm action={addTransferNumber} submitLabel="Add number" resetOnSuccess className="flex flex-wrap items-center gap-2">
          <input name="number" className="input w-52" placeholder="0300 1234567" aria-label="New transfer number" />
          <input name="label" className="input w-40" placeholder="Name, e.g. Sales" aria-label="Number name" />
        </ActionForm>
      </section>

      </>
      )}

      {tab === "users" && (
      <>
      <p className="text-sm text-slate-500">Admins see every brand. Agents see the brands ticked below, plus any lead assigned to them.</p>

      <section className="card max-w-2xl" aria-label="Add a team member">
        <h2 className="mb-2 font-semibold">Add a team member</h2>
        <ActionForm action={createUser} submitLabel="Create user" resetOnSuccess>
          <div className="grid gap-2 md:grid-cols-2">
            <input name="name" className="input" placeholder="Full name" aria-label="Full name" />
            <input name="email" type="email" className="input" placeholder="Email" aria-label="Email" />
            <PasswordInput name="password" placeholder="Password (admins: min 10 characters)" autoComplete="new-password" aria-label="Password" />
            <select name="role" defaultValue="AGENT" className="input" aria-label="Role">
              <option value="AGENT">Agent</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
          <BrandBoxes selected={[]} />
          <NumberPicker options={numberOptions} selected={[]} who="the new user" clearOnReset />
        </ActionForm>
      </section>

      <OnlineProvider initial={users.filter((u) => u.active && isOnline(u.lastSeenAt)).map((u) => u.id)}>
      {users.map((u) => {
        const q = progress.get(u.id);
        return (
        <section key={u.id} className="card">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="font-medium">{u.name}</span>
            <span className="text-sm text-slate-500">{u.email}</span>
            {u.role === "AGENT" && u.active && <OnlineBadge userId={u.id} />}
            {!u.active && <span className="rounded bg-slate-200 px-2 text-xs">inactive</span>}
            {u.id === me.id && <span className="rounded bg-sky-100 px-2 text-xs text-sky-800">you</span>}
            {u.role === "AGENT" && (
              <span className="ml-auto flex items-center gap-2 text-xs text-slate-600" data-testid="agent-queue-progress">
                Today: {q?.doneToday ?? 0} done · {q?.open ?? 0} in queue
                {(q?.open ?? 0) > 0 && (
                  <form action={releaseAgentQueue.bind(null, u.id)}>
                    <button className="btn btn-sm" type="submit" title="Put this agent's unfinished leads back in the pool now">
                      Release
                    </button>
                  </form>
                )}
              </span>
            )}
          </div>
          <ActionForm action={updateUser.bind(null, u.id)} className="space-y-2">
            <div className="grid max-w-2xl gap-2 md:grid-cols-2">
              <label className="label">Name
                <input name="name" defaultValue={u.name} required minLength={2} maxLength={60} autoComplete="off" className="input mt-1" />
              </label>
              <label className="label">Login email
                <input name="email" type="email" defaultValue={u.email} required autoComplete="off" className="input mt-1" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <KeepSelect name="role" value={u.role} className="input w-32" aria-label="Role">
                <option value="AGENT">Agent</option>
                <option value="ADMIN">Admin</option>
              </KeepSelect>
              <label className="flex items-center gap-1"><input type="checkbox" name="active" defaultChecked={u.active} /> Active</label>
              <input
                name="alertEmail"
                type="email"
                defaultValue={u.alertEmail ?? ""}
                className="input w-64"
                placeholder={`Warnings email (default ${u.email})`}
                aria-label="Warning email"
                title="Where this person's warnings go, e.g. chats about to pass 24 hours"
              />
            </div>
            <BrandBoxes selected={u.brands.map((b) => b.brandId)} />
            <NumberPicker options={numberOptions} selected={u.transferNumbers.map((n) => n.numberId)} who={u.name} />
            <div className="max-w-md">
              <label htmlFor={`password-${u.id}`} className="label">Change password</label>
              <PasswordInput id={`password-${u.id}`} name="password" placeholder="Type a new password, or leave empty to keep the old one" autoComplete="new-password" />
            </div>
          </ActionForm>
        </section>
        );
      })}
      </OnlineProvider>
      </>
      )}
    </div>
  );
}
