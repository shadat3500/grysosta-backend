import { describe, expect, it } from "vitest";
import { shippingFromSession } from "../src/modules/payments/stripe.gateway";

describe("Stripe checkout shipping address", () => {
  it("reads the address from the newer Stripe session shape", () => {
    const s = shippingFromSession({
      collected_information: { shipping_details: { name: "Ana Ruiz", address: { line1: "1 Main St", line2: null, city: "Houston", state: "TX", postal_code: "77001", country: "US" } } },
    });
    expect(s).toEqual({ name: "Ana Ruiz", line1: "1 Main St", line2: "", city: "Houston", state: "TX", postalCode: "77001", country: "US" });
  });

  it("reads the address from the older session shape", () => {
    const s = shippingFromSession({ shipping: { name: "Joe", address: { line1: "2 Oak", city: "Dallas", state: "TX", postal_code: "75001", country: "US" } } });
    expect(s?.postalCode).toBe("75001");
  });

  it("returns null when no address was collected", () => {
    expect(shippingFromSession({})).toBeNull();
  });
});
