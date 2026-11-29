/* Tajweed notes per surah.
   Source: "An Introduction to Tajweed" by Umm Muhammad, Dar Abul-Qasim (2015), pp. 18-47.
   These are short notes in our own words, for surahs the book itself names for practice.
   Surahs not listed here have no notes yet. Page numbers in the glossary refer to “Tajweed Rules”, teacher’s class notes. Read the book for the full explanation:
   https://www.abulqasimbooks.com */
const TAJWEED_SOURCE = 'Umm Muhammad, An Introduction to Tajweed (Dar Abul-Qasim, 2015); and Tajweed Rules, teacher’s class notes (understandquran.com).';
const TAJWEED_NOTES = {
  2:  ['Practice passage (66–71): noon saakinah and tanween rules: clear pronunciation, merging, turning into meem, or hiding.'],
  3:  ['Practice verse (152): meem saakinah rules: merging or hiding before meem and baa, clear before other letters.'],
  10: ['The word “Aaalaan” (آلْآن) appears twice. Its long vowel is held for six counts.'],
  11: ['Practice passage (96–99): raa is heavy or light depending on the vowel before or after it.'],
  18: ['A short pause is recommended after the word ʿiwajā (verse 1).'],
  25: ['Exception to the small madd of the pronoun haa: the vowel is not lengthened in verse 69 (ʿmuhānan).'],
  33: ['Practice passage (35): thick (tafkheem) and thin (tarqeeq) pronunciation.'],
  36: ['The opening letters Yā-Sīn: the noon is clear, with no hiding. A pause is recommended after the word marqadinā (verse 52).'],
  39: ['Exception to the small madd of the pronoun haa in verse 7: the vowel is not lengthened.'],
  54: ['Practice passage: raa rules (see also Hūd, 96–99).'],
  68: ['The opening letter noon is pronounced clearly, without hiding.'],
  69: ['A pause is optional after the word māliyah (verse 28).'],
  75: ['A pause is recommended after the word man (verse 27).'],
  79: ['Practice passage (1–14): thick and thin pronunciation.'],
  83: ['A pause is recommended after the word rāna (verse 14).'],
  85: ['Practice surah: qalqalah (the bounce on the letters qutb-jad).'],
  86: ['Practice surah: qalqalah.'],
  88: ['Practice passage (1–12): thick and thin pronunciation.'],
  100:['Practice surah: qalqalah.'],
  111:['Practice surah: qalqalah.'],
  113:['Practice surah: qalqalah.'],
};

/* Rules glossary: our own short summaries. Page numbers refer to the class notes. */
const TAJWEED_RULES = [
  { name: 'Ghunnah on noon and meem with a shaddah', page: 6, summary: 'Hold a nasal sound for two counts on a noon or meem that carries a shaddah.' },
  { name: 'Qalqalah', page: 7, summary: 'A slight bounce on the five letters qaf, ta, ba, jeem and dal when they are silent. It is strongest when you stop on them.' },
  { name: 'Heavy and light letters', page: 8, summary: 'Heavy letters are pronounced with the back of the tongue raised. All other letters are light.' },
  { name: 'Laam in the name of Allah', page: 10, summary: 'Heavy after a fatha or damma, light after a kasra, and heavy when you begin your recitation with it.' },
  { name: 'Raa: heavy or light', page: 12, summary: 'Depends on the vowel on the raa and the vowel around it. Some exceptions are listed in the notes.' },
  { name: 'Izhaar halqi (clear noon)', page: 14, summary: 'A silent noon or tanween before the six throat letters is pronounced clearly, with no nasal sound.' },
  { name: 'Iqlaab (turning the noon into meem)', page: 15, summary: 'Before the letter ba, the noon or tanween becomes a hidden meem, held with a nasal sound for two counts.' },
  { name: 'Idghaam (merging)', page: 16, summary: 'Before the letters ya, noon, meem and waw, merge the noon into the next letter, with a nasal sound. Before lam and raa, merge without the nasal sound.' },
  { name: 'Ikhfaa haqiqi (hiding the noon)', page: 18, summary: 'Before the other letters, hide the noon or tanween between clear and merged, with a nasal sound for two counts.' },
  { name: 'Ikhfaa shafawi (hiding the meem)', page: 24, summary: 'A silent meem before the letter ba is hidden with the lips almost touching, with a nasal sound for two counts.' },
  { name: 'Idghaam mithlayn saghir', page: 25, summary: 'A silent meem before another meem is merged into it, with a nasal sound.' },
  { name: 'Izhaar shafawi (clear meem)', page: 25, summary: 'A silent meem before any other letter is pronounced clearly, with the lips closing fully.' },
  { name: 'Madd tabee’i (natural madd)', page: 28, summary: 'A natural long vowel, held for two counts.' },
  { name: 'Madd badal', page: 29, summary: 'A hamza followed by a long vowel. Held for two counts.' },
  { name: 'Madd ʿiwad (at the end of a word)', page: 29, summary: 'A tanween fatha at the end of a word, when you stop, becomes a long alif. Held for two counts.' },
  { name: 'Madd ʿaarid lissukoon (madd for stopping)', page: 30, summary: 'A long vowel before a letter that is silent only because you stop there. Held for two, four or six counts.' },
  { name: 'Madd leen', page: 30, summary: 'A waw or ya after a fatha that is silent because you stop. Held for two, four or six counts.' },
  { name: 'Madd wajib muttasil (required, same word)', page: 31, summary: 'A long vowel followed by a hamza in the same word. Held for four or five counts.' },
  { name: 'Madd jaaʾiz munfasil (allowed, separate words)', page: 31, summary: 'A long vowel at the end of a word followed by a hamza at the start of the next word. Held for four or five counts.' },
  { name: 'Madd laazim (required, six counts)', page: 32, summary: 'A long vowel followed by a letter with a shaddah, or by a silent letter in the same word. Always held for six counts.' },
  { name: 'Stopping at the end of words', page: 36, summary: 'Rules change for tanween, taa marbootah, the letters qalqalah, and words that end in a silent letter. Check the notes before stopping.' },
  { name: 'Qualities of letters', page: 38, summary: 'Each letter has qualities such as hams and jahr, shiddah and rakhwah, and isti laa and istifaal. These shape its sound.' },
];
