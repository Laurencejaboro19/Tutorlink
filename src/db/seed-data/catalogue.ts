/**
 * Starting course catalogue for TutorLink-NG. The seed inserts these only when the slug does
 * not exist yet, so anything an admin renames, moves, archives or adds in Admin → Courses
 * is never overwritten by a deploy.
 */
type Level = "primary" | "junior_secondary" | "senior_secondary" | "tertiary" | "adult" | "postgraduate" | "professional";
export type CategorySeed = { slug: string; name: string; parent: string | null; icon?: string; description?: string; sortOrder: number };
export type CourseSeed = { slug: string; name: string; category: string; levels?: Level[]; tags?: string[] };

const SCHOOL: Level[] = ["primary", "junior_secondary", "senior_secondary"];
const SECONDARY: Level[] = ["junior_secondary", "senior_secondary"];
const TERTIARY: Level[] = ["tertiary", "postgraduate"];
const ANY: Level[] = ["adult", "professional", "tertiary", "senior_secondary"];

export const categoriesSeed: CategorySeed[] = [
  { slug: "academia", name: "Academia", parent: null, icon: "🎓", sortOrder: 1, description: "School subjects, exam preparation, university and postgraduate study." },
  { slug: "non-academia", name: "Non-Academia", parent: null, icon: "🧁", sortOrder: 2, description: "Practical, creative and life skills." },
  { slug: "technical", name: "Technical", parent: null, icon: "💻", sortOrder: 3, description: "Software, data, design, hardware and digital skills." },

  { slug: "academia-sciences", name: "Sciences", parent: "academia", icon: "🔬", sortOrder: 1 },
  { slug: "academia-non-sciences", name: "Non-Sciences", parent: "academia", icon: "📚", sortOrder: 2 },
  { slug: "academia-exam-skills", name: "Exam skills & reasoning", parent: "academia", icon: "📝", sortOrder: 3 },
  { slug: "academia-university", name: "University & postgraduate", parent: "academia", icon: "🏛️", sortOrder: 4 },

  { slug: "non-academia-food", name: "Food & baking", parent: "non-academia", icon: "🍰", sortOrder: 1 },
  { slug: "non-academia-fashion-beauty", name: "Fashion & beauty", parent: "non-academia", icon: "👗", sortOrder: 2 },
  { slug: "non-academia-creative", name: "Creative arts & media", parent: "non-academia", icon: "🎨", sortOrder: 3 },
  { slug: "non-academia-business", name: "Business & communication", parent: "non-academia", icon: "💼", sortOrder: 4 },

  { slug: "technical-software-data", name: "Software, AI & data", parent: "technical", icon: "🧠", sortOrder: 1 },
  { slug: "technical-design", name: "Design & digital marketing", parent: "technical", icon: "✏️", sortOrder: 2 },
  { slug: "technical-infrastructure", name: "Networks, cloud & security", parent: "technical", icon: "🛡️", sortOrder: 3 },
  { slug: "technical-hardware", name: "Hardware & engineering", parent: "technical", icon: "🔧", sortOrder: 4 },
];

export const coursesSeed: CourseSeed[] = [
  // Academia — Sciences
  { slug: "mathematics", name: "Mathematics", category: "academia-sciences", levels: [...SCHOOL, "tertiary"] },
  { slug: "further-mathematics", name: "Further Mathematics", category: "academia-sciences", levels: ["senior_secondary"] },
  { slug: "physics", name: "Physics", category: "academia-sciences", levels: ["senior_secondary"] },
  { slug: "chemistry", name: "Chemistry", category: "academia-sciences", levels: ["senior_secondary"] },
  { slug: "biology", name: "Biology", category: "academia-sciences", levels: ["senior_secondary"] },
  { slug: "agricultural-science", name: "Agricultural Science", category: "academia-sciences", levels: SECONDARY },
  { slug: "computer-science", name: "Computer Science / ICT", category: "academia-sciences", levels: [...SCHOOL, "tertiary"] },
  { slug: "basic-science", name: "Basic Science", category: "academia-sciences", levels: ["primary", "junior_secondary"] },
  { slug: "integrated-science", name: "Integrated Science", category: "academia-sciences", levels: ["primary", "junior_secondary"] },
  { slug: "statistics", name: "Statistics", category: "academia-sciences", levels: ["senior_secondary", ...TERTIARY] },
  { slug: "geography", name: "Geography", category: "academia-sciences", levels: SECONDARY },
  { slug: "environmental-science", name: "Environmental Science", category: "academia-sciences", levels: ["senior_secondary", "tertiary"] },
  { slug: "data-processing", name: "Data Processing", category: "academia-sciences", levels: ["senior_secondary"] },
  { slug: "technical-drawing", name: "Technical Drawing", category: "academia-sciences", levels: SECONDARY },

  // Academia — Non-Sciences
  { slug: "english-language", name: "English Language", category: "academia-non-sciences", levels: [...SCHOOL, "tertiary"] },
  { slug: "literature-in-english", name: "Literature in English", category: "academia-non-sciences", levels: SECONDARY },
  { slug: "government", name: "Government", category: "academia-non-sciences", levels: ["senior_secondary"] },
  { slug: "economics", name: "Economics", category: "academia-non-sciences", levels: ["senior_secondary", "tertiary"] },
  { slug: "commerce", name: "Commerce", category: "academia-non-sciences", levels: ["senior_secondary"] },
  { slug: "accounting", name: "Financial Accounting", category: "academia-non-sciences", levels: ["senior_secondary", "tertiary"] },
  { slug: "business-studies", name: "Business Studies", category: "academia-non-sciences", levels: ["junior_secondary"] },
  { slug: "history", name: "History", category: "academia-non-sciences", levels: SECONDARY },
  { slug: "civic-education", name: "Civic Education", category: "academia-non-sciences", levels: SCHOOL },
  { slug: "crs", name: "Christian Religious Studies", category: "academia-non-sciences", levels: SCHOOL },
  { slug: "irs", name: "Islamic Religious Studies", category: "academia-non-sciences", levels: SCHOOL },
  { slug: "social-studies", name: "Social Studies", category: "academia-non-sciences", levels: ["primary", "junior_secondary"] },
  { slug: "french", name: "French", category: "academia-non-sciences", levels: [...SCHOOL, "adult"] },
  { slug: "yoruba", name: "Yoruba", category: "academia-non-sciences", levels: [...SCHOOL, "adult"] },
  { slug: "igbo", name: "Igbo", category: "academia-non-sciences", levels: [...SCHOOL, "adult"] },
  { slug: "hausa", name: "Hausa", category: "academia-non-sciences", levels: [...SCHOOL, "adult"] },
  { slug: "other-languages", name: "Other languages", category: "academia-non-sciences", levels: [...SCHOOL, "adult"] },
  { slug: "fine-art", name: "Fine Arts", category: "academia-non-sciences", levels: SCHOOL },
  { slug: "music", name: "Music (theory)", category: "academia-non-sciences", levels: SCHOOL },
  { slug: "humanities", name: "Humanities & social sciences", category: "academia-non-sciences", levels: TERTIARY },

  // Academia — Exam skills
  { slug: "logical-reasoning", name: "Logical & Quantitative Reasoning", category: "academia-exam-skills", levels: ["primary", "junior_secondary"] },
  { slug: "verbal-reasoning", name: "Verbal Reasoning", category: "academia-exam-skills", levels: ["primary", "junior_secondary"] },

  // Academia — University & postgraduate
  { slug: "university-chemistry", name: "University Chemistry", category: "academia-university", levels: ["tertiary"] },
  { slug: "university-mathematics", name: "University Mathematics / Calculus", category: "academia-university", levels: ["tertiary"] },
  { slug: "university-physics", name: "University Physics", category: "academia-university", levels: ["tertiary"] },
  { slug: "engineering-maths", name: "Engineering Mathematics", category: "academia-university", levels: ["tertiary"] },
  { slug: "research-methodology", name: "Research Methodology", category: "academia-university", levels: TERTIARY },
  { slug: "academic-writing", name: "Academic Writing", category: "academia-university", levels: TERTIARY },
  { slug: "statistical-analysis", name: "Statistical Analysis (SPSS, R, Stata)", category: "academia-university", levels: TERTIARY },
  { slug: "thesis-supervision", name: "Thesis & dissertation support", category: "academia-university", levels: ["postgraduate"] },
  { slug: "professional-training", name: "Specialised professional training", category: "academia-university", levels: ["professional", "postgraduate"] },

  // Non-Academia
  { slug: "baking", name: "Baking", category: "non-academia-food", levels: ANY },
  { slug: "cake-decoration", name: "Cake decoration", category: "non-academia-food", levels: ANY },
  { slug: "cooking", name: "Cooking", category: "non-academia-food", levels: ANY },
  { slug: "shoemaking", name: "Shoemaking", category: "non-academia-fashion-beauty", levels: ANY },
  { slug: "fashion-design", name: "Fashion design", category: "non-academia-fashion-beauty", levels: ANY },
  { slug: "tailoring", name: "Tailoring", category: "non-academia-fashion-beauty", levels: ANY },
  { slug: "hairdressing", name: "Hairdressing", category: "non-academia-fashion-beauty", levels: ANY },
  { slug: "makeup-artistry", name: "Makeup artistry", category: "non-academia-fashion-beauty", levels: ANY },
  { slug: "photography", name: "Photography", category: "non-academia-creative", levels: ANY },
  { slug: "videography", name: "Videography", category: "non-academia-creative", levels: ANY },
  { slug: "painting", name: "Painting", category: "non-academia-creative", levels: ANY },
  { slug: "drawing", name: "Drawing", category: "non-academia-creative", levels: ANY },
  { slug: "creative-writing", name: "Creative writing", category: "non-academia-creative", levels: ANY },
  { slug: "music-practical", name: "Music (practical)", category: "non-academia-creative", levels: ANY },
  { slug: "instrument-playing", name: "Instrument playing", category: "non-academia-creative", levels: ANY },
  { slug: "entrepreneurship", name: "Entrepreneurship", category: "non-academia-business", levels: ANY },
  { slug: "business-development", name: "Business development", category: "non-academia-business", levels: ANY },
  { slug: "public-speaking", name: "Public speaking", category: "non-academia-business", levels: ANY },
  { slug: "communication-skills", name: "Communication skills", category: "non-academia-business", levels: ANY },

  // Technical
  { slug: "programming", name: "Programming & Coding (general)", category: "technical-software-data", levels: ANY },
  { slug: "software-development", name: "Software development", category: "technical-software-data", levels: ANY },
  { slug: "web-development", name: "Web development", category: "technical-software-data", levels: ANY },
  { slug: "mobile-development", name: "Mobile app development", category: "technical-software-data", levels: ANY },
  { slug: "python", name: "Python programming", category: "technical-software-data", levels: ANY },
  { slug: "javascript", name: "JavaScript", category: "technical-software-data", levels: ANY },
  { slug: "artificial-intelligence", name: "Artificial Intelligence", category: "technical-software-data", levels: ANY },
  { slug: "machine-learning", name: "Machine Learning", category: "technical-software-data", levels: ANY },
  { slug: "data-science", name: "Data Science", category: "technical-software-data", levels: ANY },
  { slug: "data-analytics", name: "Data Analytics", category: "technical-software-data", levels: ANY },
  { slug: "database-management", name: "Database management", category: "technical-software-data", levels: ANY },
  { slug: "graphic-design", name: "Graphic design", category: "technical-design", levels: ANY },
  { slug: "ui-ux-design", name: "UI/UX design", category: "technical-design", levels: ANY },
  { slug: "digital-marketing", name: "Digital marketing", category: "technical-design", levels: ANY },
  { slug: "cybersecurity", name: "Cybersecurity", category: "technical-infrastructure", levels: ANY },
  { slug: "cloud-computing", name: "Cloud computing", category: "technical-infrastructure", levels: ANY },
  { slug: "computer-networking", name: "Computer networking", category: "technical-infrastructure", levels: ANY },
  { slug: "robotics", name: "Robotics", category: "technical-hardware", levels: ANY },
  { slug: "electronics", name: "Electronics", category: "technical-hardware", levels: ANY },
  { slug: "hardware-engineering", name: "Hardware engineering", category: "technical-hardware", levels: ANY },
  { slug: "cad-3d-modelling", name: "CAD & 3D modelling", category: "technical-hardware", levels: ANY },
];

export const educationLevelsSeed: { code: string; name: string; stage: Level; sortOrder: number }[] = [
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ code: `primary-${n}`, name: `Primary ${n}`, stage: "primary" as const, sortOrder: n })),
  ...[1, 2, 3].map((n) => ({ code: `jss-${n}`, name: `JSS ${n}`, stage: "junior_secondary" as const, sortOrder: 10 + n })),
  ...[1, 2, 3].map((n) => ({ code: `ss-${n}`, name: `SS ${n}`, stage: "senior_secondary" as const, sortOrder: 20 + n })),
  { code: "undergraduate", name: "Undergraduate", stage: "tertiary", sortOrder: 30 },
  { code: "pgd", name: "Postgraduate Diploma", stage: "postgraduate", sortOrder: 40 },
  { code: "masters", name: "Master's degree", stage: "postgraduate", sortOrder: 41 },
  { code: "doctoral", name: "Doctoral studies", stage: "postgraduate", sortOrder: 42 },
  { code: "professional", name: "Professional / adult learner", stage: "professional", sortOrder: 50 },
];
