import { useEffect, useState } from 'react';
import { AlertTriangle, BookUser, Loader2, Phone, X } from 'lucide-react';
import {
  isContactPickerSupported,
  pickDeviceContact,
  UNSUPPORTED_CONTACT_PICKER_MESSAGE,
} from '../services/contactPickerService';
import { normalizeIndianMobile } from '../utils/validation';

interface ContactPickerButtonProps {
  currentName?: string;
  currentPhone?: string;
  phoneOnly?: boolean;
  compact?: boolean;
  onApplyContact: (picked: { name?: string; phone: string }) => void;
  testIdPrefix?: string;
}

export function ContactPickerButton({
  currentName = '',
  currentPhone = '',
  phoneOnly = false,
  compact = false,
  onApplyContact,
  testIdPrefix = 'contact-picker',
}: ContactPickerButtonProps) {
  const [supported, setSupported] = useState<boolean>(() => isContactPickerSupported());
  const [isPicking, setIsPicking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'warning'>('info');
  const [multipleChoices, setMultipleChoices] = useState<{
    name: string;
    phones: string[];
  } | null>(null);
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    name: string;
    phone: string;
  } | null>(null);

  useEffect(() => {
    setSupported(isContactPickerSupported());
  }, []);

  const applyWithOverwriteGuard = (pickedName: string, pickedPhone: string) => {
    const existingPhoneNorm = normalizeIndianMobile(currentPhone.trim());
    const pickedPhoneNorm = normalizeIndianMobile(pickedPhone.trim());
    const hasDifferentPhone =
      Boolean(existingPhoneNorm) && existingPhoneNorm !== pickedPhoneNorm;

    const cleanCurrentName = currentName.trim();
    const cleanPickedName = pickedName.trim();
    const hasDifferentName =
      !phoneOnly &&
      Boolean(cleanCurrentName) &&
      Boolean(cleanPickedName) &&
      cleanCurrentName.toLowerCase() !== cleanPickedName.toLowerCase();

    if (hasDifferentPhone || hasDifferentName) {
      setPendingOverwrite({ name: cleanPickedName, phone: pickedPhone });
      return;
    }

    onApplyContact({
      ...(phoneOnly || !cleanPickedName ? {} : { name: cleanPickedName }),
      phone: pickedPhone,
    });
    setPendingOverwrite(null);
    setMultipleChoices(null);
    setStatusMessage(null);
  };

  const handleSelectClick = async () => {
    setStatusMessage(null);
    setMultipleChoices(null);
    setPendingOverwrite(null);

    if (!supported) {
      setStatusTone('info');
      setStatusMessage(UNSUPPORTED_CONTACT_PICKER_MESSAGE);
      return;
    }

    setIsPicking(true);
    try {
      const outcome = await pickDeviceContact();
      switch (outcome.status) {
        case 'selected':
          applyWithOverwriteGuard(outcome.name, outcome.phone);
          break;
        case 'multiple_phones':
          setMultipleChoices({ name: outcome.name, phones: outcome.phones });
          break;
        case 'no_phone':
        case 'denied':
        case 'error':
          setStatusTone('warning');
          setStatusMessage(outcome.message);
          break;
        case 'unsupported':
          setSupported(false);
          setStatusTone('info');
          setStatusMessage(outcome.message);
          break;
        case 'cancelled':
          // User cancelled gracefully without altering form fields
          break;
      }
    } finally {
      setIsPicking(false);
    }
  };

  const confirmOverwrite = () => {
    if (!pendingOverwrite) return;
    onApplyContact({
      ...(phoneOnly || !pendingOverwrite.name ? {} : { name: pendingOverwrite.name }),
      phone: pendingOverwrite.phone,
    });
    setPendingOverwrite(null);
    setMultipleChoices(null);
    setStatusMessage(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid={`${testIdPrefix}-btn`}
          onClick={() => void handleSelectClick()}
          disabled={!supported || isPicking}
          aria-disabled={!supported || isPicking}
          title={supported ? 'Pick a contact from your phone' : UNSUPPORTED_CONTACT_PICKER_MESSAGE}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-champagne bg-champagne-muted font-bold text-burgundy-dark transition hover:bg-champagne-light disabled:cursor-not-allowed disabled:border-stone-200 disabled:bg-stone-100 disabled:text-stone-400 ${
            compact ? 'min-h-[38px] px-3 py-1.5 text-xs' : 'min-h-[44px] px-3.5 py-2 text-xs'
          }`}
        >
          {isPicking ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <BookUser className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>Select Contact</span>
        </button>

        {!supported && (
          <p
            data-testid={`${testIdPrefix}-unsupported`}
            className="text-[11px] font-medium text-charcoal-muted"
          >
            {UNSUPPORTED_CONTACT_PICKER_MESSAGE}
          </p>
        )}
      </div>

      {statusMessage && (
        <div
          role="status"
          data-testid={`${testIdPrefix}-status`}
          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
            statusTone === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-stone-200 bg-stone-50 text-charcoal-muted'
          }`}
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            aria-label="Dismiss contact notice"
            onClick={() => setStatusMessage(null)}
            className="text-current opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {multipleChoices && (
        <div
          role="region"
          aria-label="Choose contact phone number"
          data-testid={`${testIdPrefix}-multi-phone`}
          className="space-y-2 rounded-xl border border-champagne bg-champagne-muted/60 p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold text-charcoal">
              Multiple numbers found{multipleChoices.name ? ` for ${multipleChoices.name}` : ''}. Choose one:
            </p>
            <button
              type="button"
              onClick={() => setMultipleChoices(null)}
              className="text-charcoal-muted hover:text-charcoal"
              aria-label="Cancel number selection"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {multipleChoices.phones.map((ph) => (
              <button
                key={ph}
                type="button"
                onClick={() => applyWithOverwriteGuard(multipleChoices.name, ph)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-burgundy/25 bg-white px-3 py-1.5 font-mono text-xs font-bold text-burgundy hover:bg-burgundy hover:text-warmwhite"
              >
                <Phone className="h-3 w-3" />
                <span>{ph}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {pendingOverwrite && (
        <div
          role="alertdialog"
          aria-label="Confirm replacing contact details"
          data-testid={`${testIdPrefix}-overwrite-confirm`}
          className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
        >
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              Replace current manual details with{' '}
              <strong>
                {pendingOverwrite.name ? `${pendingOverwrite.name} (` : ''}
                {pendingOverwrite.phone}
                {pendingOverwrite.name ? ')' : ''}
              </strong>
              ?
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirmOverwrite}
              className="rounded-lg bg-burgundy px-3 py-1.5 font-bold text-warmwhite hover:bg-burgundy-dark"
            >
              Replace Details
            </button>
            <button
              type="button"
              onClick={() => setPendingOverwrite(null)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-charcoal hover:bg-stone-50"
            >
              Keep Current
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
