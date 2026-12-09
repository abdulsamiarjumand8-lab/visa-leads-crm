import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Visa Leads CRM" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/chats");
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm rounded-xl bg-panel p-8 shadow">
        <h1 className="text-xl font-semibold text-slate-900">Visa Leads CRM</h1>
        <p className="mb-6 text-sm text-slate-500">Sign in to continue</p>
        <LoginForm />
      </div>
    </main>
  );
}
