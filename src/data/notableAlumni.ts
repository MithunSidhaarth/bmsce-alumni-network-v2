export type NotableAlum = {
  name: string;
  role: string;
  /** Graduation year, when known. Never a year of joining. */
  batch?: string;
  /**
   * Branch, when known, in the same words as the member profile list
   * (src/lib/constants.ts), e.g. "Electronics & Communication".
   */
  dept?: string;
  /** "YYYY-MM-DD", or a year when only that is known. Set only for alumni who have died. */
  passedAway?: string;
  /** For a joint entry: each person's own branch and batch. */
  members?: { name: string; dept?: string; batch?: string; passedAway?: string }[];
  /** Portrait in /public. Alumni without one get a monogram card. */
  photo?: string;
  /** A short summary, shown on the Notable Alumni page. */
  bio?: string;
  /** Attribution the photo's licence asks for. */
  photoCredit?: string;
};

// Real BMSCE alumni. The names and the first five entries' batch years came
// from the alumni association. Branch, batch and dates were then checked
// against the published sources noted on each entry (December 2026). Where
// no reliable source gives a fact, it is left out rather than guessed, and
// the alumni association is asked to confirm it. Nothing is quoted on
// anyone's behalf.
export const notableAlumni: NotableAlum[] = [
  // Batch from the alumni association. No published source names his branch or year.
  { name: "Sujith Somasundar", role: "Former India cricketer", batch: "1994", photo: "/sujith-somasundar.jpg" },
  // Batch from the alumni association. Source for the role: https://www.irec.asia/2023/narendra.php (no college or year given).
  { name: "Naren", role: "CEO, Nandu Foods", batch: "1995", photo: "/naren.jpg" },
  // Batch from the alumni association. He left Roblox in November 2026:
  // source: https://www.exchange4media.com/people/sunil-rao.html
  { name: "Sunil Rao", role: "Former MD, Roblox India", batch: "1996", photo: "/sunil-rao.jpg" },
  // source: https://en.wikipedia.org/wiki/Dinesh_Gundu_Rao (B.E. electronics and communications, BMSCE, 1992)
  {
    name: "Dinesh Gundu Rao",
    role: "Member of the Karnataka Legislative Assembly",
    dept: "Electronics & Communication",
    batch: "1992",
    photo: "/dinesh-gundu-rao.jpg",
  },
  // Batch from the alumni association. No published source names her branch or year.
  { name: "Lathika Pai", role: "Microsoft", batch: "1990", photo: "/lathika-pai.jpg" },
  {
    // source: https://en.wikipedia.org/wiki/Bhawana_Kanth (B.E. Medical Electronics, BMSCE, graduated 2014)
    name: "Bhawana Kanth",
    role: "Indian Air Force fighter pilot",
    dept: "Medical Electronics",
    batch: "2014",
    photo: "/bhawana-kanth.jpg",
    photoCredit: "Photo: Ministry of Defence (PIB), GODL-India",
    bio: "One of India's first three women fighter pilots, commissioned in 2016. The first woman cleared for daytime combat missions on the MiG-21 Bison (2019), she later flew the Su-30 MKI and became the first woman to complete the Fighter Combat Leader course.",
  },
  {
    // source: https://en.wikipedia.org/wiki/Nikhil_Chinapa (degree in architecture, BMSCE; no year given)
    name: "Nikhil Chinapa",
    role: "DJ, VJ, host and festival curator",
    dept: "Architecture",
    photo: "/nikhil-chinapa.jpg",
    photoCredit: "Photo: Bollywood Hungama, CC BY 3.0",
    bio: "Long associated with MTV India, including Roadies and Splitsvilla. He helped popularise EDM in India and co-founded the Sunburn Festival in 2007.",
  },
  {
    // source: https://en.wikipedia.org/wiki/Sanchari_Vijay (studied engineering at BMSCE, branch and
    // year not given; died 15 June 2021). Date also in https://www.udayavani.com/english-news/journey-of-a-young-man-from-kadur-full-of-dreams-ends-so-soon-and-suddenly
    name: "Sanchari Vijay",
    role: "Actor, National Film Award winner",
    passedAway: "2021-06-15",
    photo: "/sanchari-vijay.jpg",
    photoCredit: "Photo: Pavanaja, CC BY-SA 4.0",
    bio: "Kannada film and stage actor who won the National Film Award for Best Actor for Naanu Avanalla... Avalu, playing a transgender character. He also won state and Filmfare Critics awards and was active in theatre with Sanchari Theatre.",
  },
  {
    // source: https://en.wikipedia.org/wiki/Vasant_Honavar (B.E. Electronics & Communications, BMSCE, 1982)
    name: "Vasant Honavar",
    role: "Huck Chair in Biomedical Data Sciences and AI, Penn State",
    dept: "Electronics & Communication",
    batch: "1982",
    bio: "AI, machine learning, data science, bioinformatics and causal inference researcher. An AAAS Fellow who has led major AI research labs and centres.",
  },
  {
    // source (Narayan, mechanical engineering): https://www.evoindia.com/top-news/electric-is-the-way-forward-says-narayan-subramaniam-ultraviolette-ceo-and-head-of-design-on-the-future-of-mobility
    // source (Niraj, Computer Science, graduated 2008): https://medium.com/blog-ctotalk-in/ctotalk-in-conversation-with-ultraviolette-automotives-cto-niraj-rajmohan-a37011625c22
    name: "Narayan Subramaniam & Niraj Rajmohan",
    role: "Co-founders of Ultraviolette (CEO and CTO)",
    members: [
      { name: "Narayan Subramaniam", dept: "Mechanical" },
      { name: "Niraj Rajmohan", dept: "Computer Science", batch: "2008" },
    ],
    bio: "Rivals for the top rank at school, then friends at BMSCE, where the two won most of the city's engineering contests together. Today they build electric motorcycles.",
  },
  {
    // source: https://yourstory.com/smbstory/restaurant-chain-vasudev-adiga-paakashala-food-business
    // ("an electronics engineer from BMS College of Engineering"). Batch from the alumni association.
    name: "Vasudeva Adiga",
    role: "Founder, Vasudev Adiga's and Paakashala",
    dept: "Electronics",
    batch: "1984",
    bio: "Denied a US visa for a master's, he worked in industry for a while, then drew on his family's restaurant roots (his mother founded Brahmin's Coffee Bar) to start Adiga's in Basavanagudi in 1993. He grew it to about 30 outlets, sold the brand in 2017 and went on to launch Paakashala.",
  },
  {
    // source: https://www.marketscreener.com/insider/VIKRAM-SHENOY-A103QO/ (undergraduate degree, BMSCE;
    // branch and year not given). Branch from the alumni association.
    name: "Vikram Shenoy",
    role: "Managing Director, Deloitte Digital",
    dept: "Computer Science",
    bio: "One of the four founders of the test-prep platform Magoosh (2009). Now India Offering Leader for Advertising, Marketing and Commerce at Deloitte Digital.",
  },
];
