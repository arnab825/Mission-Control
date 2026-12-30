"use client";

import React, { useRef, useEffect } from "react";

interface SmartTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  maxHeight?: number;
  onSubmitShortcut?: () => void;
}

export default function SmartTextarea({
  label,
  hint,
  error,
  maxHeight = 240,
  onSubmitShortcut,
  value,
  onChange,
  onKeyDown,
  className = "",
  ...props
}: SmartTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [value, maxHeight]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && onSubmitShortcut) {
      e.preventDefault();
      onSubmitShortcut();
    }
    onKeyDown?.(e);
  };

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label className="text-xs font-bold uppercase tracking-wider text-gray-300">
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        value={value}
        onChange={onChange}
        onKeyDown={handleKeyDown}
        rows={props.rows || 3}
        className={`w-full rounded-xl bg-black/40 border px-3.5 py-2.5 text-sm text-white placeholder:text-gray-500 outline-none transition-all resize-none ${
          error
            ? "border-red-500/60 focus:border-red-400"
            : "border-white/10 focus:border-neon-green/60 focus:ring-1 focus:ring-neon-green/30"
        } ${className}`}
        {...props}
      />
      <div className="flex items-center justify-between gap-2 text-[11px]">
        {error ? (
          <span className="text-red-400 font-medium">{error}</span>
        ) : (
          <span className="text-gray-500">{hint || (onSubmitShortcut ? "Press Ctrl+Enter to submit" : "")}</span>
        )}
        {typeof value === "string" && props.maxLength && (
          <span className="font-mono text-gray-500">
            {value.length}/{props.maxLength}
          </span>
        )}
      </div>
    </div>
  );
}
