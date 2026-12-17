import { LegalPage, supportContact } from "@/components/public/LegalPage";

export const metadata = { title: "Privacy Policy | Work Pulse Analyzer" };

// Template policy: review with legal counsel and add your registered business and grievance-officer details before launch.
export default function Privacy() {
  const contact = supportContact();
  return <LegalPage title="Privacy Policy" updated="17 December 2026" sections={[
    ["Who we are", <p key="w">Work Pulse Analyzer provides an employee attendance and activity CRM to organizations. For employee data, the organization that uses the Service decides what is collected and why; we process that data on its behalf.</p>],
    ["What we collect", <><p><b>Organization admins:</b> name, work email, mobile number, organization details and billing records.</p><p><b>Employees:</b> profile details entered by their organization; sign-in and sign-out times; active, idle and break time while signed in; tasks, leave and attendance records; and, only when the organization enables it, the GPS location used to verify presence at the office when a work session starts.</p><p><b>Not collected:</b> keystroke contents, screenshots, browsing history, or card numbers, CVV, UPI PINs and bank credentials (payments are handled by Razorpay).</p></>],
    ["How data is used", <p key="u">To run the Service for the organization (attendance, reports, notifications), to bill the organization, to keep the Service secure (audit logs, abuse prevention) and to provide support.</p>],
    ["Isolation and security", <p key="i">Each organization’s data is kept separate and is only accessible to its own authorized members, checked on our servers for every request. Data is encrypted in transit and stored with Google Firebase. Access is role-based and important actions are recorded in an audit log.</p>],
    ["Processors", <p key="p">Google Firebase (authentication and database hosting), Razorpay (payments and invoices) and, if enabled, an email delivery provider for invitations.</p>],
    ["Retention", <p key="r">Activity data is kept for the retention period the organization configures. Organization data is not deleted because a subscription ends; an organization can ask us to delete its workspace.</p>],
    ["Your rights", <p key="y">Employees can view their own records in their panel and should contact their organization first to access, correct or erase data. Organizations and individuals can also contact us at {contact}.</p>],
    ["Changes", <p key="c">We will post updates here and notify Super Admins of material changes.</p>]
  ]} />;
}
