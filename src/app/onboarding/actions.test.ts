// src/app/onboarding/actions.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  getOrCreateVendorProfile,
  patchVendorProfile,
  getUser,
  insert,
  seedFirstBooth,
} = vi.hoisted(() => ({
  seedFirstBooth: vi.fn(),
  getOrCreateVendorProfile: vi.fn(),
  patchVendorProfile: vi.fn(),
  getUser: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("./seed-first-booth", () => ({ seedFirstBooth }));
vi.mock("@/lib/merqo/vendor-profile", () => ({
  getOrCreateVendorProfile,
  patchVendorProfile,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn().mockResolvedValue({
    auth: { getUser: () => getUser() },
    from: () => ({ insert }),
  }),
}));

import { createVendor } from "./actions";

beforeEach(() => {
  getOrCreateVendorProfile.mockReset();
  patchVendorProfile.mockReset();
  getUser.mockReset();
  insert.mockReset();
  seedFirstBooth.mockReset();
  seedFirstBooth.mockResolvedValue("b1");
  getUser.mockResolvedValue({ data: { user: { id: "v1" } } });
  insert.mockResolvedValue({ error: null });
  getOrCreateVendorProfile.mockResolvedValue({
    vendor_id: "v1",
    stall_name: "Kopitiam Cart",
    social_links: {},
  });
});

describe("createVendor", () => {
  it("inserts a bare vendors row and seeds the merqo profile with the chosen name", async () => {
    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(result.success).toBe(true);
    expect(insert).toHaveBeenCalledWith({ id: "v1" });
    expect(getOrCreateVendorProfile).toHaveBeenCalledWith(
      expect.anything(),
      "v1",
      "Kopitiam Cart",
    );
  });

  it("treats a duplicate-row error (23505) as success and still seeds the profile", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "dup" } });

    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(result.success).toBe(true);
    expect(getOrCreateVendorProfile).toHaveBeenCalled();
  });

  it("returns an error for an invalid name without inserting or seeding a profile", async () => {
    const result = await createVendor({ name: "", boothType: "drinks" });

    expect(result.success).toBe(false);
    expect(insert).not.toHaveBeenCalled();
    expect(getOrCreateVendorProfile).not.toHaveBeenCalled();
  });

  it("surfaces a real insert error without seeding the profile", async () => {
    insert.mockResolvedValue({ error: { code: "500", message: "boom" } });

    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(result.success).toBe(false);
    expect(getOrCreateVendorProfile).not.toHaveBeenCalled();
  });

  it("returns an error when not authenticated, without inserting or seeding a profile", async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("Not authenticated");
    }
    expect(insert).not.toHaveBeenCalled();
    expect(getOrCreateVendorProfile).not.toHaveBeenCalled();
  });
});

describe("createVendor booth seeding", () => {
  it("seeds the first booth with the stall name and returns its id", async () => {
    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(seedFirstBooth).toHaveBeenCalledWith(
      expect.anything(),
      "v1",
      "Kopitiam Cart",
      "drinks",
    );
    expect(result).toEqual({ success: true, boothId: "b1" });
  });

  it("passes the chosen booth type to the seeder", async () => {
    await createVendor({ name: "Tees", boothType: "merch" });

    expect(seedFirstBooth).toHaveBeenCalledWith(
      expect.anything(),
      "v1",
      "Tees",
      "merch",
    );
  });

  it("rejects an unknown booth type before touching the database", async () => {
    const result = await createVendor({
      name: "Tees",
      boothType: "pizza",
    } as never);

    expect(result.success).toBe(false);
    expect(insert).not.toHaveBeenCalled();
    expect(seedFirstBooth).not.toHaveBeenCalled();
  });

  it("seeds nothing on the 23505 path, where another call created the row", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "dup" } });

    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(seedFirstBooth).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, boothId: null });
  });

  it("succeeds with no booth id when seeding yields nothing", async () => {
    seedFirstBooth.mockResolvedValue(null);

    const result = await createVendor({
      name: "Kopitiam Cart",
      boothType: "drinks",
    });

    expect(result).toEqual({ success: true, boothId: null });
  });

  it("does not seed when the vendor insert fails", async () => {
    insert.mockResolvedValue({ error: { code: "500", message: "boom" } });

    await createVendor({ name: "Kopitiam Cart", boothType: "drinks" });

    expect(seedFirstBooth).not.toHaveBeenCalled();
  });
});

describe("createVendor placeholder business name", () => {
  const input = { name: "Kopitiam Cart", boothType: "drinks" } as const;

  function profileNamed(stallName: string) {
    getOrCreateVendorProfile.mockResolvedValue({
      vendor_id: "v1",
      stall_name: stallName,
      social_links: {},
    });
  }

  beforeEach(() => profileNamed("My Stall"));

  it("replaces the placeholder, passing only the name", async () => {
    const result = await createVendor(input);

    expect(patchVendorProfile).toHaveBeenCalledWith(expect.anything(), "v1", {
      stallName: "Kopitiam Cart",
    });
    expect(result).toEqual({ success: true, boothId: "b1" });
  });

  it("keeps a real name already on the shared profile", async () => {
    profileNamed("Set In PayKit");

    await createVendor(input);

    expect(patchVendorProfile).not.toHaveBeenCalled();
  });

  it("does not patch a fresh row that already has the typed name", async () => {
    profileNamed("Kopitiam Cart");

    await createVendor(input);

    expect(patchVendorProfile).not.toHaveBeenCalled();
  });

  it("does not patch when the vendor types the placeholder itself", async () => {
    await createVendor({ name: "My Stall", boothType: "drinks" });

    expect(patchVendorProfile).not.toHaveBeenCalled();
  });

  it("repairs the placeholder on the 23505 retry path", async () => {
    insert.mockResolvedValue({ error: { code: "23505", message: "dup" } });

    const result = await createVendor(input);

    expect(patchVendorProfile).toHaveBeenCalledWith(expect.anything(), "v1", {
      stallName: "Kopitiam Cart",
    });
    expect(result).toEqual({ success: true, boothId: null });
  });

  it("returns an error and seeds no booth when the patch fails", async () => {
    patchVendorProfile.mockRejectedValue(new Error("boom"));

    const result = await createVendor(input);

    expect(result).toEqual({
      success: false,
      error: "Could not create vendor",
    });
    expect(seedFirstBooth).not.toHaveBeenCalled();
  });
});
