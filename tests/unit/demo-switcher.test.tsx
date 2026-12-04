import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LoginForm } from "@/features/auth/components/login-form";

describe("Quick Demo Role Switcher", () => {
  it("prefills seeded demo emails via button pills without rendering a select element", () => {
    const { container } = render(<LoginForm />);
    expect(container.querySelector("select")).toBeNull();

    const emailInput = screen.getByLabelText("Email", { exact: true }) as HTMLInputElement;
    expect(emailInput.value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: /Campus Admin/i }));
    expect(emailInput.value).toBe("admin@campus.edu");

    fireEvent.click(screen.getByRole("button", { name: /CSE Faculty/i }));
    expect(emailInput.value).toBe("rajesh.sharma.01@campus.edu");

    fireEvent.click(screen.getByRole("button", { name: /CSE Student/i }));
    expect(emailInput.value).toBe("12404352@student.campus.edu");

    fireEvent.click(screen.getByRole("button", { name: /Legacy Demo Admin/i }));
    expect(emailInput.value).toBe("admin@demo.slotwise.test");
  });
});
