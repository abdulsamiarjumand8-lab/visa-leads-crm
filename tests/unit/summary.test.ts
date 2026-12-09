import { describe, expect, it } from "vitest";
import { buildCallSummary, formatNumber, waChatLink } from "@/lib/leads/summary";

describe("call summary", () => {
  it("lists profile, call time, extra answers and the client's last 3 messages", () => {
    const s = buildCallSummary({
      name: "Bilal Ahmed",
      profileName: "Bilal",
      waNumber: "923009998877",
      brandName: "Velvet Sky Immigration",
      brandNumber: "923021449606",
      status: "CONSULTATION_BOOKED",
      visaType: "STUDENT",
      timeline: "MONTHS_3_TO_6",
      city: "Lahore",
      answers: { "Visa type": "Student visa", Education: "Masters", "Call time": "Evening" },
      messages: [
        { direction: "INBOUND", body: "Hi, I saw your ad", createdAt: new Date("2026-12-03T12:00:00Z") },
        { direction: "OUTBOUND", body: "Welcome!", createdAt: new Date("2026-12-03T12:00:05Z") },
        { direction: "INBOUND", body: "Student visa", createdAt: new Date("2026-12-03T12:01:00Z") },
        { direction: "INBOUND", body: "Bilal   Ahmed", createdAt: new Date("2026-12-03T12:02:00Z") },
        { direction: "INBOUND", body: "Evening", createdAt: new Date("2026-12-03T12:03:00Z") },
      ],
      lastNote: "Has IELTS 7",
    });
    expect(s).toContain("Bilal Ahmed · +92 300 9998877 · Velvet Sky Immigration");
    expect(s.split("\n")[1]).toBe("Call from: Velvet Sky Immigration WhatsApp +92 302 1449606");
    expect(s).toContain("Visa: Student · Timeline: 3-6 months · City: Lahore");
    expect(s).toContain("Status: Consultation booked · Preferred call time: Evening");
    expect(s).toContain("Other answers: Education: Masters");
    expect(s).not.toMatch(/Other answers:.*Visa type/);
    expect(s).toContain("Last team note: Has IELTS 7");
    expect(s).not.toContain("Hi, I saw your ad"); // only the last 3 from the client
    expect(s).toContain("17:03: Evening"); // Pakistan time
    expect(s).not.toContain("Welcome!"); // bot messages left out
  });

  it("handles a lead with no details yet", () => {
    const s = buildCallSummary({
      name: null, profileName: null, waNumber: "15551234567", brandName: "Nova Vision", status: "NEW",
      visaType: null, timeline: null, city: null, answers: {}, messages: [],
    });
    expect(s.split("\n")[0]).toBe("Unknown · +15551234567 · Nova Vision");
    expect(s).toContain("Visa: - · Timeline: - · City: -");
  });

  it("formats numbers and links", () => {
    expect(formatNumber("923001234567")).toBe("+92 300 1234567");
    expect(waChatLink("+92 300 1234567")).toBe("https://wa.me/923001234567");
  });
});
