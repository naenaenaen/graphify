import type { ReactNode } from "react";
import type { MetaFunction } from "react-router";
import { Link } from "react-router";

import { LegalLayout, LegalSection, PlanLimitsTable, SupportEmail } from "../components/views/LegalLayout";
import { SUPPORT_EMAIL, SUPPORT_RESPONSE_TIME } from "../config/legal";
import { PLAN_ORDER, PLANS, minimumTierFor } from "../lib/billing";

// Public help and support page. No loader, no Shopify auth, no database.
// Plan numbers come from PLANS in app/lib/billing.ts.

export const meta: MetaFunction = () => [
  { title: "Help and support · DropFlow" },
  { name: "description", content: `Get help with DropFlow. Email ${SUPPORT_EMAIL}; we reply ${SUPPORT_RESPONSE_TIME}.` },
];

const AUTO_ORDER_TIER = PLANS[minimumTierFor("autoOrderAliexpress")].name;
const AI_TIERS = PLAN_ORDER.filter((t) => PLANS[t].features.aiCopy).map((t) => PLANS[t].name);
const SYNC_TIERS = PLAN_ORDER.filter((t) => PLANS[t].features.autoSync).map((t) => PLANS[t].name);

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

interface Faq {
  q: string;
  a: ReactNode;
}

const FAQS: Faq[] = [
  {
    q: "How do I connect AliExpress?",
    a: (
      <>
        <p>
          In Shopify admin, open DropFlow, go to <strong>Settings</strong>, then <strong>AliExpress</strong>, and
          click <strong>Connect AliExpress</strong>. Sign in to your AliExpress buyer account and approve access.
          You return to DropFlow with the account shown as connected.
        </p>
        <p>
          Connecting gives imports full variant data and lets DropFlow place orders for you. You can disconnect at
          any time on the same page. Importing by link works without connecting.
        </p>
      </>
    ),
  },
  {
    q: "How do I install the browser extension?",
    a: (
      <>
        <p>The DropFlow Importer extension works in Chrome and Edge.</p>
        <ol>
          <li>Add the DropFlow Importer extension to your browser and pin it to the toolbar.</li>
          <li>
            In DropFlow, open <strong>Settings</strong>, then <strong>Browser extension</strong>, and copy the{" "}
            <strong>App URL</strong> and the <strong>Access token</strong> (it starts with{" "}
            <code className="lg-code">dfx_</code>).
          </li>
          <li>
            Click the DropFlow icon in the toolbar, open <strong>Connect store</strong>, paste both values and click{" "}
            <strong>Save</strong>.
          </li>
        </ol>
        <p>
          Then click <strong>Import to DropFlow</strong> on any AliExpress, Alibaba or Temu product page. If you
          regenerate the token in Settings, the old one stops working at once; paste the new one into the
          extension.
        </p>
      </>
    ),
  },
  {
    q: "How many products can I import, and how many AI rewrites do I get?",
    a: (
      <>
        <PlanLimitsTable />
        <p>
          Each product added to your import list counts as one import, whether by link, bulk import, the extension
          or Discover. Editing, pushing or syncing a product doesn&rsquo;t use another import. AI rewrites and
          translations are included on {list(AI_TIERS)}. Allowances reset on the first day of each calendar month
          (UTC). Change your plan any time from the <strong>Plan</strong> page in DropFlow.
        </p>
      </>
    ),
  },
  {
    q: "How does auto-order work?",
    a: (
      <>
        <p>
          When a customer buys a product you imported with DropFlow, the order appears in DropFlow&rsquo;s{" "}
          <strong>Orders</strong> page with the matching supplier products and variants.
        </p>
        <ul>
          <li>
            On {AUTO_ORDER_TIER} and higher plans, with AliExpress connected, click{" "}
            <strong>Place with AliExpress</strong>. DropFlow creates the order in your AliExpress account with the
            customer&rsquo;s shipping address. You then pay for it in AliExpress.
          </li>
          <li>
            For other suppliers, or on the free plan, buy the items on the supplier&rsquo;s site and click{" "}
            <strong>Mark as placed</strong>.
          </li>
          <li>
            When the supplier ships, click <strong>Check tracking</strong> (AliExpress) or enter the tracking number,
            then fulfil. DropFlow adds the tracking to the Shopify order, and Shopify emails your customer.
          </li>
        </ul>
        {SYNC_TIERS.length ? (
          <p>
            Automatic price and stock sync is included on {list(SYNC_TIERS)}.
          </p>
        ) : null}
      </>
    ),
  },
  {
    q: "How do I uninstall, and what gets deleted?",
    a: (
      <>
        <p>
          In Shopify admin, go to <strong>Settings</strong>, then <strong>Apps and sales channels</strong>, choose
          DropFlow and click <strong>Uninstall</strong>. Uninstalling also cancels any paid plan.
        </p>
        <ul>
          <li>
            Right away, DropFlow deletes your Shopify sessions and your AliExpress connection, and your extension
            token stops working.
          </li>
          <li>
            48 hours later, Shopify tells DropFlow to erase your store&rsquo;s data, and we delete your import list,
            supplier orders (including customer names and addresses), settings and usage records.
          </li>
          <li>Products you already pushed stay in your Shopify store as ordinary products.</li>
        </ul>
        <p>
          Details are in the <Link to="/privacy#retention">Privacy policy</Link>.
        </p>
      </>
    ),
  },
];

export default function Support() {
  return (
    <LegalLayout
      eyebrow="Support"
      title="Help and support"
      lead="Questions about DropFlow, your plan or an order? Email us, or start with the answers below."
    >
      <div className="lg-contact">
        <p className="lg-contact__label">Email support</p>
        <SupportEmail />
        <p className="lg-contact__note">
          We reply {SUPPORT_RESPONSE_TIME}. Include your store&rsquo;s myshopify.com address and, for an order, its
          order number.
        </p>
      </div>

      <LegalSection id="faq" title="Frequently asked questions">
        <div className="lg-faq">
          {FAQS.map((faq) => (
            <details key={faq.q} className="lg-faq__item">
              <summary>{faq.q}</summary>
              <div className="lg-faq__body">{faq.a}</div>
            </details>
          ))}
        </div>
      </LegalSection>

      <LegalSection id="more" title="More">
        <p>
          Read our <Link to="/privacy">Privacy policy</Link> and <Link to="/terms">Terms of service</Link>. To make a
          privacy request, email <SupportEmail />.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
