/**
 * Free partner Accountant comp employee cap (Dec 12, 2026 policy):
 * a comped company (Accountant, no trial clock, pay-run cap lifted,
 * no paid subscription) may have at most 10 active employees.
 * createEmployee and reactivation via updateEmployee enforce it;
 * paying Accountant companies are uncapped.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  company: {
    plan: "accountant",
    trialEndsAt: null as Date | null,
    maxFreePayRuns: 999,
    subscriptionStatus: null as string | null,
  },
  activeCount: 10,
  existingActive: false,
  created: 0,
  updates: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/session", () => ({
  requireCompany: async () => ({ id: "user_1", email: "a@b.c", companyId: "co_1" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/encryption", () => ({ encrypt: (s: string) => `enc(${s})`, decrypt: (s: string) => s }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    company: { findUnique: async () => h.company },
    payGroup: { findUnique: async () => null },
    employee: {
      count: async () => h.activeCount,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        h.created += 1;
        return { id: "emp_new", ...data };
      },
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        companyId: "co_1",
        active: h.existingActive,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        h.updates.push(data);
        return {};
      },
    },
    tD1Profile: { create: async () => ({}) },
    ytdLedger: { create: async () => ({}) },
  },
}));

import { createEmployee, updateEmployee } from "@/lib/actions/employee";

function newEmployeeForm(): FormData {
  const fd = new FormData();
  fd.set("firstName", "Eleventh");
  fd.set("lastName", "Employee");
  fd.set("sin", "046454286");
  return fd;
}

beforeEach(() => {
  h.company = {
    plan: "accountant",
    trialEndsAt: null,
    maxFreePayRuns: 999,
    subscriptionStatus: null,
  };
  h.activeCount = 10;
  h.existingActive = false;
  h.created = 0;
  h.updates = [];
});

describe("comp employee cap — createEmployee", () => {
  it("blocks the 11th active employee on a comped Accountant company", async () => {
    await expect(createEmployee(newEmployeeForm())).rejects.toThrow(
      /free partner Accountant plan covers up to 10 active employees/,
    );
    expect(h.created).toBe(0);
  });

  it("allows adding below the cap", async () => {
    h.activeCount = 9;
    await expect(createEmployee(newEmployeeForm())).rejects.toThrow("REDIRECT:/employees");
    expect(h.created).toBe(1);
  });

  it("paying Accountant company is uncapped", async () => {
    h.company.subscriptionStatus = "active";
    h.activeCount = 100;
    await expect(createEmployee(newEmployeeForm())).rejects.toThrow("REDIRECT:/employees");
    expect(h.created).toBe(1);
  });

  it("trial company is uncapped by this rule", async () => {
    h.company = {
      plan: "growth",
      trialEndsAt: new Date("2027-01-01T00:00:00Z"),
      maxFreePayRuns: 2,
      subscriptionStatus: null,
    };
    h.activeCount = 100;
    await expect(createEmployee(newEmployeeForm())).rejects.toThrow("REDIRECT:/employees");
    expect(h.created).toBe(1);
  });
});

describe("comp employee cap — reactivation", () => {
  function reactivateForm(): FormData {
    const fd = new FormData();
    fd.set("id", "emp_1");
    fd.set("firstName", "Ana");
    fd.set("lastName", "Accrue");
    fd.set("active", "true");
    return fd;
  }

  it("blocks reactivating an 11th active employee on a comped company", async () => {
    h.existingActive = false;
    await expect(updateEmployee(reactivateForm())).rejects.toThrow(
      /covers up to 10 active employees/,
    );
    expect(h.updates).toHaveLength(0);
  });

  it("allows reactivation below the cap and clears terminationDate", async () => {
    h.activeCount = 9;
    await expect(updateEmployee(reactivateForm())).rejects.toThrow("REDIRECT:/employees");
    expect(h.updates[0].active).toBe(true);
    expect(h.updates[0].terminationDate).toBeNull();
  });
});
