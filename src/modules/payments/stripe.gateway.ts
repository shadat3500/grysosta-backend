import Stripe from "stripe";
import { env } from "../../config/env";
import { AppError } from "../../common/errors";

export interface CheckoutInput {
  orderId: string;
  email: string;
  lang: "en" | "es";
  amountCents: number;
  productName: string;
  /** Shown under the product name on the Stripe checkout page. */
  productDescription?: string;
  /** Public https address of the book cover, shown on the Stripe checkout page. */
  productImageUrl?: string;
  successUrl: string;
  cancelUrl: string;
}

/** The only part of Stripe the app uses. Tests swap in a fake through `paymentGateway.set()`. */
export interface PaymentGateway {
  createCheckout(i: CheckoutInput): Promise<{ id: string; url: string | null }>;
  /** Verifies the webhook signature and returns the event (throws when the signature is wrong). */
  constructEvent(rawBody: Buffer, signature: string): { type: string; data: { object: Record<string, unknown> } };
  refund(paymentIntentId: string): Promise<void>;
}

let client: Stripe | null = null;
function stripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw new AppError(503, "PAYMENTS_NOT_CONFIGURED", "Online payments are not set up yet. Please try again later.");
  client ??= new Stripe(env.STRIPE_SECRET_KEY);
  return client;
}

function shippingCountries(): string[] {
  const list = env.SHIPPING_COUNTRIES.split(",").map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  return list.length ? list : ["US"];
}

/** Address from a completed Checkout session (Stripe moved shipping details between API versions; read both). */
export function shippingFromSession(session: Record<string, unknown>) {
  const collected = (session.collected_information as { shipping_details?: unknown } | undefined)?.shipping_details ?? session.shipping_details ?? session.shipping;
  const d = collected as { name?: string; address?: Record<string, string | null> } | undefined;
  if (!d?.address) return null;
  const a = d.address;
  return {
    name: d.name ?? "", line1: a.line1 ?? "", line2: a.line2 ?? "", city: a.city ?? "",
    state: a.state ?? "", postalCode: a.postal_code ?? "", country: a.country ?? "",
  };
}

const live: PaymentGateway = {
  async createCheckout(i) {
    const session = await stripe().checkout.sessions.create({
      mode: "payment",
      customer_email: i.email,
      client_reference_id: i.orderId,
      metadata: { orderId: i.orderId },
      locale: i.lang,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: i.amountCents, product_data: { name: i.productName, description: i.productDescription, images: i.productImageUrl ? [i.productImageUrl] : undefined } } }],
      // Unpaid checkouts expire after one hour, which triggers the "checkout not completed" email (E9).
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      // The book is shipped: Stripe shows an address form to the buyer before payment.
      shipping_address_collection: { allowed_countries: shippingCountries() as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[] },
      success_url: i.successUrl,
      cancel_url: i.cancelUrl,
    });
    return { id: session.id, url: session.url };
  },
  constructEvent(rawBody, signature) {
    if (!env.STRIPE_WEBHOOK_SECRET) throw new AppError(503, "PAYMENTS_NOT_CONFIGURED", "Stripe webhook secret is not set");
    return stripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET) as unknown as { type: string; data: { object: Record<string, unknown> } };
  },
  async refund(paymentIntentId) {
    await stripe().refunds.create({ payment_intent: paymentIntentId });
  },
};

let active: PaymentGateway = live;
export const paymentGateway = {
  get: () => active,
  /** Pass null to restore the real Stripe gateway. */
  set: (g: PaymentGateway | null) => { active = g ?? live; },
};
