// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Paginated } from "./paginated";

describe("Paginated pager", () => {
  it("sizes prev and next to a 44px hit area on coarse pointers", async () => {
    const user = userEvent.setup();
    render(
      <Paginated pageSize={1}>
        <p>one</p>
        <p>two</p>
      </Paginated>,
    );
    const next = screen.getByRole("button", { name: "Next page" });
    expect(next).toHaveClass("pointer-coarse:size-11");
    expect(screen.getByRole("button", { name: "Previous page" })).toHaveClass(
      "pointer-coarse:size-11",
    );
    await user.pointer({ keys: "[TouchA]", target: next });
    expect(screen.getByText("two")).toBeInTheDocument();
  });
});
