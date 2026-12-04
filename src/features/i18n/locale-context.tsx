"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Locale = "en" | "hi";

const DICTIONARY: Record<Locale, Record<string, string>> = {
  en: {
    "nav.workspace": "WORKSPACE",
    "nav.dashboard": "Dashboard",
    "nav.timetable": "Timetable",
    "nav.roomFinder": "Room finder",
    "nav.studentLookup": "Student lookup",
    "nav.myProfile": "My profile",
    "nav.sectionAnalytics": "Section analytics",
    "nav.examOverrides": "Exam overrides",
    "nav.publishTimetable": "Publish schedule",
    "nav.buildings": "Campus blocks",
    "nav.calendarFeeds": "Calendar feeds",
    "nav.notifications": "Notifications",
    "nav.makeupPolls": "Makeup polls",
    "nav.leaveImpact": "Leave & impact",
    "nav.makeupScheduler": "Makeup scheduler",
    "nav.coverRequests": "Cover & exceptions",
    "nav.resolutions": "Resolutions",
    "nav.simulation": "What-if simulation",
    "nav.masterData": "Master data",
    "nav.delivery": "Class delivery",
    "nav.classesOwed": "Classes owed",
    "nav.workload": "Workload",
    "nav.reports": "Reports",
    "nav.audit": "Audit",
    "nav.accountAccess": "Account access",
    "sidebar.headline": "A little more clarity.\nA better academic week.",
    "sidebar.sub": "Your schedule, rooms, leave and analytics in one considered space.",
    "sidebar.cta": "Open timetable",
  },
  hi: {
    "nav.workspace": "कार्यक्षेत्र",
    "nav.dashboard": "डैशबोर्ड",
    "nav.timetable": "समय-सारणी",
    "nav.roomFinder": "खाली कक्ष खोजें",
    "nav.studentLookup": "छात्र प्रोफ़ाइल",
    "nav.myProfile": "मेरी प्रोफ़ाइल",
    "nav.sectionAnalytics": "सेक्शन विश्लेषण",
    "nav.examOverrides": "परीक्षा कक्ष बदलाव",
    "nav.publishTimetable": "समय-सारणी अपलोड",
    "nav.buildings": "परिसर भवन",
    "nav.calendarFeeds": "कैलेंडर फ़ीड",
    "nav.notifications": "सूचनाएं",
    "nav.makeupPolls": "मेकअप मतदान",
    "nav.leaveImpact": "अवकाश और प्रभाव",
    "nav.makeupScheduler": "अतिरिक्त कक्षा (मेकअप)",
    "nav.coverRequests": "वैकल्पिक कक्षा",
    "nav.resolutions": "समाधान",
    "nav.simulation": "सिमुलेशन",
    "nav.masterData": "मास्टर डेटा",
    "nav.delivery": "कक्षा वितरण",
    "nav.classesOwed": "शेष कक्षाएं",
    "nav.workload": "कार्यभार",
    "nav.reports": "रिपोर्ट",
    "nav.audit": "ऑडिट",
    "nav.accountAccess": "खाता पहुँच",
    "sidebar.headline": "अधिक स्पष्टता।\nबेहतर शैक्षणिक सप्ताह।",
    "sidebar.sub": "आपकी समय-सारणी, खाली कक्ष, अवकाश और प्रदर्शन एक स्थान पर।",
    "sidebar.cta": "समय-सारणी खोलें",
  },
};

interface LocaleContextValue {
  locale: Locale;
  toggleLocale: () => void;
  t: (key: string, fallback?: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>("en");

  const toggleLocale = useCallback(() => {
    setLocale((prev) => (prev === "en" ? "hi" : "en"));
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => DICTIONARY[locale][key] ?? fallback ?? key,
    [locale]
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, toggleLocale, t }),
    [locale, toggleLocale, t]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      locale: "en",
      toggleLocale: () => {},
      t: (key: string, fallback?: string) => DICTIONARY.en[key] ?? fallback ?? key,
    };
  }
  return ctx;
}
