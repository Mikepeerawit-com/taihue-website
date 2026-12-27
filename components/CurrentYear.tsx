"use client";

import { useEffect, useState } from "react";

/** The visitor's current year. Starts with the year of the build, which is what the static HTML contains. */
export default function CurrentYear({ buildYear }: { buildYear: number }) {
  const [year, setYear] = useState(buildYear);
  useEffect(() => setYear(new Date().getFullYear()), []);
  return year;
}
