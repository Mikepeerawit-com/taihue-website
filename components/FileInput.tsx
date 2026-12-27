"use client";

import { useEffect, useRef } from "react";

const MAX_BYTES = 5 * 1024 * 1024; // the form service's limit, see README

/** File picker that stops the form from being sent while the chosen file is over 5 MB. */
export default function FileInput({ tooBig, ...props }: { tooBig: string } & Omit<React.ComponentProps<"input">, "type" | "ref" | "onChange">) {
  const ref = useRef<HTMLInputElement>(null);
  const check = () => {
    const input = ref.current;
    input?.setCustomValidity((input.files?.[0]?.size ?? 0) > MAX_BYTES ? tooBig : "");
  };
  // Also covers a file chosen before the page's script was ready.
  useEffect(check);
  return <input {...props} ref={ref} type="file" onChange={check} />;
}
