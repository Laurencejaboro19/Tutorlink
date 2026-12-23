/** Fixed facts the games are dealt from. */
export const STATES: [state: string, capital: string][] = [
  ["Abia", "Umuahia"], ["Adamawa", "Yola"], ["Akwa Ibom", "Uyo"], ["Anambra", "Awka"], ["Bauchi", "Bauchi"], ["Bayelsa", "Yenagoa"], ["Benue", "Makurdi"], ["Borno", "Maiduguri"], ["Cross River", "Calabar"], ["Delta", "Asaba"], ["Ebonyi", "Abakaliki"], ["Edo", "Benin City"],
  ["Ekiti", "Ado-Ekiti"], ["Enugu", "Enugu"], ["Gombe", "Gombe"], ["Imo", "Owerri"], ["Jigawa", "Dutse"], ["Kaduna", "Kaduna"], ["Kano", "Kano"], ["Katsina", "Katsina"], ["Kebbi", "Birnin Kebbi"], ["Kogi", "Lokoja"], ["Kwara", "Ilorin"], ["Lagos", "Ikeja"],
  ["Nasarawa", "Lafia"], ["Niger", "Minna"], ["Ogun", "Abeokuta"], ["Ondo", "Akure"], ["Osun", "Osogbo"], ["Oyo", "Ibadan"], ["Plateau", "Jos"], ["Rivers", "Port Harcourt"], ["Sokoto", "Sokoto"], ["Taraba", "Jalingo"], ["Yobe", "Damaturu"], ["Zamfara", "Gusau"],
];

export const ELEMENTS: [name: string, symbol: string][] = [
  ["Hydrogen", "H"], ["Helium", "He"], ["Lithium", "Li"], ["Beryllium", "Be"], ["Boron", "B"], ["Carbon", "C"], ["Nitrogen", "N"], ["Oxygen", "O"], ["Fluorine", "F"], ["Neon", "Ne"], ["Sodium", "Na"], ["Magnesium", "Mg"], ["Aluminium", "Al"], ["Silicon", "Si"], ["Phosphorus", "P"], ["Sulphur", "S"], ["Chlorine", "Cl"], ["Argon", "Ar"], ["Potassium", "K"], ["Calcium", "Ca"],
  ["Titanium", "Ti"], ["Chromium", "Cr"], ["Manganese", "Mn"], ["Iron", "Fe"], ["Cobalt", "Co"], ["Nickel", "Ni"], ["Copper", "Cu"], ["Zinc", "Zn"], ["Bromine", "Br"], ["Silver", "Ag"], ["Tin", "Sn"], ["Iodine", "I"], ["Barium", "Ba"], ["Platinum", "Pt"], ["Gold", "Au"], ["Mercury", "Hg"], ["Lead", "Pb"], ["Uranium", "U"],
];

/** Word and clue, by band. Each word has one common spelling and no anagram that is also a common word. */
export const WORDS: Record<"primary" | "secondary" | "adult", [word: string, clue: string][]> = {
  primary: [
    ["school", "A place where you learn"], ["pencil", "You write with it and can rub it out"], ["rabbit", "A small animal with long ears"], ["yellow", "The colour of a ripe banana"], ["market", "A place to buy and sell"], ["family", "Parents, children and relatives"], ["window", "It lets light into a room"], ["bridge", "It helps you cross a river"], ["doctor", "Someone who treats sick people"], ["planet", "Earth is one"], ["cassava", "Garri is made from it"], ["teacher", "The person who takes your class"], ["rainbow", "Seven colours in the sky"], ["library", "A place full of books"],
  ],
  secondary: [
    ["molecule", "Two or more atoms joined together"], ["democracy", "Government by the people"], ["triangle", "A shape with three sides"], ["volcano", "A mountain that can erupt"], ["electron", "A negatively charged particle"], ["equation", "A statement that two things are equal"], ["metaphor", "It says one thing is another"], ["skeleton", "The framework of bones"], ["fraction", "A part of a whole number"], ["climate", "Weather over many years"], ["parliament", "A law-making assembly"], ["hypothesis", "An idea you test by experiment"], ["continent", "Africa is one"], ["ecosystem", "Living things and their surroundings"],
  ],
  adult: [
    ["entrepreneur", "Someone who starts a business"], ["negotiate", "To reach a deal by discussion"], ["algorithm", "A step-by-step method for solving a problem"], ["curriculum", "The subjects in a course of study"], ["dividend", "A share of profit paid to shareholders"], ["empirical", "Based on observation or experiment"], ["inflation", "A general rise in prices"], ["proposal", "A plan put forward for approval"], ["constitution", "A country's highest law"], ["infrastructure", "Roads, power and other basic systems"], ["collateral", "Something pledged to secure a loan"], ["bibliography", "A list of sources"],
  ],
};
