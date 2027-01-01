import {
  CamsInvestorInput,
  IndmoneyAccountInput,
  KiteAccountInput,
} from '../../core/data/connections.service';
import { FormErrors, onlyErrors } from '../../shared/format/validation';

export const SECRET_MAX = 200;
export const CONFIRMATION_MAX = 500;
/** What CAMS shows after a request, as of 2026. `{email}` and `{reference}` change every time. */
export const CONFIRMATION_TEXT =
  'Your CAS-CAMS + KFintech will be sent to your registered email id {email}. Your reference number is {reference}.';

export interface KiteForm {
  apiKey: string;
  apiSecret: string;
}

export interface CamsForm {
  email: string;
  pan: string;
  pdfPassword: string;
  gmailEmail: string;
  gmailAppPassword: string;
  confirmationText: string;
}

export interface IndmoneyForm {
  clientId: string;
}

const EMAIL = /^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const API_KEY = /^[A-Za-z0-9]{1,64}$/;
/** As the database checks it: INDmoney does not document the format. */
const CLIENT_ID = /^[\x21-\x7e]{1,128}$/;
/** Control characters and special spaces, which a paste can bring along and no login accepts. */
const UNPRINTABLE = /[^\P{C}]|[^\P{Z} ]/u;

export function validateKiteForm(
  form: KiteForm,
  portfolioId: string,
  saved: { api_key: string } | null,
): { errors: FormErrors<KiteForm>; value: KiteAccountInput | null } {
  const apiKey = form.apiKey.trim();
  const apiSecret = form.apiSecret.trim();
  const errors = onlyErrors<KiteForm>({
    apiKey: API_KEY.test(apiKey) ? undefined : 'Enter the API key: letters and digits only.',
    apiSecret: secretError(
      apiSecret,
      saved?.api_key === apiKey,
      'Enter the API secret for this API key.',
    ),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors,
    value: {
      p_portfolio: portfolioId,
      p_api_key: apiKey,
      p_api_secret: apiSecret || undefined,
    },
  };
}

export function validateIndmoneyForm(
  form: IndmoneyForm,
  portfolioId: string,
): { errors: FormErrors<IndmoneyForm>; value: IndmoneyAccountInput | null } {
  const clientId = form.clientId.trim();
  return CLIENT_ID.test(clientId)
    ? { errors: {}, value: { portfolio_id: portfolioId, client_id: clientId } }
    : { errors: { clientId: 'Enter the Client ID, without spaces.' }, value: null };
}

export function validateCamsForm(
  form: CamsForm,
  portfolioId: string,
  saved: boolean,
): { errors: FormErrors<CamsForm>; value: CamsInvestorInput | null } {
  const email = form.email.trim();
  const gmailEmail = form.gmailEmail.trim();
  const pan = form.pan.trim().toUpperCase();
  // Google shows app passwords in groups of four; the spaces are not part of them.
  const appPassword = form.gmailAppPassword.replace(/\s/g, '');
  const confirmation = form.confirmationText.trim();
  const errors = onlyErrors<CamsForm>({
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
      p_portfolio: portfolioId,
      p_email: email,
      p_gmail_email: gmailEmail || undefined,
      p_confirmation_text: confirmation,
      p_pan: pan || undefined,
      p_pdf_password: form.pdfPassword || undefined,
      p_gmail_app_password: appPassword || undefined,
    },
  };
}

/** An empty secret is fine only when one is saved already. */
function secretError(value: string, saved: boolean, missing: string): string | undefined {
  if (!value) return saved ? undefined : missing;
  return UNPRINTABLE.test(value) ? 'Remove line breaks and special spaces.' : undefined;
}
