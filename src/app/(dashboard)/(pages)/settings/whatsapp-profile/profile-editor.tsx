"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandIcon, PhotoIcon } from "@/components/icons";
import { categories, changedFields, MAX_PHOTO_BYTES, profileLimits, type BusinessProfile, type ProfileFields } from "@/lib/meta/profile-fields";

type Brand = { id: string; name: string; waDisplayNumber: string | null };
type ProfileResponse = { profile: BusinessProfile | null; photoConfigured?: boolean; editingEnabled?: boolean; saved?: boolean; warning?: string; error?: string };
const fieldClass = "input mt-1 w-full";

export function WhatsAppProfileEditor({ brands }: { brands: Brand[] }) {
  const [brandId, setBrandId] = useState(brands[0]?.id || "");
  const brand = brands.find((b) => b.id === brandId);
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [draft, setDraft] = useState<ProfileFields | null>(null);
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState("");
  const [photoConfigured, setPhotoConfigured] = useState(false);
  const [editingEnabled, setEditingEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const generation = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const resetPhoto = () => { setPhoto(undefined); if(fileInput.current) fileInput.current.value = ""; };
  const endpoint = "/api/settings/whatsapp-profile/" + encodeURIComponent(brandId);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setProfile(null); setDraft(null); setError(""); setNotice(""); setPhoto(undefined); setConfirming(false);
    setPhotoConfigured(false); setEditingEnabled(false);
    if (!brandId) return;
    setBusy(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data: ProfileResponse = await response.json();
      if (!response.ok || !data.profile) throw new Error(data.error || "Unable to load your WhatsApp profile.");
      if (request !== generation.current) return;
      setProfile(data.profile); setDraft(data.profile);
      setPhotoConfigured(!!data.photoConfigured); setEditingEnabled(!!data.editingEnabled);
    } catch (e) {
      if (request === generation.current) setError(e instanceof Error ? e.message : "Unable to load your WhatsApp profile.");
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }, [brandId, endpoint]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const changes = profile && draft ? changedFields(profile, draft) : {};
  const dirty = !!photo || Object.keys(changes).length > 0;
  const disabled = busy || !editingEnabled;
  function field<K extends keyof ProfileFields>(key: K, value: ProfileFields[K]) {
    setDraft((old) => old ? { ...old, [key]: value } : old);
  }
  async function save() {
    if (!profile || !dirty || disabled) return;
    setBusy(true); setError(""); setNotice(""); setConfirming(false);
    try {
      const form = new FormData();
      form.set("revision", profile.revision);
      form.set("changes", JSON.stringify(changes));
      if (photo) form.set("photo", photo);
      const response = await fetch(endpoint, { method: "POST", headers: { "X-CRM-Profile-Edit": "1" }, body: form });
      const result: ProfileResponse = await response.json();
      if (!response.ok || !result.saved) throw new Error(result.error || "Could not save the WhatsApp profile. Refresh to check the latest status.");
      setProfile(result.profile); setDraft(result.profile); resetPhoto();
      setNotice(result.warning || "Profile saved to WhatsApp. The details below are the latest values returned by Meta.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save. Refresh the profile before trying again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-wa">WhatsApp Business</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">Business profile</h1>
        <p className="mt-2 text-sm text-ink-2">Manage the public profile your customers see on WhatsApp. Changes are saved directly to Meta.</p>
      </div>
      {!brands.length ? <div className="card p-5 text-sm text-ink-2">No active brand has a WhatsApp phone number configured. Set this up in Brands first.</div> : (
        <div className="card flex flex-wrap items-end justify-between gap-4 p-4">
          <label className="label min-w-52 flex-1">Business
            <select className={fieldClass} value={brandId} disabled={busy || dirty} onChange={(event) => setBrandId(event.target.value)}>
              {brands.map((b) => <option value={b.id} key={b.id}>{b.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn" disabled={busy || dirty} onClick={() => void load()}>Refresh from Meta</button>
        </div>
      )}
      {notice && <p role="status" className="rounded-lg border border-wa/40 bg-wa/10 p-3 text-sm text-ink">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-400/50 bg-red-500/10 p-3 text-sm text-ink">{error}</p>}
      {busy && !profile && <p role="status" className="text-sm text-ink-2">Loading WhatsApp profile…</p>}
      {profile && draft && (
        <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); if(dirty && !disabled) setConfirming(true); }}>
          {!editingEnabled && <p className="rounded-lg border border-line p-3 text-sm text-ink-2">Profile editing is disabled in CRM dry-run mode.</p>}
          <section className="card flex flex-col items-center gap-3 p-6 text-center">
            <div className="relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-panel-3 text-ink-2">
              {preview || profile.profile_picture_url ? (
                // Direct display of the HTTPS profile URL returned by Meta, or a local image preview.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview || profile.profile_picture_url} referrerPolicy="no-referrer" alt="WhatsApp profile photo" className="h-full w-full object-cover" />
              ) : <BrandIcon className="h-12 w-12" />}
            </div>
            <div>
              <h2 className="text-xl font-semibold text-ink">{brand?.name}</h2>
              <p className="text-sm text-ink-2">{brand?.waDisplayNumber ? "+" + brand.waDisplayNumber.replace(/^\+/, "") : "WhatsApp phone number"}</p>
            </div>
            <label className="btn inline-flex cursor-pointer items-center gap-2">
              <PhotoIcon /> {photo ? "Replace selected photo" : "Change profile photo"}
              <input ref={fileInput} type="file" accept="image/jpeg,image/png" className="sr-only" disabled={disabled || !photoConfigured}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (!selected) return;
                  if (!["image/jpeg","image/png"].includes(selected.type) || selected.size > MAX_PHOTO_BYTES) {
                    setError("Choose a JPEG or PNG no larger than 5 MB."); resetPhoto(); return;
                  }
                  setError(""); setPhoto(selected);
                }} />
            </label>
            {photo && <button type="button" className="text-sm text-wa underline" disabled={disabled} onClick={resetPhoto}>Undo selected photo</button>}
            <p className="text-xs text-ink-2">{photoConfigured ? "JPEG or PNG, up to 5 MB. Square images work best." : "Photo editing requires the Meta App ID on the CRM server."}</p>
            <p className="text-xs text-ink-2">Display name and number are managed separately in WhatsApp Manager.</p>
          </section>
          <fieldset disabled={disabled} className="card space-y-5 p-5">
            <legend className="sr-only">Business information</legend>
            <h2 className="font-semibold text-ink">Business information</h2>
            <label className="label block">About
              <input className={fieldClass} maxLength={profileLimits.about} value={draft.about} onChange={(e) => field("about", e.target.value)} />
              <span className="mt-1 block text-xs text-ink-2">{draft.about.length}/{profileLimits.about}</span>
            </label>
            <label className="label block">Description
              <textarea rows={4} maxLength={profileLimits.description} className={fieldClass} value={draft.description} onChange={(e) => field("description", e.target.value)} />
              <span className="mt-1 block text-xs text-ink-2">{draft.description.length}/{profileLimits.description}</span>
            </label>
            <label className="label block">Business category
              <select className={fieldClass} value={draft.vertical} onChange={(e) => field("vertical", e.target.value)}>
                {!categories.some(([value]) => value === draft.vertical) && <option value={draft.vertical} disabled>{draft.vertical || "Not specified"}</option>}
                {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </fieldset>
          <fieldset disabled={disabled} className="card space-y-5 p-5">
            <legend className="sr-only">Contact details</legend>
            <h2 className="font-semibold text-ink">Contact details</h2>
            <label className="label block">Business address
              <textarea rows={3} maxLength={profileLimits.address} className={fieldClass} value={draft.address} onChange={(e) => field("address", e.target.value)} />
            </label>
            <label className="label block">Business email
              <input className={fieldClass} type="email" maxLength={profileLimits.email} value={draft.email} onChange={(e) => field("email", e.target.value)} />
            </label>
            {[0,1].map((idx) => <label key={idx} className="label block">Website {idx + 1}
              <input className={fieldClass} type="url" maxLength={profileLimits.website} placeholder="https://example.com" value={draft.websites[idx] || ""}
                onChange={(e) => { const next = [draft.websites[0] || "", draft.websites[1] || ""]; next[idx] = e.target.value; field("websites", next); }} />
            </label>)}
          </fieldset>
          {confirming ? (
            <div role="alertdialog" aria-label="Confirm public WhatsApp profile update" className="card space-y-3 p-4">
              <p className="text-sm text-ink">Save these changes to the public WhatsApp profile of {brand?.name}? Customers may see the new information.</p>
              <div className="flex gap-2"><button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Confirm save to WhatsApp</button><button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button></div>
            </div>
          ) : <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="btn" disabled={!dirty || busy} onClick={() => { setDraft(profile); resetPhoto(); setError(""); }}>Discard changes</button>
            <button type="submit" className="btn-primary" disabled={!dirty || disabled}>{busy ? "Saving…" : "Save to WhatsApp"}</button>
          </div>}
        </form>
      )}
    </div>
  );
}
