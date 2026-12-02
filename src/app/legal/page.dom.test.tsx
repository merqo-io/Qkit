// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("./accept/actions", () => ({ acceptLegalTerms: vi.fn() }));

import TermsPage, { generateMetadata as termsMetadata } from "./terms/page";
import PrivacyPage, {
  generateMetadata as privacyMetadata,
} from "./privacy/page";
import LegalAcceptPage from "./accept/page";

describe("legal pages", () => {
  it("titles the terms and privacy pages, and their share previews, from the shared metadata", async () => {
    const parent = Promise.resolve({}) as never;
    const terms = await termsMetadata({}, parent);
    const privacy = await privacyMetadata({}, parent);
    expect(terms.title).toBe("Terms of Service");
    expect(terms.openGraph).toMatchObject({ title: "Terms of Service | QKit" });
    expect(privacy.title).toBe("Privacy Policy");
    expect(privacy.openGraph).toMatchObject({
      title: "Privacy Policy | QKit",
    });
  });

  it("renders the terms with a wordmark linking home", () => {
    render(<TermsPage />);
    expect(screen.getByRole("link", { name: "QKit home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("renders the privacy policy with a wordmark linking home", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("link", { name: "QKit home" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("gates the accept submit on the checkbox and sanitises next", async () => {
    const ui = await LegalAcceptPage({
      searchParams: Promise.resolve({ next: "https://evil.example" }),
    });
    const { container } = render(ui);
    const submit = screen.getByRole("button", { name: "Continue" });
    expect(submit).toBeDisabled();
    expect(
      container.querySelector<HTMLInputElement>('input[name="next"]')?.value,
    ).toBe("/dashboard");

    const user = userEvent.setup();
    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("checkbox"),
    });
    expect(submit).toBeEnabled();
  });
});
