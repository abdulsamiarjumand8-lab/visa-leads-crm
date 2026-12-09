import { describe, expect, it } from "vitest";
import { detectSource } from "@/lib/bot/source";
import { DEFAULT_OFFICE_HOURS, describeOfficeHours, isWithinOfficeHours } from "@/lib/office-hours";

describe("detectSource", () => {
  it("detects prefilled ad text", () => {
    expect(detectSource("Hi, I saw your student visa ad")).toMatchObject({ channel: "AD", detail: "student visa ad" });
  });
  it("detects our IG comment ref code", () => {
    expect(detectSource("Hi! I'd like info (ref IC-7K2P)")).toMatchObject({ channel: "IG_COMMENT", refCode: "IC-7K2P" });
  });
  it("uses WhatsApp ad referral data", () => {
    expect(detectSource("Hello", { source_type: "ad", source_id: "1203", headline: "Study in USA" })).toMatchObject({
      channel: "AD",
      campaignRef: "1203",
      detail: "Study in USA",
    });
  });
  it("defaults to direct WhatsApp", () => {
    expect(detectSource("hello")).toMatchObject({ channel: "WHATSAPP_DIRECT", refCode: null });
  });
});

describe("office hours (Asia/Karachi)", () => {
  const tz = "Asia/Karachi";
  it("open on Monday 11:00 PKT", () => {
    // 2026-12-07 is a Monday. 11:00 PKT = 06:00 UTC
    expect(isWithinOfficeHours(DEFAULT_OFFICE_HOURS, new Date("2026-12-07T06:00:00Z"), tz)).toBe(true);
  });
  it("closed on Monday 19:30 PKT", () => {
    expect(isWithinOfficeHours(DEFAULT_OFFICE_HOURS, new Date("2026-12-07T14:30:00Z"), tz)).toBe(false);
  });
  it("closed on Sunday", () => {
    expect(isWithinOfficeHours(DEFAULT_OFFICE_HOURS, new Date("2026-12-06T06:00:00Z"), tz)).toBe(false);
  });
  it("describes hours", () => {
    expect(describeOfficeHours(DEFAULT_OFFICE_HOURS)).toBe("Mon-Sat 10:00-19:00");
  });
});
