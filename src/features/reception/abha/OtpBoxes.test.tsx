import { describe, it, expect } from "vitest";
import { useState } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { OtpBoxes } from "./AbhaDialog";

function Holder() {
  const [otp, setOtp] = useState("");
  return (
    <>
      <OtpBoxes value={otp} onChange={setOtp} label="OTP" />
      <output data-testid="otp">{otp}</output>
    </>
  );
}

const boxes = () => [1, 2, 3, 4, 5, 6].map((n) => screen.getByLabelText(`OTP digit ${n}`) as HTMLInputElement);

/**
 * Typing the second digit used to replace the first: the next box was focused
 * before the new value was on screen, and its focus check sent the cursor back.
 */
describe("OtpBoxes", () => {
  it("typing fills the boxes in order", async () => {
    renderWithProviders(<Holder />);
    await userEvent.type(boxes()[0], "482913");
    expect(screen.getByTestId("otp").textContent).toBe("482913");
    expect(boxes().map((b) => b.value).join("")).toBe("482913");
    expect(document.activeElement).toBe(boxes()[5]);
  });

  it("a pasted OTP fills them all, and Backspace steps back", async () => {
    renderWithProviders(<Holder />);
    boxes()[0].focus();
    await userEvent.paste("12-34 56");
    expect(screen.getByTestId("otp").textContent).toBe("123456");
    await userEvent.keyboard("{Backspace}{Backspace}7");
    expect(screen.getByTestId("otp").textContent).toBe("12347");
  });
});
