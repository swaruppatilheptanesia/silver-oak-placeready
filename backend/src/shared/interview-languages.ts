/**
 * Languages an AI voice interview can be conducted in (Batch F — SR 24/25). BCP-47 codes shared by
 * Sarvam STT/TTS. `PrTestType.ai_languages` holds the subset a TPO allows; the student picks one.
 * Kept server-side so the console checkboxes, the mobile chips and the agent agree on one list.
 */
export interface InterviewLanguage {
  code: string;
  label: string; // English name (console)
  native: string; // name in its own script (student app chips)
}

export const INTERVIEW_LANGUAGES: InterviewLanguage[] = [
  { code: 'en-IN', label: 'English', native: 'English' },
  { code: 'hi-IN', label: 'Hindi', native: 'हिन्दी' },
  { code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'mr-IN', label: 'Marathi', native: 'मराठी' },
  { code: 'ta-IN', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te-IN', label: 'Telugu', native: 'తెలుగు' },
  { code: 'kn-IN', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'bn-IN', label: 'Bengali', native: 'বাংলা' },
  { code: 'pa-IN', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'ml-IN', label: 'Malayalam', native: 'മലയാളം' },
];

export const DEFAULT_INTERVIEW_LANGUAGES = ['en-IN', 'hi-IN', 'gu-IN'];
export const DEFAULT_INTERVIEW_LANGUAGE = 'en-IN';

export function isInterviewLanguage(code: string): boolean {
  return INTERVIEW_LANGUAGES.some((l) => l.code === code);
}

export function languageName(code: string | null | undefined): string {
  return INTERVIEW_LANGUAGES.find((l) => l.code === code)?.label ?? 'English';
}

/** The `{code,label,native}` rows for a test type's allowed list (unknown codes dropped, never empty). */
export function languageOptions(codes: string[] | null | undefined): InterviewLanguage[] {
  const picked = (codes?.length ? codes : DEFAULT_INTERVIEW_LANGUAGES)
    .map((c) => INTERVIEW_LANGUAGES.find((l) => l.code === c))
    .filter((l): l is InterviewLanguage => !!l);
  return picked.length ? picked : [INTERVIEW_LANGUAGES[0]];
}

/** The language a session runs in: the student's pick when allowed, else the test type's first. */
export function resolveInterviewLanguage(requested: string | null | undefined, allowed: string[] | null | undefined): string {
  const options = languageOptions(allowed);
  return options.find((l) => l.code === requested)?.code ?? options[0].code;
}
