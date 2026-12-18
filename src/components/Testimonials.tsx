import { seeded } from "@/lib/format";
import TestimonialCarousel from "@/components/TestimonialCarousel";

type Testimonial = {
  quote: string;
  name: string;
  batch: string | null; // graduation year, shown as "Class of 2024"; null when unknown
  dept: string | null; // branch, in the words of src/lib/constants.ts; null when unknown
  passedAway?: string; // "YYYY-MM-DD" or a year; only for a member who has died
  initials: string;
};

// Hardcoded member testimonials for the logged-out (marketing) homepage.
// Branch and batch are as the members gave them; a null is a detail that
// is not on record yet (ask the site owner rather than guess).
const TESTIMONIALS: Testimonial[] = [
  {
    quote:
      "The BMSCE Alumni Network has been a great way for me to connect with alumni, through casual meetups at home and the larger network. Chatting with people who've been through the same journey, now working in all kinds of industries, has opened my eyes to how the real world works. It's helped me grow both personally and professionally!",
    name: "Arundati Rao",
    batch: "2024",
    dept: null,
    initials: "AR",
  },
  {
    quote:
      "In my final year, I was struggling to find a UI/UX design internship. I connected with an alumnus who referred me, and that internship converted into a full-time role at a company also started by a BMSCE alumnus. I'm grateful to be part of a community where alumni keep creating opportunities for each other.",
    name: "Bharath Gorental",
    batch: null,
    dept: null,
    initials: "BG",
  },
  {
    quote:
      "Together with my classmates, I contributed to a scholarship supporting BMSCE students with financial need. It felt meaningful to come together again and to give back to my community. I hope our contribution encourages more alumni to support students who need a helping hand.",
    name: "Sai Prashanth",
    batch: "2018",
    dept: "Industrial Engineering & Management",
    initials: "SP",
  },
  {
    quote:
      "As a recent MBA grad recruiting for product and strategy roles, I joined the USA mentorship program looking for guidance in one of the toughest job markets in the recent past. My mentor was friendly and direct, and I genuinely enjoyed our conversations. I highly recommend the program to fellow BMSCE alumni navigating the US job market.",
    name: "Akshay Acharya",
    batch: "2019",
    dept: "Mechanical",
    initials: "AA",
  },
];

// The letters are real quotes from members, kept exactly as given. They are
// shown as a small pile of letters, one on top at a time.
export default function Testimonials() {
  return (
    <section aria-labelledby="letters-title" className="overflow-hidden border-t border-ink/10">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 md:px-10 md:py-28 lg:grid-cols-[0.75fr_1.25fr] lg:gap-16">
        <div className="lg:pt-6">
          <p className="label-mono text-tangerine">In their words</p>
          <h2 id="letters-title" className="mt-4 max-w-md font-display text-[clamp(2.2rem,6vw,4rem)] leading-[0.95]">
            What the Network <span className="serif-accent hl">did for them</span>.
          </h2>
          <p className="mt-5 max-w-sm text-lg leading-relaxed text-ink/80">
            Members wrote these in their own words. We print them as they were given to us.
          </p>
        </div>
        <TestimonialCarousel
          items={TESTIMONIALS.map((t) => ({
            quote: t.quote,
            name: t.name,
            batch: t.batch,
            dept: t.dept,
            passedAway: t.passedAway,
            initials: t.initials,
            tilt: `${((seeded(t.name) - 0.5) * 1.6).toFixed(2)}deg`,
          }))}
        />
      </div>
    </section>
  );
}
