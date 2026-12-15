import type { MetaFunction } from "react-router";
import { Link } from "react-router";

import { LegalLayout, LegalSection, SupportEmail } from "../components/views/LegalLayout";
import { LEGAL_EFFECTIVE_DATE, OPERATOR_COUNTRY, SUPPORT_RESPONSE_TIME } from "../config/legal";

// Public privacy policy. No loader, no Shopify auth, no database: it must
// render for App Store reviewers and merchants outside Shopify admin.
// Keep it in step with what the code actually stores: prisma/schema.prisma,
// the webhooks.* routes (deletion) and app/lib/ai.server.ts (what Anthropic sees).

export const meta: MetaFunction = () => [
  { title: "Privacy policy · DropFlow" },
  {
    name: "description",
    content: "How DropFlow collects, uses, shares and deletes data when a Shopify merchant installs the app.",
  },
];

const TOC = [
  { id: "who-we-are", label: "Who we are" },
  { id: "data-we-collect", label: "Data we collect" },
  { id: "customer-data", label: "Your customers' data" },
  { id: "how-we-use", label: "How we use data" },
  { id: "sharing", label: "Who we share it with" },
  { id: "retention", label: "Retention and deletion" },
  { id: "security", label: "Security" },
  { id: "cookies", label: "Cookies and tracking" },
  { id: "rights", label: "Your rights" },
  { id: "children", label: "Children" },
  { id: "changes", label: "Changes and contact" },
];

export default function PrivacyPolicy() {
  return (
    <LegalLayout
      eyebrow="Legal"
      title="Privacy policy"
      lead="What DropFlow stores when you install it on your Shopify store, why, who sees it, and how it is deleted."
      meta={<>Effective {LEGAL_EFFECTIVE_DATE}</>}
      toc={TOC}
    >
      <LegalSection id="who-we-are" title="Who we are">
        <p>
          DropFlow is a Shopify app for dropshipping. It is operated by DropFlow, based in {OPERATOR_COUNTRY}{" "}
          (&ldquo;DropFlow&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). This policy covers the data we process when a
          merchant installs and uses DropFlow, and the data about that merchant&rsquo;s customers that reaches us
          through Shopify.
        </p>
        <p>
          For any privacy question or request, email <SupportEmail />.
        </p>
      </LegalSection>

      <LegalSection id="data-we-collect" title="Data we collect about merchants">
        <ul>
          <li>
            <strong>Shopify store and session data.</strong> Your shop domain and the access and refresh tokens Shopify
            issues when you install DropFlow, with their expiry and the permissions (scopes) you granted. We use it to call the Shopify Admin API on
            your behalf.
          </li>
          <li>
            <strong>Settings and pricing rules.</strong> Markup multiplier, fixed amount, compare-at and rounding
            rules, default product status and vendor, ship-to country and store currency.
          </li>
          <li>
            <strong>Imported product data.</strong> What you import from suppliers such as AliExpress, Alibaba and
            Temu: supplier URL and product id, title, description, images, options, variants, costs and stock, and the
            Shopify product id once you push it.
          </li>
          <li>
            <strong>AliExpress connection.</strong> If you connect your AliExpress account, the OAuth access and
            refresh tokens AliExpress issues, their expiry, and the account name. They are used only to look up
            products and place orders you ask for.
          </li>
          <li>
            <strong>Browser extension token.</strong> A random token that lets the DropFlow browser extension send
            products to your store. You can regenerate it at any time in Settings.
          </li>
          <li>
            <strong>AI usage counts.</strong> One record per AI rewrite or translation (type and time), to apply your
            plan&rsquo;s monthly allowance.
          </li>
          <li>
            <strong>Plan status.</strong> Paid plans are charged through Shopify Billing. We read your plan from
            Shopify. We never see or store card or bank details.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="customer-data" title="Data about your customers">
        <p>
          When a Shopify order contains a product imported through DropFlow, Shopify sends us the order
          (the <code className="lg-code">orders/create</code> webhook). From it we store a supplier order record with:
        </p>
        <ul>
          <li>the Shopify order id and order name (for example #1001);</li>
          <li>the customer&rsquo;s name;</li>
          <li>the shipping address and the phone number on it;</li>
          <li>the ordered DropFlow products, variants and quantities;</li>
          <li>the supplier order number, status, and tracking number and carrier once known.</li>
        </ul>
        <p>
          We use this data only to place the order with the supplier and to fulfil it in Shopify with tracking. We
          do not store customers&rsquo; email addresses or payment details, and we never use customer data for
          marketing, profiling or anything else. Orders with no DropFlow products are ignored.
        </p>
      </LegalSection>

      <LegalSection id="how-we-use" title="How we use data">
        <ul>
          <li>To provide the app: import, edit and price products, push them to Shopify, place supplier orders, add
            tracking, keep prices and stock in sync, and show analytics inside the app.</li>
          <li>To apply plan limits (monthly imports and AI rewrites).</li>
          <li>To operate and secure the service, for example diagnosing errors from server logs.</li>
          <li>To answer your support requests.</li>
        </ul>
        <p>
          We do not sell or rent personal data, and we do not share it for advertising.
        </p>
      </LegalSection>

      <LegalSection id="sharing" title="Who we share data with">
        <p>We share data only with the services needed to run DropFlow:</p>
        <ul>
          <li>
            <strong>Shopify</strong>: the platform DropFlow runs on, and Shopify Billing for subscriptions.
          </li>
          <li>
            <strong>Render</strong>: hosts the DropFlow app and its database in the United States.
          </li>
          <li>
            <strong>AliExpress</strong>: when you connect AliExpress, product lookups go through its Open Platform
            API. When you place an order through DropFlow, the customer&rsquo;s name, shipping address and phone number
            and the ordered items are sent to AliExpress so it can ship the order. For other suppliers, you place the
            order yourself.
          </li>
          <li>
            <strong>Anthropic</strong>: only when you ask DropFlow to rewrite or translate a product with AI (Pro and
            Scale plans). We send that product&rsquo;s title, option names and values, and description text to
            Anthropic&rsquo;s API, plus the tone or language you chose and the target audience if you type one. No customer data and no store credentials
            are sent.
          </li>
          <li>
            <strong>Supplier websites</strong>: when you import by link, DropFlow requests that product page or API
            from the supplier, as a browser would.
          </li>
        </ul>
        <p>
          We may also disclose data if the law requires it, or to protect the rights and safety of our users and
          the service.
        </p>
      </LegalSection>

      <LegalSection id="retention" title="Retention and deletion">
        <ul>
          <li>
            <strong>While DropFlow is installed</strong>, we keep your data so the app works. You can delete imported
            products from your import list at any time; email us to delete anything else.
          </li>
          <li>
            <strong>When you uninstall</strong>, Shopify notifies us (<code className="lg-code">app/uninstalled</code>)
            and we immediately delete your Shopify sessions and access tokens, delete your AliExpress tokens and
            account name, and revoke your extension token.
          </li>
          <li>
            <strong>48 hours after uninstall</strong>, Shopify sends <code className="lg-code">shop/redact</code>.
            When we receive it, we delete everything we still hold for your store: imported products, supplier
            orders (including customer names, addresses and phone numbers), settings, sessions and AI usage records.
            The gap lets a quick reinstall pick up where you left off.
          </li>
          <li>
            <strong>Customer erasure</strong>: when a customer asks your store to erase their data, Shopify sends
            us <code className="lg-code">customers/redact</code> and we delete the supplier order records for the
            listed orders.
          </li>
          <li>
            <strong>Customer data requests</strong>: when a customer asks for their data, Shopify sends us{" "}
            <code className="lg-code">customers/data_request</code>. The only customer data we hold is the name,
            shipping address and phone number on supplier orders, which Shopify already provides to you. Email us if
            you need a copy of what DropFlow holds.
          </li>
        </ul>
        <p>
          Products you pushed to Shopify are ordinary Shopify products and stay in your store after you uninstall.
        </p>
      </LegalSection>

      <LegalSection id="security" title="Security">
        <p>
          All traffic to DropFlow uses HTTPS. Shopify and AliExpress access tokens are kept on the server and never sent to the browser.
          Every request is checked against your Shopify session or extension token and limited to your own store&rsquo;s
          data. No system is perfectly secure; if we learn of a breach that affects your data, we will tell you
          without undue delay.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies and tracking">
        <p>
          DropFlow has no advertising, analytics or tracking scripts, and no third-party cookies. Shopify sign-in
          may set cookies that are strictly needed to log you in. The browser extension reads a supplier page only
          when you choose to import it, and stores its settings in your browser.
        </p>
      </LegalSection>

      <LegalSection id="rights" title="Your rights">
        <p>
          Depending on where you live, laws such as the GDPR (EU and UK) and the CCPA (California) give you the right
          to access, correct, delete or get a copy of your personal data, and to object to or restrict its
          processing. DropFlow does not sell or share personal data for cross-context behavioural advertising.
        </p>
        <p>
          Merchants can make a request by emailing <SupportEmail />. Your customers should contact your store; their
          requests reach us through Shopify&rsquo;s data request and erasure process, described above. We answer{" "}
          {SUPPORT_RESPONSE_TIME} and complete requests within the time the law allows. We will not treat you
          differently for exercising these rights. You can also complain to your local data protection authority.
        </p>
        <p>
          Data is stored in the United States. Where data about people in other countries is transferred there, we
          rely on the safeguards the law requires for that transfer.
        </p>
      </LegalSection>

      <LegalSection id="children" title="Children">
        <p>DropFlow is a business tool for merchants and is not directed at children.</p>
      </LegalSection>

      <LegalSection id="changes" title="Changes and contact">
        <p>
          If we change this policy, we will update the effective date above and, for significant changes, tell
          merchants in the app or by email before they take effect. Questions: <SupportEmail />. See also our{" "}
          <Link to="/terms">Terms of service</Link> and <Link to="/support">Help and support</Link>.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
