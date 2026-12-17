import { LegalPage, supportContact } from "@/components/public/LegalPage";

export const metadata = { title: "Terms and Conditions | Work Pulse Analyzer" };

// Template terms: review with legal counsel and add your registered business details before launch.
export default function Terms() {
  const contact = supportContact();
  return <LegalPage title="Terms and Conditions" updated="17 December 2026" sections={[
    ["Agreement", <p key="a">These terms govern the use of Work Pulse Analyzer (the “Service”) by an organization (the “Customer”) and the people it invites (“Users”). The person who registers an organization confirms they are authorized to accept these terms on its behalf.</p>],
    ["Accounts and roles", <><p>The registering person becomes the organization’s Super Admin. Other Users join only by invitation or are added by an authorized admin. The Customer is responsible for who it invites, the roles it assigns and for keeping credentials confidential.</p></>],
    ["Lawful and transparent monitoring", <><p>The Customer is the controller of the data about its employees and must have a lawful basis for monitoring, inform employees about what is recorded (the Service shows a transparency policy you can edit) and comply with applicable employment and data-protection law, including India’s Digital Personal Data Protection Act, 2023 where it applies.</p><p>The Service records attendance, session times, active/idle counts, breaks, tasks, leave and — only when the Customer enables it — office GPS verification at session start. It does not record keystroke contents, screenshots or browsing history.</p></>],
    ["Subscriptions and payment", <><p>Plans are billed per organization, monthly or yearly, in advance, through Razorpay. By subscribing you authorize recurring charges until you cancel. Prices, employee limits and taxes are shown before checkout. A free trial, where offered, is available once per organization and converts to the chosen paid plan unless cancelled before it ends.</p><p>You can upgrade, downgrade or cancel from Subscription &amp; Billing. Cancellation stops future renewals; access continues until the end of the paid period. Fees already paid are non-refundable except where required by law.</p></>],
    ["Employee limits", <p key="e">Each plan allows a maximum number of active employee accounts. Additional accounts can’t be added beyond the limit; existing accounts and data are never deleted because of a limit.</p>],
    ["Suspension and data", <p key="s">If payment fails or a subscription lapses, paid features may be restricted after any grace period, while billing and account recovery stay available. We do not delete organization data because a subscription is cancelled or expires; data is kept according to the retention period configured by the Customer. We may suspend an organization that breaches these terms.</p>],
    ["Acceptable use", <p key="u">Don’t use the Service to monitor people covertly or unlawfully, to attempt to access another organization’s data, to probe or disrupt the Service, or to upload unlawful content.</p>],
    ["Liability", <p key="l">The Service is provided on an “as is” basis. To the extent permitted by law, our total liability is limited to the fees paid by the Customer in the twelve months before the claim.</p>],
    ["Changes and contact", <p key="c">We may update these terms and will notify Super Admins of material changes. Questions: {contact}.</p>]
  ]} />;
}
