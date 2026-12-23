/**
 * Starter questions for the automatic daily challenge and the speed round, written and checked
 * for TutorLink-NG. The first option listed is the correct one; `bankRows()` spreads the
 * answers across A to D in a fixed way per question. Loaded once by the seed script; after that
 * the Super Admin manages them under Admin → TutorLink 365 → Question bank.
 */
type Lv = "primary" | "junior_secondary" | "senior_secondary" | "tertiary" | "adult";
type D = "easy" | "medium" | "hard";
type Q = [topic: string, difficulty: D, prompt: string, options: [string, string, string, string], explanation: string];

const PRIMARY: Q[] = [
  ["Mathematics", "easy", "What is 7 × 8?", ["56", "54", "48", "64"], "7 × 8 = 56."],
  ["Mathematics", "easy", "How many minutes are in two hours?", ["120", "60", "100", "200"], "One hour is 60 minutes, so two hours are 120."],
  ["Mathematics", "easy", "Which of these is an even number?", ["18", "15", "21", "33"], "18 divides by 2 with nothing left over."],
  ["Mathematics", "medium", "A mango costs ₦150. How much do 4 mangoes cost?", ["₦600", "₦450", "₦500", "₦650"], "150 × 4 = 600."],
  ["Mathematics", "medium", "What is one quarter of 100?", ["25", "20", "50", "40"], "100 ÷ 4 = 25."],
  ["Mathematics", "medium", "How many sides does a hexagon have?", ["6", "5", "7", "8"], "A hexagon has six sides."],
  ["English", "easy", "What is the plural of 'child'?", ["children", "childs", "childes", "childrens"], "'Child' has an irregular plural: children."],
  ["English", "easy", "Which word is a noun?", ["table", "run", "quickly", "happy"], "A noun names a thing. 'Table' is a thing."],
  ["English", "easy", "What is the opposite of 'ancient'?", ["modern", "old", "large", "quiet"], "Ancient means very old, so its opposite is modern."],
  ["English", "medium", "Choose the correct word: She ___ to school every day.", ["goes", "go", "going", "gone"], "With 'she', the verb takes -es: goes."],
  ["English", "medium", "Which punctuation mark ends a question?", ["?", ".", ",", "!"], "A question ends with a question mark."],
  ["Basic science", "easy", "Which part of a plant takes in water from the soil?", ["Roots", "Leaves", "Flowers", "Fruit"], "Roots absorb water and minerals from the soil."],
  ["Basic science", "easy", "Which of these is a source of light?", ["The Sun", "The Moon", "A mirror", "A book"], "The Sun makes its own light. The Moon only reflects it."],
  ["Basic science", "medium", "How many legs does an insect have?", ["6", "4", "8", "10"], "All insects have six legs. Spiders have eight and are not insects."],
  ["Basic science", "medium", "What gas do we need to breathe in to stay alive?", ["Oxygen", "Carbon dioxide", "Helium", "Smoke"], "Our bodies use oxygen to release energy from food."],
  ["Basic science", "medium", "At what temperature does pure water boil at sea level?", ["100 °C", "50 °C", "0 °C", "150 °C"], "Water boils at 100 °C and freezes at 0 °C at sea level."],
  ["General knowledge", "easy", "What is the capital of Nigeria?", ["Abuja", "Lagos", "Kano", "Ibadan"], "Abuja became the capital in December 1991."],
  ["General knowledge", "easy", "What are the colours of the Nigerian flag?", ["Green and white", "Green and yellow", "Red and white", "Blue and white"], "The flag has green, white and green stripes."],
  ["General knowledge", "medium", "On which date does Nigeria celebrate Independence Day?", ["1 October", "12 June", "25 December", "1 January"], "Nigeria became independent on 1 October 1960."],
  ["General knowledge", "medium", "How many continents are there?", ["7", "5", "6", "8"], "Africa, Antarctica, Asia, Europe, North America, Oceania and South America."],
];

const JUNIOR: Q[] = [
  ["Mathematics", "easy", "Simplify: 3a + 5a − 2a", ["6a", "8a", "10a", "6"], "3 + 5 − 2 = 6, so the answer is 6a."],
  ["Mathematics", "easy", "What is 15% of ₦2,000?", ["₦300", "₦150", "₦200", "₦350"], "0.15 × 2,000 = 300."],
  ["Mathematics", "medium", "Solve for x: 2x + 7 = 19", ["6", "13", "5", "12"], "2x = 12, so x = 6."],
  ["Mathematics", "medium", "What is the area of a triangle with base 10 cm and height 6 cm?", ["30 cm²", "60 cm²", "16 cm²", "36 cm²"], "Area = ½ × 10 × 6 = 30 cm²."],
  ["Mathematics", "medium", "What is the lowest common multiple of 4 and 6?", ["12", "24", "2", "10"], "12 is the smallest number both 4 and 6 divide into."],
  ["Mathematics", "medium", "The angles of a triangle add up to:", ["180°", "360°", "90°", "270°"], "The three angles of any flat triangle add up to 180°."],
  ["English", "easy", "Choose the correctly spelt word.", ["Necessary", "Neccessary", "Necesary", "Neccesary"], "One c and two s's: necessary."],
  ["English", "medium", "Which word is a synonym of 'brave'?", ["Courageous", "Fearful", "Careless", "Silent"], "Courageous means brave."],
  ["English", "medium", "Identify the adverb: 'He spoke softly to the baby.'", ["softly", "spoke", "baby", "to"], "'Softly' tells us how he spoke."],
  ["English", "medium", "Choose the correct option: Neither of the boys ___ here.", ["is", "are", "were", "have"], "'Neither' is singular, so it takes 'is'."],
  ["Basic science", "easy", "Which organ pumps blood around the body?", ["Heart", "Lungs", "Liver", "Kidney"], "The heart pumps blood through the blood vessels."],
  ["Basic science", "easy", "What is the process by which green plants make food?", ["Photosynthesis", "Respiration", "Digestion", "Transpiration"], "Plants use light, water and carbon dioxide to make glucose."],
  ["Basic science", "medium", "What is the SI unit of force?", ["Newton", "Joule", "Watt", "Pascal"], "Force is measured in newtons (N)."],
  ["Basic science", "medium", "Which blood cells help the body fight disease?", ["White blood cells", "Red blood cells", "Platelets", "Plasma cells only"], "White blood cells defend the body against infection."],
  ["Basic science", "medium", "Which change of state is called sublimation?", ["Solid to gas", "Liquid to gas", "Solid to liquid", "Gas to liquid"], "In sublimation a solid turns straight into a gas, as iodine and dry ice do."],
  ["Basic technology", "medium", "Which tool checks that a corner is a right angle?", ["Try square", "Hammer", "Chisel", "Spanner"], "A try square checks and marks 90° angles."],
  ["Social studies", "easy", "How many states does Nigeria have?", ["36", "30", "37", "24"], "There are 36 states, plus the Federal Capital Territory."],
  ["Social studies", "medium", "Which arm of government makes laws?", ["Legislature", "Executive", "Judiciary", "Police"], "The legislature makes laws, the executive carries them out, and the judiciary interprets them."],
  ["Geography", "medium", "Which two great rivers meet at Lokoja?", ["Niger and Benue", "Niger and Osun", "Benue and Cross", "Ogun and Osun"], "The Niger and the Benue meet at Lokoja in Kogi State."],
  ["Computer science", "easy", "Which of these is an input device?", ["Keyboard", "Monitor", "Printer", "Speaker"], "A keyboard sends data into the computer."],
];

const SENIOR: Q[] = [
  ["Mathematics", "medium", "If log₁₀ x = 2, what is x?", ["100", "20", "12", "200"], "log₁₀ x = 2 means x = 10² = 100."],
  ["Mathematics", "medium", "Solve: x² − 5x + 6 = 0", ["x = 2 or 3", "x = −2 or −3", "x = 1 or 6", "x = −1 or 6"], "The equation factorises to (x − 2)(x − 3) = 0."],
  ["Mathematics", "medium", "What is the gradient of the line y = 4x − 7?", ["4", "−7", "7", "−4"], "In y = mx + c the gradient is m, which is 4."],
  ["Mathematics", "medium", "A fair die is thrown once. What is the probability of getting a prime number?", ["1/2", "1/3", "2/3", "1/6"], "The primes are 2, 3 and 5: three outcomes out of six."],
  ["Mathematics", "hard", "The nth term of a sequence is 3n − 1. What is the sum of its first 10 terms?", ["155", "145", "165", "150"], "Sum = 3 × (1 + … + 10) − 10 = 165 − 10 = 155."],
  ["Mathematics", "medium", "What is sin 30°?", ["1/2", "√3/2", "1", "√2/2"], "sin 30° = 0.5."],
  ["Physics", "easy", "What is the SI unit of electric current?", ["Ampere", "Volt", "Ohm", "Coulomb"], "Current is measured in amperes (A)."],
  ["Physics", "medium", "A car travels 150 km in 2.5 hours. What is its average speed?", ["60 km/h", "75 km/h", "50 km/h", "65 km/h"], "150 ÷ 2.5 = 60 km/h."],
  ["Physics", "medium", "A 2 kg object accelerates at 3 m/s². What resultant force acts on it?", ["6 N", "1.5 N", "5 N", "9 N"], "F = ma = 2 × 3 = 6 N."],
  ["Physics", "medium", "Which of these is a vector quantity?", ["Velocity", "Speed", "Mass", "Temperature"], "Velocity has both size and direction."],
  ["Physics", "medium", "What is the resistance of a component carrying 2 A with 12 V across it?", ["6 Ω", "24 Ω", "10 Ω", "14 Ω"], "R = V ÷ I = 12 ÷ 2 = 6 Ω."],
  ["Chemistry", "easy", "What is the chemical formula of table salt?", ["NaCl", "KCl", "Na₂CO₃", "NaOH"], "Table salt is sodium chloride, NaCl."],
  ["Chemistry", "medium", "What is the pH of a neutral solution at 25 °C?", ["7", "0", "14", "1"], "A neutral solution has a pH of 7 at 25 °C."],
  ["Chemistry", "medium", "Which gas is given off when a dilute acid reacts with a metal such as zinc?", ["Hydrogen", "Oxygen", "Carbon dioxide", "Chlorine"], "Zinc displaces hydrogen from dilute hydrochloric or sulphuric acid."],
  ["Chemistry", "medium", "How many electrons can the second shell (n = 2) hold?", ["8", "2", "18", "32"], "A shell holds up to 2n² electrons: 2 × 2² = 8."],
  ["Chemistry", "medium", "Which type of bond forms when electrons are shared between atoms?", ["Covalent", "Ionic", "Metallic", "Hydrogen"], "Sharing a pair of electrons makes a covalent bond."],
  ["Chemistry", "hard", "What is the relative molecular mass of H₂SO₄? (H = 1, S = 32, O = 16)", ["98", "96", "82", "100"], "2 + 32 + 64 = 98."],
  ["Biology", "easy", "In which part of the cell is most ATP produced?", ["Mitochondrion", "Nucleus", "Ribosome", "Vacuole"], "Aerobic respiration takes place mainly in the mitochondria."],
  ["Biology", "medium", "Which blood group is called the universal donor for red cells?", ["O negative", "AB positive", "A positive", "B negative"], "O negative red cells carry no A, B or Rh D antigens."],
  ["Biology", "medium", "What is the function of the xylem?", ["To carry water and minerals", "To carry sugars", "To make food", "To store starch"], "Xylem carries water and minerals up from the roots. Phloem carries sugars."],
  ["English", "medium", "Choose the word nearest in meaning to 'candid'.", ["Frank", "Sweet", "Secret", "Angry"], "Candid means open and honest."],
  ["English", "medium", "Choose the correct option: If I ___ you, I would apologise.", ["were", "am", "was being", "be"], "An unreal condition uses the subjunctive: 'If I were you'."],
  ["Economics", "medium", "When the price of a normal good rises, the quantity demanded usually:", ["falls", "rises", "stays the same", "doubles"], "This is the law of demand, other things being equal."],
  ["Geography", "medium", "Which layer of the atmosphere do we live in?", ["Troposphere", "Stratosphere", "Mesosphere", "Thermosphere"], "The troposphere is the lowest layer, where weather happens."],
];

const TERTIARY: Q[] = [
  ["Mathematics", "medium", "What is the derivative of x³ with respect to x?", ["3x²", "x²", "3x", "x⁴/4"], "By the power rule, d/dx xⁿ = n·xⁿ⁻¹."],
  ["Mathematics", "medium", "What is the integral of 2x with respect to x?", ["x² + C", "2 + C", "2x² + C", "x + C"], "The derivative of x² is 2x."],
  ["Mathematics", "medium", "What is the determinant of the matrix [[2, 1], [3, 4]]?", ["5", "11", "8", "−5"], "2 × 4 − 1 × 3 = 5."],
  ["Mathematics", "hard", "What is the limit of sin(x)/x as x approaches 0?", ["1", "0", "Infinity", "It does not exist"], "This standard limit equals 1 when x is in radians."],
  ["Statistics", "easy", "Which measure of centre is least affected by extreme values?", ["Median", "Mean", "Range", "Variance"], "The median depends only on the middle of the ordered data."],
  ["Statistics", "medium", "In a normal distribution, about what share of values lies within one standard deviation of the mean?", ["68%", "50%", "95%", "99.7%"], "The 68–95–99.7 rule."],
  ["Chemistry", "medium", "What is the hybridisation of carbon in methane (CH₄)?", ["sp³", "sp²", "sp", "dsp²"], "Four single bonds in a tetrahedron use four sp³ orbitals."],
  ["Chemistry", "medium", "According to Le Chatelier's principle, increasing the pressure on a gas equilibrium favours:", ["the side with fewer gas molecules", "the side with more gas molecules", "the reactants always", "neither side ever"], "The system shifts to reduce the pressure."],
  ["Chemistry", "medium", "Avogadro's number is approximately:", ["6.022 × 10²³", "3.142 × 10²³", "9.81 × 10²³", "1.602 × 10⁻¹⁹"], "One mole contains about 6.022 × 10²³ particles."],
  ["Physics", "medium", "Which law states that energy cannot be created or destroyed?", ["First law of thermodynamics", "Second law of thermodynamics", "Newton's first law", "Ohm's law"], "The first law is the conservation of energy."],
  ["Physics", "medium", "The energy of a photon is proportional to its:", ["frequency", "wavelength", "mass", "charge"], "E = hf, so energy rises with frequency."],
  ["Biology", "medium", "Which base pairs with adenine in DNA?", ["Thymine", "Cytosine", "Guanine", "Uracil"], "In DNA, A pairs with T and G pairs with C. RNA uses uracil in place of thymine."],
  ["Biology", "medium", "Which enzyme joins DNA fragments together?", ["Ligase", "Helicase", "Lipase", "Amylase"], "DNA ligase seals breaks in the sugar–phosphate backbone."],
  ["Computer science", "easy", "What does CPU stand for?", ["Central Processing Unit", "Computer Primary Unit", "Central Program Utility", "Control Processing User"], "The CPU carries out a program's instructions."],
  ["Computer science", "medium", "What is the worst-case time complexity of binary search on a sorted list of n items?", ["O(log n)", "O(n)", "O(n log n)", "O(1)"], "Each step halves the remaining items."],
  ["Computer science", "medium", "Which data structure works on a last in, first out basis?", ["Stack", "Queue", "Array", "Graph"], "The last item pushed onto a stack is the first popped off."],
  ["Economics", "medium", "Inflation is best described as:", ["a sustained rise in the general price level", "a rise in one price", "a fall in unemployment", "a rise in exports"], "Inflation is about prices in general, over time."],
  ["Economics", "medium", "What does GDP measure?", ["The value of final goods and services produced in a country", "A government's total debt", "The value of a country's imports", "The money in circulation"], "GDP counts final output within a country's borders in a period."],
  ["Research skills", "easy", "What is plagiarism?", ["Presenting someone else's work as your own", "Citing several sources", "Repeating an experiment", "Writing in the first person"], "Using others' words or ideas without credit is plagiarism."],
  ["Research skills", "medium", "Which source is a primary source?", ["Raw data from your own experiment", "A textbook chapter", "An encyclopaedia entry", "A review article"], "Primary sources report original evidence first-hand."],
];

const ADULT: Q[] = [
  ["Numeracy", "easy", "You save ₦5,000 every month. How much will you have saved in a year, before interest?", ["₦60,000", "₦50,000", "₦65,000", "₦55,000"], "5,000 × 12 = 60,000."],
  ["Numeracy", "medium", "A ₦20,000 item is sold at 25% off. What do you pay?", ["₦15,000", "₦5,000", "₦17,500", "₦16,000"], "25% of 20,000 is 5,000, so you pay 15,000."],
  ["Numeracy", "medium", "A loan of ₦100,000 charges 10% simple interest a year. How much interest is due after 2 years?", ["₦20,000", "₦10,000", "₦21,000", "₦12,000"], "100,000 × 10% × 2 = 20,000."],
  ["Numeracy", "medium", "What is the average of 12, 15 and 18?", ["15", "14", "16", "45"], "(12 + 15 + 18) ÷ 3 = 15."],
  ["English", "easy", "Which sentence is correct?", ["Their report is over there.", "There report is over their.", "They're report is over there.", "Their report is over they're."], "'Their' shows possession and 'there' shows place."],
  ["English", "medium", "Which word means 'to make something less severe'?", ["Mitigate", "Aggravate", "Initiate", "Fabricate"], "To mitigate is to reduce how harmful something is."],
  ["English", "medium", "Which is the best way to begin a formal email to someone whose name you know?", ["Dear Mrs Bello,", "Hey!", "To whom it may concern,", "Yo Bello"], "Use 'Dear' with a title and surname when you know the name."],
  ["English", "medium", "Choose the word closest in meaning to 'concise'.", ["Brief and clear", "Long and detailed", "Rude", "Uncertain"], "Concise writing says much in few words."],
  ["Digital skills", "easy", "What does 'https' at the start of a web address tell you?", ["The connection is encrypted", "The site is always honest", "The site is free", "The page is new"], "Https protects data on the way, but a dishonest site can still use it."],
  ["Digital skills", "easy", "Which of these is the strongest password?", ["mango-River7-lantern-Drum", "password123", "12345678", "Lagos"], "Long passphrases of unrelated words are hard to guess."],
  ["Digital skills", "medium", "An email from 'your bank' asks for your PIN. What should you do?", ["Ignore the message and call the bank on its official number", "Reply with the PIN", "Click the link to check", "Forward your PIN to a friend"], "Banks never ask for a PIN by email. This is phishing."],
  ["Digital skills", "medium", "In a spreadsheet, which formula adds the cells A1 to A10?", ["=SUM(A1:A10)", "=ADD(A1-A10)", "=TOTAL(A1,A10)", "=A1+A10"], "SUM with a colon covers the whole range."],
  ["Science for life", "easy", "Which nutrient is the body's main source of energy?", ["Carbohydrates", "Vitamins", "Water", "Minerals"], "Carbohydrates are broken down to glucose, the body's main fuel."],
  ["Science for life", "medium", "Why do antibiotics not cure the common cold?", ["Colds are caused by viruses", "The dose is too small", "Colds are caused by fungi", "Antibiotics act too slowly"], "Antibiotics act on bacteria, not on viruses."],
  ["Business", "medium", "Profit is best defined as:", ["revenue minus costs", "total sales", "money in the bank", "costs minus revenue"], "Profit is what remains of revenue after all costs."],
  ["Business", "medium", "What does a balance sheet show?", ["What a business owns and owes on a given date", "Monthly sales only", "Staff attendance", "Future prices"], "It lists assets, liabilities and equity at one point in time."],
  ["Civics", "easy", "At what age can a Nigerian citizen register to vote?", ["18", "16", "21", "25"], "Citizens aged 18 and over can register."],
  ["Civics", "medium", "How long is one term of office for Nigeria's President?", ["4 years", "5 years", "6 years", "8 years"], "The Constitution sets a four-year term, with at most two terms."],
  ["General knowledge", "medium", "Which Nigerian won the Nobel Prize in Literature in 1986?", ["Wole Soyinka", "Chinua Achebe", "Ben Okri", "Buchi Emecheta"], "Wole Soyinka was the first African to win the prize."],
  ["General knowledge", "medium", "Which is the longest river in Africa?", ["Nile", "Niger", "Congo", "Zambezi"], "The Nile runs for about 6,650 km."],
];

export type BankRow = { key: string; level: Lv; topic: string; difficulty: D; prompt: string; options: { key: string; text: string }[]; correctKey: string; explanation: string };

export function bankRows(): BankRow[] {
  const sets: [Lv, Q[]][] = [["primary", PRIMARY], ["junior_secondary", JUNIOR], ["senior_secondary", SENIOR], ["tertiary", TERTIARY], ["adult", ADULT]];
  return sets.flatMap(([level, qs]) =>
    qs.map(([topic, difficulty, prompt, options, explanation], i) => {
      const at = (i * 7 + prompt.length) % 4;
      const texts = [...options.slice(1)];
      texts.splice(at, 0, options[0]);
      return { key: `starter-${level}-${i + 1}`, level, topic, difficulty, prompt, options: texts.map((text, j) => ({ key: "ABCD"[j], text })), correctKey: "ABCD"[at], explanation };
    }),
  );
}
