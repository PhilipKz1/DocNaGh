import { describe, expect, it } from "vitest";
import { addMonths, dueReminder, getBillingState, laterOf, nextPaidPeriod } from "./billing";

const NOW = new Date("2026-11-17T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86400000).toISOString();

describe("getBillingState", () => {
  it("is in trial before trial_ends_at with no payment", () => {
    const s = getBillingState({ trial_ends_at: days(10), paid_until: null }, NOW);
    expect(s.status).toBe("trial");
    expect(s.canCreateRequests).toBe(true);
    expect(s.daysUntilPeriodEnd).toBe(10);
  });

  it("has no grace period after an unpaid trial", () => {
    const s = getBillingState({ trial_ends_at: days(-1), paid_until: null }, NOW);
    expect(s.status).toBe("lapsed");
    expect(s.canCreateRequests).toBe(false);
  });

  it("is active while paid", () => {
    const s = getBillingState({ trial_ends_at: days(-100), paid_until: days(200) }, NOW);
    expect(s.status).toBe("active");
    expect(s.canCreateRequests).toBe(true);
  });

  it("allows a 30-day grace period after a paid period", () => {
    const grace = getBillingState({ trial_ends_at: days(-400), paid_until: days(-29) }, NOW);
    expect(grace.status).toBe("grace");
    expect(grace.canCreateRequests).toBe(true);

    const lapsed = getBillingState({ trial_ends_at: days(-400), paid_until: days(-31) }, NOW);
    expect(lapsed.status).toBe("lapsed");
    expect(lapsed.canCreateRequests).toBe(false);
  });

  it("uses the trial when it outlasts an earlier payment", () => {
    const s = getBillingState({ trial_ends_at: days(20), paid_until: days(5) }, NOW);
    expect(s.status).toBe("trial");
    expect(s.periodEndsAt.toISOString()).toBe(days(20));
  });
});

describe("nextPaidPeriod", () => {
  it("starts now when lapsed", () => {
    const p = nextPaidPeriod(days(-5), 12, NOW);
    expect(p.start).toEqual(NOW);
    expect(p.end.toISOString()).toBe("2027-11-17T12:00:00.000Z");
  });

  it("stacks onto a period that hasn't ended (early renewal loses nothing)", () => {
    const p = nextPaidPeriod("2027-01-31T00:00:00.000Z", 12, NOW);
    expect(p.end.toISOString()).toBe("2028-01-31T00:00:00.000Z");
  });
});

describe("addMonths", () => {
  it("clamps to the end of shorter months", () => {
    expect(addMonths(new Date("2026-01-31T00:00:00Z"), 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(addMonths(new Date("2028-02-29T00:00:00Z"), 12).toISOString()).toBe("2029-02-28T00:00:00.000Z");
  });
});

describe("laterOf", () => {
  it("never moves paid_until backwards", () => {
    expect(laterOf(days(100), new Date(days(50))).toISOString()).toBe(days(100));
    expect(laterOf(days(10), new Date(days(50))).toISOString()).toBe(days(50));
    expect(laterOf(null, NOW)).toEqual(NOW);
  });
});

describe("dueReminder", () => {
  const paid = (d: number) => getBillingState({ trial_ends_at: days(-400), paid_until: days(d) }, NOW);

  it("sends nothing far from renewal", () => {
    expect(dueReminder(paid(90), [])).toBeNull();
  });

  it("sends the most urgent crossed threshold once", () => {
    expect(dueReminder(paid(45), [])).toBe(60);
    expect(dueReminder(paid(45), [60])).toBeNull();
    expect(dueReminder(paid(6), [60])).toBe(7);
  });

  it("sends an expiry notice during grace", () => {
    expect(dueReminder(paid(-3), [60, 30, 7])).toBe(0);
  });

  it("only reminds trials at 7 days and expiry", () => {
    const trial = getBillingState({ trial_ends_at: days(25), paid_until: null }, NOW);
    expect(dueReminder(trial, [])).toBeNull();
    const trialSoon = getBillingState({ trial_ends_at: days(5), paid_until: null }, NOW);
    expect(dueReminder(trialSoon, [])).toBe(7);
  });

  it("never reminds a lapsed clinic", () => {
    expect(dueReminder(paid(-40), [])).toBeNull();
  });
});
