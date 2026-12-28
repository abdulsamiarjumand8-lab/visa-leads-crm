import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { WhatsAppProfileEditor } from "./profile-editor";

export default async function WhatsAppProfilePage() {
  await requireAdmin();
  const brands = await db.brand.findMany({
    where: { active: true, waPhoneNumberId: { not: null } },
    select: { id: true, name: true, waDisplayNumber: true },
    orderBy: { name: "asc" },
  });
  return <WhatsAppProfileEditor brands={brands} />;
}
