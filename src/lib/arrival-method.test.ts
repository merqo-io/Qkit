import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isMissingArrivalMethodColumn,
  readArrivalMethods,
} from "./arrival-method";
import { boothFormSchema } from "./schemas";

const MISSING_READ = {
  code: "42703",
  message: "column booths.arrival_confirm_method does not exist",
};

function client(result: unknown) {
  const read = vi.fn(async () => result);
  return {
    read,
    supabase: {
      from: () => ({ select: () => ({ in: read }) }),
    } as unknown as Parameters<typeof readArrivalMethods>[0],
  };
}

afterEach(() => vi.restoreAllMocks());

describe("isMissingArrivalMethodColumn", () => {
  it("recognizes the column missing on a read and on a write", () => {
    expect(isMissingArrivalMethodColumn(MISSING_READ)).toBe(true);
    expect(
      isMissingArrivalMethodColumn({
        code: "PGRST204",
        message:
          "Could not find the 'arrival_confirm_method' column of 'booths' in the schema cache",
      }),
    ).toBe(true);
  });

  it("leaves other errors alone", () => {
    expect(
      isMissingArrivalMethodColumn({
        code: "42703",
        message: "column booths.other does not exist",
      }),
    ).toBe(false);
    expect(
      isMissingArrivalMethodColumn({
        code: "23514",
        message: "arrival_confirm_method check",
      }),
    ).toBe(false);
  });
});

describe("readArrivalMethods", () => {
  it("maps each booth to its method", async () => {
    const { supabase } = client({
      data: [{ id: "a", arrival_confirm_method: "qr_scan" }],
      error: null,
    });
    await expect(readArrivalMethods(supabase, ["a"])).resolves.toEqual({
      a: "qr_scan",
    });
  });

  it("gives nothing, so 'tap', while the column is missing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { supabase } = client({ data: null, error: MISSING_READ });
    await expect(readArrivalMethods(supabase, ["a"])).resolves.toEqual({});
    expect(log).not.toHaveBeenCalled();
  });

  it("logs any other failure and says the method is unknown", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { supabase } = client({ data: null, error: { message: "boom" } });
    await expect(readArrivalMethods(supabase, ["a"])).resolves.toBeNull();
    expect(log).toHaveBeenCalled();
  });

  it("asks nothing for no booths", async () => {
    const { supabase, read } = client({ data: [], error: null });
    await readArrivalMethods(supabase, []);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("boothFormSchema arrival method", () => {
  const method = boothFormSchema.shape.arrival_confirm_method;

  it("takes the two methods and may be left out", () => {
    expect(method.parse("tap")).toBe("tap");
    expect(method.parse("qr_scan")).toBe("qr_scan");
    expect(method.parse(undefined)).toBeUndefined();
    expect(method.safeParse("nfc").success).toBe(false);
  });
});
