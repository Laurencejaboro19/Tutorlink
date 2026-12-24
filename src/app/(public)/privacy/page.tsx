import Link from "next/link";
import { SUPPORT_EMAIL } from "@/lib/brand";
import { LegalPage } from "../legal-page";

export const metadata = { title: "Privacy notice" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy notice" updated="December 2026">
      <p>This notice explains how TutorLink-NG collects and uses personal data, in line with the Nigeria Data Protection Act 2023 (NDPA). This is our operational notice; it does not constitute a legal compliance certification.</p>
      <h2>What we collect</h2>
      <ul>
        <li>Account data: name, email, phone, password hash, location (state, LGA, city).</li>
        <li>Verification data for tutors, students and guardians: identity document type, number and photo, and qualification documents. Numbers are encrypted, files are private, and none of it is shown publicly.</li>
        <li>Camera pictures and a movement report, when your role needs the camera check. These count as sensitive personal data, so we ask for your consent first.</li>
        <li>Transaction data: bookings, payment references and status from Flutterwave, and materials you buy, with when you open or download them. For a printed order, the name, phone and address you give. The seller sees them only to send it, and we erase them 90 days after it arrives. We never store full card numbers.</li>
        <li>Activity data: challenge attempts, game scores, learning days, streaks, credits, reviews, notifications, security logs (IP address, user agent).</li>
        <li>Learning choices: your level, interests, reminder times and nickname. Leaderboards and achievement pages show a name or nickname, badges and streaks only. Learners under 18 always appear under a nickname.</li>
        <li>If you turn on push notifications: an address from your browser’s own push service for that device. Turning them off deletes it.</li>
        <li>If you say yes to our newsletter: that choice, and whether a newsletter was opened or a link in it was tapped, so we can see what is useful. You can unsubscribe with one tap in every newsletter or in your account.</li>
      </ul>
      <h2>Why we use it</h2>
      <ul>
        <li>To run the marketplace: matching, bookings, payments, payouts, refunds and support.</li>
        <li>To keep the platform safe: verification, fraud prevention, audit logs and dispute handling.</li>
        <li>To operate challenges, leaderboards and rewards. Leaderboards show display names and city/state only.</li>
      </ul>
      <h2>The camera check</h2>
      <p>We ask you to follow a few random movements so a reviewer can tell that a real person is there. Your own device tracks the movements. We receive one picture per movement and a short report, and a trained reviewer compares them with your document. No outside company receives them today, and a computer never makes the final decision alone.</p>
      <p>You can withdraw your consent and delete these pictures from the <Link href="/verify">verification page</Link>. They are deleted automatically 30 days after a decision, and the document photo after a year. We never run a camera check on a child. A parent or guardian gives consent for a child&apos;s sessions instead, and can withdraw it.</p>
      <h2>Sharing</h2>
      <p>Tutors and students see each other&apos;s display name and contact phone only for confirmed bookings. A tutor who sells you a material sees your first name, never your email or phone. We share data with Flutterwave (payments), our hosting and database providers, and when required by law. If we use an outside company to check an identity, the verification page names it before you agree. If text message codes, bulk email or virus scanning are switched on, the companies behind them receive only the phone number, the email address or the file they need.</p>
      <h2>Retention and deletion</h2>
      <p>You can take a copy of your data, pause your account or delete it in Settings. A deleted account closes at once, and its personal details are erased 14 days later unless you sign in again before then; booking and financial records are retained for accounting and legal purposes (up to 7 years) in minimised form.</p>
      <h2>Your rights</h2>
      <p>You may request access, correction, deletion or restriction of your data {SUPPORT_EMAIL ? <> by emailing {SUPPORT_EMAIL}</> : <> through <Link href="/support">Help &amp; support</Link> (category &ldquo;Account&rdquo;)</>}. We respond within the timelines required by the NDPA.</p>
      <h2>Minors</h2>
      <p>Accounts are for adults. Where a guardian books for a learner under 18, we collect only the information needed to deliver the session and apply additional safeguarding review to reports involving minors.</p>
    </LegalPage>
  );
}
