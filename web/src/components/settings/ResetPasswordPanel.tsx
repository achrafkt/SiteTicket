'use client';

import { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { generateTemporaryPassword } from '@/lib/generate-temporary-password';
import { resetAdminUserPassword, type ApiAdminUser } from '@/lib/admin-api';
import { FieldLabel } from './FieldLabel';
import { TemporaryPasswordField } from './TemporaryPasswordField';

type ResetPasswordPanelProps = {
  user: ApiAdminUser;
  onClose: () => void;
};

export function ResetPasswordPanel({ user, onClose }: ResetPasswordPanelProps) {
  const [password, setPassword] = useState(generateTemporaryPassword);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDone, setIsDone] = useState(false);

  const canSubmit = password.length >= 4 && !isSubmitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await resetAdminUserPassword(user.id, password);
      setIsDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de réinitialiser le mot de passe.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Fermer"
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/30"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <section className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <header className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Réinitialiser le mot de passe</h2>
            <p className="mt-0.5 text-xs text-gray-400">
              {user.first_name} {user.last_name} ({user.email})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <div>
            <FieldLabel>Nouveau mot de passe temporaire *</FieldLabel>
            <TemporaryPasswordField
              value={password}
              onChange={setPassword}
              onRegenerate={() => setPassword(generateTemporaryPassword())}
              onCopyError={() => setError('Impossible de copier le mot de passe dans le presse-papiers.')}
            />
            <p className="mt-1.5 text-xs text-gray-400">
              {isDone
                ? "Ce mot de passe ne sera plus affiché : communiquez-le à l'utilisateur maintenant."
                : "Communiquez ce mot de passe à l'utilisateur ; il pourra le modifier après connexion."}
            </p>
          </div>
        </div>

        <div className="border-t border-gray-100 px-5 py-3">
          {error ? (
            <p className="mb-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
          ) : null}
          {isDone ? (
            <p className="mb-2 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              Mot de passe réinitialisé.
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              {isDone ? 'Fermer' : 'Annuler'}
            </button>
            {isDone ? null : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:bg-gray-200 disabled:text-gray-400"
              >
                {isSubmitting ? <RefreshCw size={14} className="animate-spin" /> : null}
                Réinitialiser
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
