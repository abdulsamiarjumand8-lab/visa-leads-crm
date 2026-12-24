import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy | Consultant Enclave",
  description: "Privacy and data deletion information for Consultant Enclave's WhatsApp enquiry CRM.",
  robots: { index: false, follow: false },
};

const updated = "24 December 2026";
const sections = [
  {
    id: "scope",
    title: "1. Who we are and what this notice covers",
    text: [
      "Consultant Enclave provides visa and immigration consultancy enquiry support. This notice describes the handling of personal information in the Consultant Enclave enquiry and lead management CRM, including enquiries received through the WhatsApp Business Platform.",
      "It covers this CRM and its messaging workflows. It does not replace separate notices that may apply to visa applications, government authorities or other services.",
    ],
  },
  {
    id: "information",
    title: "2. Information handled by the CRM",
    text: [
      "When you contact the business through WhatsApp, the CRM may receive your phone number or messaging identifier, profile name, message content, attachments you choose to send, message timestamps and delivery status. Information you provide during an enquiry may include your name, city, general visa category, intended timeline and consultation preferences.",
      "The CRM may also record enquiry history, replies, internal case notes, assigned staff, message source or campaign information where provided, opt-out preferences, and technical or security logs. Staff sign-in information is handled separately to administer access to the CRM.",
      "Please do not send passwords, financial account details, passport numbers, government identity numbers or other highly sensitive identifiers through this WhatsApp enquiry channel. If documents are required for a formal consultation, speak to an adviser about an appropriate secure method.",
    ],
  },
  {
    id: "purpose",
    title: "3. Why information is used",
    text: [
      "The CRM is designed to respond to your enquiries, provide general visa-process information, arrange consultations, direct conversations to appropriate staff, maintain a record of communications, respect messaging preferences, prevent duplicate messages, and protect and troubleshoot the service.",
      "Some replies and enquiry-routing steps may be automated. You can request that a member of the Consultant Enclave team assist you directly. Automated replies are not a visa decision or a guarantee of approval.",
      "Follow-up messages must comply with applicable messaging rules and your preferences. You can ask for follow-ups to stop at any time.",
    ],
  },
  {
    id: "sharing",
    title: "4. Who may access or process information",
    text: [
      "The CRM is designed for authorised Consultant Enclave staff and administrators who need access to manage enquiries. WhatsApp messages are delivered using Meta's WhatsApp Business Platform, and the CRM application and database are hosted through Railway. These service providers process information as needed to provide their respective services and may operate infrastructure in other countries.",
      "If AI-assisted drafting or notification integrations are enabled, relevant information may be processed by the configured service provider to perform that function. Personal information should be limited to what is necessary for the task. Separate provider privacy terms may apply to processing by those services.",
      "Information may also need to be disclosed where lawfully required. This CRM is intended for enquiry management and customer support, not the sale of personal information.",
    ],
  },
  {
    id: "security",
    title: "5. Security and storage",
    text: [
      "The CRM uses HTTPS for access, authenticated staff accounts and role-based access controls. Incoming Meta webhook requests are checked for a valid signature before being processed. Message records and received attachments are stored in the application database.",
      "Access credentials should be kept private and access limited to authorised personnel. No transmission or storage method can be guaranteed to be completely secure.",
    ],
  },
  {
    id: "retention",
    title: "6. Retention of information",
    text: [
      "Enquiry and communication records should be kept only for as long as necessary to respond to enquiries, manage consultations, meet applicable obligations and resolve disputes or security issues. Retention periods may depend on the nature of the enquiry, applicable requirements and the business's approved retention schedule.",
      "A deletion request may require review of associated application records, webhook logs, operational logs, backups and records held by service providers. Some limited records may need to be kept where required by law or for legitimate security or dispute-resolution purposes.",
    ],
  },
  {
    id: "choices",
    title: "7. Your choices and rights",
    text: [
      "You can ask for access to, correction of, or deletion of personal information handled through this CRM, subject to applicable law. You may also object to or request a restriction of processing where applicable.",
      "To stop automated follow-ups, reply STOP to the WhatsApp business conversation or contact the business. You may block the business in WhatsApp using the controls in your own account. An opt-out is distinct from a request to erase data.",
    ],
  },
  {
    id: "changes",
    title: "9. Changes to this notice",
    text: [
      "If the CRM's data handling or services change, the notice should be reviewed and updated so that it accurately describes the current service.",
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen px-5 py-10 sm:px-10" style={{ background: "#f5f7f6", color: "#172820" }}>
      <article className="mx-auto max-w-3xl rounded-2xl border p-6 shadow-sm sm:p-12" style={{ background: "#ffffff", borderColor: "#dce5e0" }}>
        <header className="mb-9 border-b pb-8" style={{ borderColor: "#dce5e0" }}>
          <p className="text-sm font-semibold uppercase tracking-widest" style={{ color: "#14694e" }}>Consultant Enclave</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="mt-3 text-sm" style={{ color: "#476057" }}>WhatsApp Business enquiry CRM · Prepared {updated}</p>
          <p className="mt-5 rounded-lg border px-4 py-3 text-sm leading-relaxed" style={{ background: "#fff8e7", color: "#67480f", borderColor: "#ead7a8" }}>
            Draft for Consultant Enclave business-owner review. Confirm the contact details, retention arrangements and data-processing practices before adopting this notice or submitting it to Meta.
          </p>
          <a className="mt-4 inline-block font-semibold underline" style={{ color: "#14694e" }} href="#data-deletion">Data deletion instructions</a>
        </header>
        {sections.filter((section) => section.id !== "changes").map((section) => (
          <section className="mb-8 scroll-mt-6" key={section.id} id={section.id}>
            <h2 className="mb-3 text-xl font-semibold">{section.title}</h2>
            {section.text.map((paragraph) => <p key={paragraph} className="mb-3 leading-relaxed" style={{ color: "#354b41" }}>{paragraph}</p>)}
          </section>
        ))}
        <section id="data-deletion" className="mb-8 scroll-mt-6 rounded-xl border p-5 sm:p-7" style={{ borderColor: "#bbd7ca", background: "#f0f8f3" }}>
          <h2 className="mb-3 text-xl font-semibold">8. How to request data deletion</h2>
          <p className="mb-3 leading-relaxed">You can request deletion of your CRM enquiry record by contacting Consultant Enclave using the business contact details below. A login is not required to make a request.</p>
          <ol className="list-decimal space-y-2 pl-6 leading-relaxed">
            <li>Send a message with the subject or text <strong>Data deletion request</strong> using the WhatsApp number associated with your enquiry or the business contact email.</li>
            <li>Include enough information to identify the relevant enquiry, such as the WhatsApp number you used and approximate enquiry date. Do not send passwords or identity document numbers.</li>
            <li>The business team should verify the request and review deletion of the relevant lead, chat, associated media, notes and tasks. An authorised CRM administrator can remove these linked records using the lead deletion function.</li>
            <li>Ask the business to confirm the outcome and explain any limited records that must be retained, including relevant logs or backups.</li>
          </ol>
          <p className="mt-4 leading-relaxed">Email: <a className="font-semibold underline" href="mailto:info@consultantenclave.com" style={{ color: "#14694e" }}>info@consultantenclave.com</a><br />
          Business website: <a className="font-semibold underline" href="https://www.consultantenclave.com/" style={{ color: "#14694e" }}>consultantenclave.com</a><br />
          WhatsApp business enquiry number: <a className="font-semibold underline" href="https://wa.me/14153189810" style={{ color: "#14694e" }}>+1 415-318-9810</a></p>
        </section>
        {sections.filter((section) => section.id === "changes").map((section) => (
          <section className="mb-8" key={section.id} id={section.id}>
            <h2 className="mb-3 text-xl font-semibold">{section.title}</h2>
            {section.text.map((paragraph) => <p key={paragraph} className="mb-3 leading-relaxed" style={{ color: "#354b41" }}>{paragraph}</p>)}
          </section>
        ))}
        <footer className="border-t pt-5 text-sm" style={{ borderColor: "#dce5e0", color: "#476057" }}>
          Consultant Enclave · CRM privacy and data deletion notice
        </footer>
      </article>
    </main>
  );
}
