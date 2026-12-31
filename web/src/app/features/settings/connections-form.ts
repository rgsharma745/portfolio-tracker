import { CamsInvestorInput, KiteAccountInput } from '../../core/data/connections.service';
import { FormErrors, onlyErrors } from '../../shared/format/validation';

export const LABEL_MAX = 60;
export const SECRET_MAX = 200;
export const CONFIRMATION_MAX = 500;
export const NO_PORTFOLIO = 'none';
/** What CAMS shows after a request, as of 2026. `{email}` and `{reference}` change every time. */
export const CONFIRMATION_TEXT =
  'Your CAS-CAMS + KFintech will be sent to your registered email id {email}. Your reference number is {reference}.';

export interface KiteForm {
  account: string;
  label: string;
  apiKey: string;
  apiSecret: string;
}

export interface CamsForm {
  investor: string;
  label: string;
  email: string;
  pan: string;
  pdfPassword: string;
  gmailEmail: string;
  gmailAppPassword: string;
  portfolio: string;
  confirmationText: string;
}

const ID = /^[A-Za-z0-9_-]{1,32}$/;
const EMAIL = /^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const API_KEY = /^[A-Za-z0-9]{1,64}$/;
/** Control characters and special spaces, which a paste can bring along and no login accepts. */
const UNPRINTABLE = /[^\P{C}]|[^\P{Z} ]/u;

/** The id to offer: one still in use from the older settings, else the next free a1, a2, … */
export function suggestId(saved: string[], older: { id: string }[]): string {
  const taken = new Set(saved);
  const known = older.find(({ id }) => !taken.has(id));
  if (known) return known.id;
  let next = 1;
  while (taken.has(`a${next}`)) next++;
  return `a${next}`;
}

export function validateKiteForm(
  form: KiteForm,
  editing: { id: string; api_key: string } | null,
): { errors: FormErrors<KiteForm>; value: KiteAccountInput | null } {
  const label = form.label.trim();
  const apiKey = form.apiKey.trim();
  const apiSecret = form.apiSecret.trim();
  const errors = onlyErrors<KiteForm>({
    account: idError(form.account.trim()),
    label: label ? undefined : 'Enter a name.',
    apiKey: API_KEY.test(apiKey) ? undefined : 'Enter the API key: letters and digits only.',
    apiSecret: secretError(
      apiSecret,
      editing?.api_key === apiKey,
      'Enter the API secret for this API key.',
    ),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors,
    value: {
      p_id: editing?.id,
      p_account: form.account.trim(),
      p_label: label,
      p_api_key: apiKey,
      p_api_secret: apiSecret || undefined,
    },
  };
}

export function validateCamsForm(
  form: CamsForm,
  id: string | null,
): { errors: FormErrors<CamsForm>; value: CamsInvestorInput | null } {
  const label = form.label.trim();
  const email = form.email.trim();
  const gmailEmail = form.gmailEmail.trim();
  const pan = form.pan.trim().toUpperCase();
  // Google shows app passwords in groups of four; the spaces are not part of them.
  const appPassword = form.gmailAppPassword.replace(/\s/g, '');
  const confirmation = form.confirmationText.trim();
  const saved = id !== null;
  const errors = onlyErrors<CamsForm>({
    investor: idError(form.investor.trim()),
    label: label ? undefined : 'Enter a name.',
    email: EMAIL.test(email) ? undefined : 'Enter the email registered with CAMS.',
    pan: !pan || PAN.test(pan) ? undefined : 'Enter a valid PAN, e.g. ABCDE1234F.',
    pdfPassword: secretError(form.pdfPassword, saved, 'Enter a PDF password.'),
    gmailEmail: !gmailEmail || EMAIL.test(gmailEmail) ? undefined : 'Enter a valid email.',
    gmailAppPassword: secretError(appPassword, saved, 'Enter the Gmail app password.'),
    confirmationText:
      confirmation.includes('{email}') && confirmation.includes('{reference}')
        ? undefined
        : 'Include {email} and {reference}.',
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors,
    value: {
      p_id: id ?? undefined,
      p_investor: form.investor.trim(),
      p_label: label,
      p_email: email,
      p_gmail_email: gmailEmail || undefined,
      p_portfolio: form.portfolio === NO_PORTFOLIO ? undefined : form.portfolio,
      p_confirmation_text: confirmation,
      p_pan: pan || undefined,
      p_pdf_password: form.pdfPassword || undefined,
      p_gmail_app_password: appPassword || undefined,
    },
  };
}

function idError(id: string): string | undefined {
  return ID.test(id) ? undefined : 'Use up to 32 letters, digits, - or _.';
}

/** An empty secret is fine only when one is saved already. */
function secretError(value: string, saved: boolean, missing: string): string | undefined {
  if (!value) return saved ? undefined : missing;
  return UNPRINTABLE.test(value) ? 'Remove line breaks and special spaces.' : undefined;
}
