'use client';

import { useState } from 'react';
import { Check, Copy, Wand2 } from 'lucide-react';

type TemporaryPasswordFieldProps = {
  value: string;
  onChange: (value: string) => void;
  onRegenerate: () => void;
  onCopyError?: () => void;
};

export function TemporaryPasswordField({
  value,
  onChange,
  onRegenerate,
  onCopyError,
}: TemporaryPasswordFieldProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      onCopyError?.();
    }
  }

  return (
    <div className="flex items-center gap-2">
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-gray-200 px-3 py-2 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-100"
      />
      <button
        type="button"
        title="Régénérer"
        onClick={onRegenerate}
        className="shrink-0 rounded-md border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
      >
        <Wand2 size={14} />
      </button>
      <button
        type="button"
        title="Copier"
        onClick={handleCopy}
        className="shrink-0 rounded-md border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
      >
        {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
      </button>
    </div>
  );
}
