import { Noto_Sans_SC, Noto_Sans_Thai } from "next/font/google";

const notoThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-thai",
  display: "swap",
});

const notoSC = Noto_Sans_SC({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-sc",
  display: "swap",
  preload: false,
});

/** Classes for <html> that make the site's fonts available to app/globals.css. */
export const fontVariables = `${notoThai.variable} ${notoSC.variable}`;
