import Link from "next/link";
import { SUPPORT_EMAIL } from "@/lib/brand";
import { LegalPage } from "../legal-page";

export const metadata = { title: "Terms of service" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service" updated="December 2026">
      <p>These terms govern use of TutorLink-NG (&ldquo;the platform&rdquo;), a marketplace that connects learners with independent tutors in Nigeria. By creating an account you agree to them. TutorLink-NG is a marketplace: tutors are independent providers, not employees of TutorLink-NG.</p>
      <h2>Accounts</h2>
      <ul>
        <li>You must be 18 or older to hold an account. A parent or guardian may book sessions on behalf of a learner under 18 and remains responsible for that learner&apos;s participation and safety.</li>
        <li>One person, one account. A single account may hold both the student and tutor roles.</li>
        <li>You are responsible for keeping your password confidential and for activity under your account.</li>
      </ul>
      <h2>Bookings and payments</h2>
      <ul>
        <li>Prices are set by tutors. The amount you pay is calculated on our servers at booking time and shown before checkout.</li>
        <li>Registration gives basic access. Booking, messaging, publishing and other features open once your role is verified, and stop if a verification is suspended or expires. Sessions already paid for are not affected.</li>
        <li>Payments are processed by Flutterwave. A session is confirmed only after the payment is verified with the processor.</li>
        <li>Cancellations: cancel at least 24 hours before the start time for a full refund; later cancellations may receive a partial refund as shown at booking. Tutor cancellations and no-shows are refunded in full.</li>
        <li>Platform credits are promotional, non-transferable, not redeemable for cash and may expire.</li>
      </ul>
      <h2>Tutor obligations and commission</h2>
      <ul>
        <li>Tutors must provide accurate identity and qualification information and keep their availability current.</li>
        <li>A platform commission (30% Free, 20% Premium, 10% Premium+) is deducted from each completed session at the rate in force when the session was booked.</li>
        <li>Earnings become eligible for payout after session completion and the dispute window; payouts require verified bank details and may be reviewed.</li>
      </ul>
      <h2>Study materials</h2>
      <ul>
        <li>A material you buy is for your own learning. You may not share, resell or upload it anywhere. Each copy carries your name and order number.</li>
        <li>You keep a material you bought even if its seller closes their shop. We close it only when it was refunded or removed because it breaks copyright, and then you can ask for your money back.</li>
        <li>If a material cannot be opened, is not what was described or is of poor quality, report it from My Library within 14 days. We decide on a refund to the way you paid.</li>
        <li>Printed material is sent by its seller, or by us for TutorLink Originals. If it is not sent, does not arrive, or arrives damaged, report it from My Library, at the latest 14 days after it arrives. An order you do not answer about counts as arrived 14 days after it was sent. The delivery cost goes to the seller in full.</li>
        <li>Only verified tutors on Premium+ can sell. A seller states that they own the work or have permission to sell it. Each new material and each new version is reviewed before it goes on sale, but the seller remains responsible for it.</li>
        <li>Our commission on a sale is the rate of the seller&apos;s plan on that day. A seller can withdraw their share 7 days after the sale, or 7 days after a printed order arrives, or later while a problem is being looked at.</li>
        <li>When a Premium+ plan ends, the seller cannot add or change materials, and the shop is hidden 7 days later. Sales, earnings and buyers&apos; libraries are not affected.</li>
        <li>TutorLink Originals are published by TutorLink-NG itself, not by a tutor.</li>
        <li>If your work is sold here without your permission, use &ldquo;Report copyright&rdquo; on the material&apos;s page. We remove it when the report is right, and may close the seller&apos;s shop.</li>
      </ul>
      <h2>Challenges, leaderboards and rewards</h2>
      <p>Reward eligibility rules are published on the &ldquo;How rewards work&rdquo; page and may change prospectively. Fraud, automated participation, fake accounts or manipulated engagement voids eligibility and may lead to suspension.</p>
      <h2>Prohibited conduct</h2>
      <p>Harassment, discrimination, off-platform payment solicitation designed to avoid commission, impersonation, sharing of answer keys, scraping, and any unlawful activity are prohibited.</p>
      <h2>Liability</h2>
      <p>To the extent permitted by Nigerian law, TutorLink-NG is not liable for the conduct of tutors or learners, for lesson outcomes, or for indirect losses. Nothing here limits liability that cannot be limited by law.</p>
      <h2>Changes and contact</h2>
      <p>We may update these terms; material changes will be notified in-app. Questions: {SUPPORT_EMAIL ? SUPPORT_EMAIL : <Link href="/support">Help &amp; support</Link>}.</p>
    </LegalPage>
  );
}
