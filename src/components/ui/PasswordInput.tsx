"use client";
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";

/** Password field with a show/hide (eye) button, styled like the sign-in screen. */
export function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return <div className="relative">
    <input {...props} type={show ? "text" : "password"} className={`input !pr-10 ${props.className || ""}`} />
    <button type="button" onClick={() => setShow(s => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-subtle hover:text-fg"
      aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}><Icon name={show ? "visibility_off" : "visibility"} size={18} /></button>
  </div>;
}
