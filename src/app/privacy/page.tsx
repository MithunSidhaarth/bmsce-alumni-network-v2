import type { Metadata } from "next";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import Reveal from "@/components/Reveal";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Privacy policy: BMSCE Alumni Network",
  description:
    "How the BMSCE Alumni Network collects, uses, shares, secures, and retains your information, and the rights you have over your data under the DPDP Act, 2023.",
};

const HEADING = "mt-12 font-display text-2xl text-ink md:text-3xl";
const BODY = "mt-4 font-sans text-base leading-relaxed text-ink/70";
const LIST =
  "mt-4 flex flex-col gap-3 font-sans text-base leading-relaxed text-ink/70";

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="mt-2.5 h-px w-3 shrink-0 bg-gold" />
      <span>{children}</span>
    </li>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <span className="font-medium text-ink">{children}</span>;
}

const EMAIL = "bmscealumni@bmsce.ac.in";

export default function PrivacyPage() {
  return (
    <>
      <Nav />
      <main>
        <section id="top">
          <div className="mx-auto max-w-3xl px-6 pb-24 pt-20 md:px-10 md:pt-28">
            <Reveal>
              <Eyebrow>Privacy</Eyebrow>
            </Reveal>
            <Reveal delay={80}>
              <h1 className="slash mt-6 font-display text-[clamp(2.25rem,6vw,3.75rem)] leading-[1.03] tracking-tight text-ink">
                Privacy policy
              </h1>
            </Reveal>
            <Reveal delay={140}>
              <p className="mt-5 font-sans text-xs font-medium uppercase tracking-[0.2em] text-ink/70">
                Last updated: December 19, 2026
              </p>
            </Reveal>

            <Reveal delay={200}>
              <div className="mt-10 border-t border-gold/30 pt-10">
                <p className={BODY.replace("mt-4", "")}>
                  The BMSCE Alumni Network is the official alumni network of
                  B.M.S. College of Engineering, endorsed by the college and
                  operated by the B.M.S. College of Engineering Alumni
                  Association with the college&rsquo;s alumni-relations office
                  (&ldquo;we,&rdquo; &ldquo;us,&rdquo; &ldquo;our&rdquo;), to
                  connect alumni of
                  B.M.S. College of Engineering with each other, current
                  students, and the wider alumni community. This policy explains
                  what information we collect, why, and how it&rsquo;s handled.
                  It is written with India&rsquo;s Digital Personal Data
                  Protection Act, 2023 (&ldquo;DPDP Act&rdquo;) in mind; for
                  that Act, we are the Data Fiduciary for your personal data.
                </p>

                <h2 className={HEADING}>Information we collect</h2>
                <p className={BODY}>
                  When you create an account or use this site, we may collect:
                </p>
                <ul className={LIST}>
                  <Bullet>
                    <Label>Account information:</Label> your name, email address,
                    and profile photo (from Google or LinkedIn sign-in, or
                    provided directly)
                  </Bullet>
                  <Bullet>
                    <Label>Profile details:</Label> current city, year of
                    graduation, branch/degree, current company and job title, a
                    short bio, and your LinkedIn profile URL
                  </Bullet>
                  <Bullet>
                    <Label>Mentorship activity:</Label> whether you&rsquo;ve
                    opted in as a mentor or mentee, your areas of expertise or
                    interests, and messages exchanged through mentorship requests
                  </Bullet>
                  <Bullet>
                    <Label>Career activity:</Label> job/internship postings and
                    applications, including uploaded resumes and phone numbers
                    where provided
                  </Bullet>
                  <Bullet>
                    <Label>Verification details:</Label> how you chose to verify
                    (LinkedIn or a document), and any verification documents you
                    upload (see &ldquo;Verification documents&rdquo; below)
                  </Bullet>
                  <Bullet>
                    <Label>Usage information:</Label> basic activity on the site,
                    such as event RSVPs and event check-ins
                  </Bullet>
                  <Bullet>
                    <Label>Support offers:</Label> if you use the Give Back page,
                    what you offered, your organisation and any contact note
                  </Bullet>
                  <Bullet>
                    <Label>Cookies and similar technologies:</Label> we use
                    cookies and local storage to maintain your login session,
                    remember preferences, and support core site functionality. We
                    do not use cookies for advertising or cross-site tracking.
                  </Bullet>
                </ul>

                <h2 className={HEADING}>How we use this information</h2>
                <p className={BODY}>We use the information above to:</p>
                <ul className={LIST}>
                  <Bullet>
                    Verify that you are a genuine BMSCE alum or current student
                    before granting access to the directory and other member
                    features
                  </Bullet>
                  <Bullet>
                    Display your profile to other verified members in the
                    Directory (only after admin verification)
                  </Bullet>
                  <Bullet>
                    Facilitate mentorship matching and job/internship
                    applications between alumni and students
                  </Bullet>
                  <Bullet>
                    Share relevant events, newsletters, and community updates
                  </Bullet>
                  <Bullet>
                    Maintain the security and integrity of the platform
                  </Bullet>
                  <Bullet>
                    Fulfill our legitimate interest in operating a functioning
                    alumni network, and where required by applicable law, based on
                    your consent
                  </Bullet>
                </ul>

                <h2 className={HEADING}>Verification</h2>
                <p className={BODY}>
                  Verification may involve reviewing your graduation details,
                  institutional email address, or other information reasonably
                  necessary to confirm your affiliation with B.M.S. College of
                  Engineering before granting full access to member features.
                </p>

                <h2 className={HEADING}>Verification documents</h2>
                <ul className={LIST}>
                  <Bullet>
                    <Label>What is accepted:</Label> a college ID card, a fee
                    receipt, a transcript or marks card, or another document such
                    as a degree certificate or a letter from the college. Files
                    must be images (JPEG, PNG, WebP, HEIC) or PDFs, up to 10 MB
                    each and at most 5 files per member.
                  </Bullet>
                  <Bullet>
                    <Label>Who can see them:</Label> administrators and
                    verifiers only. Documents are stored in a private area with
                    no public links; administrators open them through
                    short-lived links while reviewing your account. No other
                    member can see them.
                  </Bullet>
                  <Bullet>
                    <Label>How long we keep them:</Label> at most 30 days. We
                    delete them as soon as a decision is made on your account,
                    or 30 days after you upload them, whichever comes first. You
                    can also remove a file yourself before it is reviewed.
                  </Bullet>
                </ul>

                <h2 className={HEADING}>LinkedIn data</h2>
                <p className={BODY}>
                  If you sign in with LinkedIn or link your LinkedIn account to
                  verify, LinkedIn shares your name, email address, profile photo
                  and a LinkedIn member identifier with us. We keep the
                  identifier and the date you linked the account, to record how
                  you were verified and to stop the same LinkedIn account being
                  used for several memberships. We do not read your LinkedIn
                  connections, posts or messages, and we do not post anything to
                  LinkedIn. A LinkedIn profile URL appears on your profile only if
                  you add it yourself.
                </p>

                <h2 className={HEADING}>Event check-ins and the &ldquo;Who&rsquo;s here&rdquo; list</h2>
                <p className={BODY}>
                  At events with check-in (such as Alumni Day), pressing
                  &ldquo;I&rsquo;m here&rdquo; records that you attended and when.
                  Signed-in members then see a &ldquo;Who&rsquo;s here&rdquo;
                  list showing who has arrived, with your name, photo and class
                  details. If you would rather not appear on it, write to us and
                  we will hide you; suspended or banned accounts and people you
                  have blocked are never shown. Event organisers
                  (administrators) can see and download the full attendance
                  list for an event.
                </p>

                <h2 className={HEADING}>Event photos</h2>
                <p className={BODY}>
                  Photos you add to an event are visible to signed-in members,
                  grouped under that event in the gallery. You can remove a
                  photo you added, and administrators can remove any photo.
                </p>

                <h2 className={HEADING}>Direct messages</h2>
                <p className={BODY}>
                  Messages you send to other members are private between you and
                  the people in the conversation. Administrators cannot read
                  your conversations as a matter of course. An administrator can
                  see a conversation only after a message in it is reported, and
                  only to act on that report. We store messages so they can be
                  delivered and shown in your inbox; deleting your account
                  removes them.
                </p>

                <h2 className={HEADING}>Emails and notifications</h2>
                <ul className={LIST}>
                  <Bullet>
                    <Label>Email digests:</Label> members with a confirmed email
                    address receive the Network&rsquo;s email digest. Every digest
                    has a one-click unsubscribe link, and there is a switch in Edit
                    profile. Once you unsubscribe we do not add you back.
                  </Bullet>
                  <Bullet>
                    <Label>Message emails:</Label> when another member sends you
                    a direct message you have not read, we may email you a short
                    notice (at most one per conversation every few hours). You can
                    turn these off in Messages or from the link in any such email.
                  </Bullet>
                  <Bullet>
                    <Label>Push notifications:</Label> only if you allow them in
                    your browser or device. We store the push subscription your
                    browser gives us so we can deliver them; you can turn them off
                    at any time in your browser or device settings.
                  </Bullet>
                  <Bullet>
                    <Label>Who sends them:</Label> emails are sent through Resend,
                    our email delivery provider, which receives your email address
                    and the content of the email for that purpose only.
                  </Bullet>
                </ul>

                <h2 className={HEADING}>Students and younger members</h2>
                <p className={BODY}>
                  Any current BMSCE student may join, whatever their age, along
                  with alumni of the college. There is no minimum age for
                  students. We collect only the information described above, and
                  a student can export or delete their data in the same way as
                  any other member. Where the law requires a parent or
                  guardian&rsquo;s consent for a member below a certain age, we
                  rely on the college&rsquo;s enrolment of that student and ask
                  that a parent or guardian contact us with any concern.
                </p>

                <h2 className={HEADING}>How we share information</h2>
                <p className={BODY}>
                  We do not sell your personal information. Your profile is
                  visible only to other verified, signed-in members of the
                  network, not to the public or third parties, unless you
                  choose to make specific information public (e.g., in the
                  Directory).
                </p>
                <p className={BODY}>
                  We use Supabase to host our database, files and
                  authentication, Vercel to host the website, and Resend to send
                  emails; each acts as our data processor and handles your data
                  only on our behalf. Google and LinkedIn are
                  used solely as sign-in providers and only receive the standard
                  information required to authenticate you (typically your name,
                  email, and profile photo).
                </p>
                <p className={BODY}>
                  Information submitted as part of a job or internship application
                  (including your resume, cover note, and phone number) is shared
                  only with the specific organisation or alum who posted that
                  opportunity, not with the wider network.
                </p>

                <h2 className={HEADING}>International users</h2>
                <p className={BODY}>
                  Alumni may access this service from anywhere in the world. Your
                  information may be stored and processed on servers located
                  outside your country of residence, including in jurisdictions
                  with different data protection laws than your own.
                </p>

                <h2 className={HEADING}>Security measures</h2>
                <p className={BODY}>
                  We implement reasonable technical and organizational safeguards
                  to protect your information, including encrypted connections
                  (HTTPS), secure authentication, row-level database access
                  controls, and restricted administrative access. However, no
                  internet-based service can guarantee absolute security, and we
                  cannot fully eliminate all risk.
                </p>

                <h2 className={HEADING}>Your rights</h2>
                <p className={BODY}>
                  Under the DPDP Act, and similar laws elsewhere, you have the
                  right to:
                </p>
                <ul className={LIST}>
                  <Bullet>
                    get a summary of the personal data we hold about you and how
                    it is used, and the names of those we share it with;
                  </Bullet>
                  <Bullet>
                    correct, complete or update your data (most of it directly in
                    Edit profile);
                  </Bullet>
                  <Bullet>
                    have your data erased, and withdraw consent you gave (for
                    example, to emails or push notifications) at any time;
                  </Bullet>
                  <Bullet>
                    nominate another person to exercise these rights if you die
                    or become unable to;
                  </Bullet>
                  <Bullet>
                    raise a grievance with us (see below) and, if you are not
                    satisfied, complain to the Data Protection Board of India.
                  </Bullet>
                </ul>

                <h2 className={HEADING}>Data export and deletion</h2>
                <p className={BODY}>
                  On your profile page, &ldquo;Download my data&rdquo; gives you a
                  copy of what your account holds as a file you can keep.
                  &ldquo;Delete account&rdquo; permanently removes your profile,
                  contact details and the content linked to your account. You can
                  also ask us to do either by email.
                </p>

                <h2 className={HEADING}>Data retention</h2>
                <p className={BODY}>
                  We retain your information for as long as your account is
                  active. Verification documents are kept only as described
                  above. If you delete your account, we will remove your personal
                  data within a reasonable time, except where retention is
                  required for legal or security reasons (for example, a short
                  record of moderation decisions).
                </p>

                <h2 className={HEADING}>Grievance Officer</h2>
                <p className={BODY}>
                  For any complaint or request about your personal data, write to
                  the Grievance Officer, BMSCE Alumni Network, at{" "}
                  <a
                    href={`mailto:${EMAIL}?subject=Grievance%20Officer%3A%20data%20request`}
                    className="text-oxblood underline decoration-accent underline-offset-4 transition-colors hover:text-maroon"
                  >
                    {EMAIL}
                  </a>{" "}
                  or by post to the BMSCE Alumni Network, B.M.S. College of
                  Engineering, P.O. Box No. 1908, Bull Temple Road, Basavanagudi,
                  Bengaluru 560019, Karnataka, India. We acknowledge requests
                  promptly and aim to resolve them within 30 days.
                </p>

                <h2 className={HEADING}>Contact</h2>
                <p className={BODY}>
                  If you have questions about this policy or your data, contact us
                  at:{" "}
                  <a
                    href={`mailto:${EMAIL}?subject=Privacy%20enquiry`}
                    className="text-oxblood underline decoration-accent underline-offset-4 transition-colors hover:text-maroon"
                  >
                    {EMAIL}
                  </a>
                  . We aim to respond to privacy-related requests within 30 days.
                </p>
                <p className="mt-8 border-t border-gold/25 pt-8 font-sans text-sm leading-relaxed text-ink/70">
                  We will post any updates to this Privacy Policy on this page and
                  revise the &ldquo;Last updated&rdquo; date above. Your continued
                  use of the website after such updates indicates your acceptance
                  of the revised policy.
                </p>
              </div>
            </Reveal>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
