import type { MetaFunction } from "react-router";
import { Link } from "react-router";

import { LegalLayout, LegalSection, PlanLimitsTable, SupportEmail } from "../components/views/LegalLayout";
import { LEGAL_EFFECTIVE_DATE, OPERATOR_COUNTRY } from "../config/legal";
import { ANNUAL_MONTHS_CHARGED } from "../lib/billing";

// Public terms of service. No loader, no Shopify auth, no database.
// Plan prices and limits come from PLANS in app/lib/billing.ts.

export const meta: MetaFunction = () => [
  { title: "Terms of service · DropFlow" },
  { name: "description", content: "The terms that apply when you install and use DropFlow on your Shopify store." },
];

const TOC = [
  { id: "agreement", label: "Agreement" },
  { id: "service", label: "The service" },
  { id: "plans", label: "Plans and billing" },
  { id: "your-responsibilities", label: "Your responsibilities" },
  { id: "suppliers", label: "Suppliers and marketplaces" },
  { id: "ai", label: "AI product copy" },
  { id: "acceptable-use", label: "Acceptable use" },
  { id: "data", label: "Your data" },
  { id: "termination", label: "Cancellation and termination" },
  { id: "disclaimers", label: "Disclaimers" },
  { id: "liability", label: "Limitation of liability" },
  { id: "indemnity", label: "Indemnity" },
  { id: "law", label: "Governing law" },
  { id: "changes", label: "Changes and contact" },
];

export default function TermsOfService() {
  return (
    <LegalLayout
      eyebrow="Legal"
      title="Terms of service"
      lead="The agreement between you and DropFlow when you install and use the app on your Shopify store."
      meta={<>Effective {LEGAL_EFFECTIVE_DATE}</>}
      toc={TOC}
    >
      <LegalSection id="agreement" title="Agreement">
        <p>
          These terms are an agreement between you, the Shopify merchant who installs DropFlow (&ldquo;you&rdquo;), and
          DropFlow, based in {OPERATOR_COUNTRY} (&ldquo;DropFlow&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). By
          installing or using DropFlow you accept these terms and our <Link to="/privacy">Privacy policy</Link>. If
          you use DropFlow for a business, you confirm you can accept these terms for it. Your use of Shopify is also
          governed by Shopify&rsquo;s own terms.
        </p>
      </LegalSection>

      <LegalSection id="service" title="The service">
        <p>
          DropFlow helps you import products from suppliers such as AliExpress, Alibaba and Temu, edit and price
          them, push them to your Shopify store, and fulfil orders through the supplier with tracking. Features
          depend on your plan. We may improve, change or remove features over time; if a change materially reduces
          a paid feature, we will tell you in advance.
        </p>
      </LegalSection>

      <LegalSection id="plans" title="Plans and billing">
        <PlanLimitsTable />
        <ul>
          <li>
            Paid plans are subscriptions billed by Shopify through Shopify Billing, in US dollars, and appear on
            your Shopify invoice. You approve every charge in Shopify before it starts. We never see your card
            details.
          </li>
          <li>
            Monthly plans renew every 30 days. Annual plans are charged once a year at {ANNUAL_MONTHS_CHARGED} times
            the monthly price.
          </li>
          <li>
            Import and AI rewrite allowances reset on the first day of each calendar month (UTC). Unused allowance
            does not carry over. Editing, pushing or syncing a product does not use an import.
          </li>
          <li>
            You can upgrade, downgrade or cancel at any time from the Plan page in DropFlow. Uninstalling DropFlow
            cancels your subscription. Shopify applies any credit or proration under its billing rules.
          </li>
          <li>
            We may change prices or plan limits. Price changes for an existing subscription need your approval in
            Shopify before they apply.
          </li>
          <li>Taxes are charged by Shopify where they apply.</li>
        </ul>
      </LegalSection>

      <LegalSection id="your-responsibilities" title="Your responsibilities">
        <ul>
          <li>You run your store. You decide what you sell, at what price, and what you tell your customers.</li>
          <li>
            You are responsible for the products you list and sell, including their safety, labelling, product
            descriptions, claims, intellectual property (brands, images and text), customs, import rules and taxes,
            and for complying with consumer protection and advertising laws where you sell.
          </li>
          <li>
            You are responsible for customer service, returns, refunds and chargebacks with your customers, and for
            your own privacy notice to them.
          </li>
          <li>Review imported and AI-written product content before you publish it.</li>
          <li>Keep your Shopify, AliExpress and extension credentials secure.</li>
        </ul>
      </LegalSection>

      <LegalSection id="suppliers" title="Suppliers and marketplaces">
        <ul>
          <li>
            DropFlow is not affiliated with, endorsed by or a partner of AliExpress, Alibaba, Temu or any supplier.
            Your purchases from suppliers are between you and the supplier, under the supplier&rsquo;s terms.
          </li>
          <li>
            You must follow the terms of service of every marketplace and supplier you use, including AliExpress,
            Alibaba and Temu, and their rules on copying product content and images, and on reselling.
          </li>
          <li>
            We do not guarantee supplier stock, prices, shipping costs, delivery times, product quality or that a
            supplier will accept or ship an order. Prices and stock shown in DropFlow come from the supplier and can
            change at any time, including between import, sync and order.
          </li>
          <li>
            Orders placed through DropFlow&rsquo;s AliExpress connection are created in your AliExpress account and
            paid by you there. You are responsible for checking and paying for them.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="ai" title="AI product copy">
        <p>
          On plans that include it, DropFlow can suggest product titles, descriptions, SEO fields and tags using an
          AI model. Suggestions are only saved when you apply them. AI output can be wrong or incomplete; check it
          for accuracy before you publish it. You are responsible for the content you publish.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="Acceptable use">
        <p>You agree not to:</p>
        <ul>
          <li>use DropFlow to sell illegal, counterfeit, unsafe or infringing products;</li>
          <li>misuse, overload, probe or attack the service, or get around plan limits or security;</li>
          <li>copy, resell or reverse engineer DropFlow, except where the law allows;</li>
          <li>use DropFlow in a way that breaks Shopify&rsquo;s terms or any law.</li>
        </ul>
        <p>We may suspend access that puts the service, other merchants or customers at risk.</p>
      </LegalSection>

      <LegalSection id="data" title="Your data">
        <p>
          You own your store data and the product content you create. You give us permission to process it only to
          provide DropFlow, as described in the <Link to="/privacy">Privacy policy</Link>. DropFlow and its software,
          design and brand remain ours.
        </p>
      </LegalSection>

      <LegalSection id="termination" title="Cancellation and termination">
        <p>
          You can stop using DropFlow at any time by uninstalling it from Shopify. We may end or suspend your access
          if you break these terms, or stop offering DropFlow with reasonable notice. Products you pushed to Shopify
          stay in your store. Data deletion after uninstall is described in the{" "}
          <Link to="/privacy#retention">Privacy policy</Link>.
        </p>
      </LegalSection>

      <LegalSection id="disclaimers" title="Disclaimers">
        <p>
          DropFlow is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the fullest extent the law
          allows, we disclaim all warranties, express or implied, including merchantability, fitness for a
          particular purpose and non-infringement. We do not promise that DropFlow will be uninterrupted or
          error-free, or that it will produce any level of sales or profit.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Limitation of liability">
        <p>
          To the fullest extent the law allows, DropFlow is not liable for indirect, incidental, special,
          consequential or punitive damages, or for lost profits, revenue, sales, data or goodwill, arising from
          your use of DropFlow, suppliers or marketplaces. Our total liability for any claim relating to DropFlow is
          limited to the amount you paid us for DropFlow in the 12 months before the claim. Some places do not allow
          these limits, so they may not all apply to you.
        </p>
      </LegalSection>

      <LegalSection id="indemnity" title="Indemnity">
        <p>
          You agree to defend and indemnify DropFlow against claims by third parties arising from the products you
          sell, the content you publish, or your breach of these terms or the law.
        </p>
      </LegalSection>

      <LegalSection id="law" title="Governing law">
        <p>
          These terms are governed by the laws of the United States and of the state in which DropFlow is based,
          without regard to conflict-of-law rules. If any part of these terms cannot be enforced, the rest stays in
          effect.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes and contact">
        <p>
          We may update these terms. We will change the effective date above and, for significant changes, tell
          you in the app or by email before they take effect. Using DropFlow after that means you accept the updated
          terms. Questions: <SupportEmail />, or see <Link to="/support">Help and support</Link>.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
